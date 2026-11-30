import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { publicApiErrorMessage } from "@/lib/utils";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { parseJson, paginationLimitSchema, paginationOffsetSchema } from "@/lib/api-validation";
import { ServiceCreateSchema, ServiceUpdateSchema, IdSchema } from "@/lib/schemas";

export async function GET(request: NextRequest) {
  // Somente o tenant da sessão — não aceita tenantId arbitrário na query
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelRead, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  const tenantId = auth.user.tenantId;
  const { searchParams } = new URL(request.url);
  const limitResult = paginationLimitSchema.safeParse(searchParams.get("limit") ?? "100");
  const offsetResult = paginationOffsetSchema.safeParse(searchParams.get("offset") ?? "0");
  if (!limitResult.success || !offsetResult.success) {
    return NextResponse.json({ error: "Paginação inválida." }, { status: 400 });
  }
  const limit = limitResult.data;
  const offset = offsetResult.data;

  if (pool) {
    const { rows: services } = await pool.query(
      `SELECT s.id, s.tenant_id, s.name, s.description, s.duration_minutes,
              s.buffer_before_minutes, s.buffer_after_minutes, s.price_cents,
              s.is_active, s.version, s.created_at, s.updated_at,
              CASE WHEN s.image_webp IS NOT NULL THEN '/api/public/' || $4 || '/services/' || s.id || '/image?v=' || EXTRACT(EPOCH FROM COALESCE(s.image_updated_at, NOW()))::bigint ELSE NULL END AS image_url,
              COALESCE((SELECT json_agg(json_build_object(
                'professional_id', p.id, 'professional_name', p.name,
                'commission_type', ps.commission_type,
                'commission_value', ps.commission_value,
                'default_rate', COALESCE(p.commission_rate, 0)
              ) ORDER BY p.name)
                FROM professionals p
                JOIN professional_services ps ON ps.professional_id = p.id
                  AND ps.service_id = s.id AND ps.tenant_id = s.tenant_id
               WHERE p.tenant_id = s.tenant_id AND p.is_active = true), '[]'::json) AS commission_settings
         FROM services s WHERE s.tenant_id = $1 AND s.is_active = true ORDER BY s.name
         LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset, auth.user.tenantSlug]
    );
    return NextResponse.json({ services, pagination: { limit, offset, hasMore: services.length === limit } });
  }
  const services = db.services.filter((s) => s.tenant_id === tenantId && s.is_active).map((s) => ({
    ...s,
    commission_settings: db.professionalServices.filter((ps) => ps.service_id === s.id && ps.tenant_id === tenantId)
      .map((ps) => {
        const professional = db.professionals.find((p) => p.id === ps.professional_id && p.is_active);
        return professional ? {
          professional_id: professional.id,
          professional_name: professional.name,
          commission_type: (ps as any).commission_type ?? null,
          commission_value: (ps as any).commission_value ?? null,
          default_rate: professional.commission_rate ?? 0,
        } : null;
      }).filter(Boolean),
  }));
  const paged = services.slice(offset, offset + limit);
  return NextResponse.json({ services: paged, pagination: { limit, offset, hasMore: offset + limit < services.length } });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelCreate, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, ServiceCreateSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { name, description, duration_minutes: duration, price_cents: price } = parsed.data;
    const tenantId = auth.user.tenantId;

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `INSERT INTO services
             (tenant_id, name, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, price_cents, is_active, version)
           VALUES ($1,$2,$3,$4,0,0,$5,true,1)
           RETURNING id, tenant_id, name, description, duration_minutes, buffer_before_minutes,
                     buffer_after_minutes, price_cents, is_active, version, created_at, updated_at`,
          [tenantId, name.trim(), description || null, duration, price]
        );
        const service = { ...rows[0], description: rows[0].description ?? null };
        await client.query(
          `INSERT INTO professional_services (tenant_id, professional_id, service_id)
           SELECT $1, id, $2 FROM professionals WHERE tenant_id = $1 AND is_active = true
           ON CONFLICT (tenant_id, professional_id, service_id) DO NOTHING`,
          [tenantId, service.id]
        );
        await client.query("COMMIT");
        return NextResponse.json({ success: true, service });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    const service = {
      id: `srv-${Date.now()}`,
      tenant_id: tenantId,
      name: name.trim(),
      description: description ?? null,
      duration_minutes: duration,
      buffer_before_minutes: 0,
      buffer_after_minutes: 0,
      price_cents: price,
      is_active: true,
      version: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.services.push(service);
    for (const p of db.professionals.filter((p) => p.tenant_id === tenantId && p.is_active)) {
      db.professionalServices.push({ id: `ps-${p.id}-${service.id}`, tenant_id: tenantId, professional_id: p.id, service_id: service.id });
    }
    return NextResponse.json({ success: true, service });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao criar serviço.") }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, ServiceUpdateSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { id, name, description, duration_minutes, price_cents, is_active, commission_settings } = parsed.data;
    const tenantId = auth.user.tenantId;

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `UPDATE services
              SET name = COALESCE($3, name),
                  description = $4,
                  duration_minutes = COALESCE($5, duration_minutes),
                  price_cents = COALESCE($6, price_cents),
                  is_active = COALESCE($7, is_active),
                  version = version + 1,
                  updated_at = NOW()
            WHERE id = $1 AND tenant_id = $2
            RETURNING id, tenant_id, name, description, duration_minutes,
                      buffer_before_minutes, buffer_after_minutes, price_cents,
                      is_active, version, created_at, updated_at`,
          [id, tenantId, name ?? null, description ?? null, duration_minutes === undefined ? null : Number(duration_minutes), price_cents === undefined ? null : Number(price_cents), is_active === undefined ? null : Boolean(is_active)]
        );
        if (!rows[0]) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
        }
        if (commission_settings !== undefined) {
          for (const setting of commission_settings) {
            const updated = await client.query(
              `UPDATE professional_services ps
                  SET commission_type = $4, commission_value = $5
                 WHERE ps.tenant_id = $1 AND ps.service_id = $2 AND ps.professional_id = $3
                   AND EXISTS (SELECT 1 FROM professionals p WHERE p.id = ps.professional_id AND p.tenant_id = $1 AND p.is_active = true)`,
              [tenantId, id, setting.professional_id, setting.commission_type, setting.commission_value]
            );
            if (updated.rowCount !== 1) {
              await client.query("ROLLBACK");
              return NextResponse.json({ error: "Configuração de comissão inválida para este serviço." }, { status: 400 });
            }
          }
        }
        await client.query("COMMIT");
        return NextResponse.json({ success: true, service: rows[0] });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    const service = db.services.find((s) => s.id === id && s.tenant_id === tenantId);
    if (!service) return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
    if (name !== undefined) service.name = name;
    if (description !== undefined) service.description = description;
    if (duration_minutes !== undefined) service.duration_minutes = Number(duration_minutes);
    if (price_cents !== undefined) service.price_cents = Number(price_cents);
    if (is_active !== undefined) service.is_active = Boolean(is_active);
    if (commission_settings !== undefined) {
      for (const setting of commission_settings) {
        const link = db.professionalServices.find((ps) => ps.tenant_id === tenantId && ps.service_id === id && ps.professional_id === setting.professional_id);
        if (!link) return NextResponse.json({ error: "Configuração de comissão inválida para este serviço." }, { status: 400 });
        (link as any).commission_type = setting.commission_type;
        (link as any).commission_value = setting.commission_value;
      }
    }
    service.version += 1;
    service.updated_at = new Date().toISOString();
    return NextResponse.json({ success: true, service });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao atualizar serviço.") }, { status: 500 });
  }
}

/** Soft-delete: desativa o serviço (is_active = false) */
export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, IdSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { id } = parsed.data;

    const tenantId = auth.user.tenantId;

    if (pool) {
      const { rows } = await pool.query(
        `UPDATE services
            SET is_active = false, updated_at = NOW()
          WHERE id = $1 AND tenant_id = $2
          RETURNING id, name, is_active`,
        [id, tenantId]
      );
      if (!rows[0]) {
        return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
      }
      return NextResponse.json({ success: true, service: rows[0] });
    }

    const srv = db.services.find((s) => s.id === id && s.tenant_id === tenantId);
    if (!srv) return NextResponse.json({ error: "Serviço não encontrado" }, { status: 404 });
    srv.is_active = false;
    srv.updated_at = new Date().toISOString();
    return NextResponse.json({ success: true, service: srv });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao remover serviço") }, { status: 500 });
  }
}
