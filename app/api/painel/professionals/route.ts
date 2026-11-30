import { paginationLimitSchema, paginationOffsetSchema, parseJson } from "@/lib/api-validation";
import { requireAuth } from "@/lib/auth";
import { db, pool } from "@/lib/db";
import { enforceRateLimit, RATE_LIMITS, rateLimitDimensions, rateLimitResponse } from "@/lib/rate-limit";
import { timeToMinutes, validateScheduleWindow } from "@/lib/schedule";
import { IdSchema, ProfessionalSchema, ProfessionalUpdateSchema } from "@/lib/schemas";
import { AvailabilityRule, PLAN_LIMITS, TenantBusinessHour } from "@/lib/types";
import { publicApiErrorMessage } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";

function validateRules(rules: AvailabilityRule[], businessHours: TenantBusinessHour[], hasCustom: boolean): string | null {
  if (!hasCustom) return null;

  const seenDays = new Set<number>();
  for (const rule of rules) {
    if (!Number.isInteger(rule.day_of_week) || rule.day_of_week < 0 || rule.day_of_week > 6) return "Dia da semana inválido no horário do profissional.";
    if (seenDays.has(rule.day_of_week)) return "Há regras duplicadas para o mesmo dia.";
    seenDays.add(rule.day_of_week);

    const validationError = validateScheduleWindow({
      isWorking: rule.is_working,
      startTime: rule.start_time,
      endTime: rule.end_time,
      breakStartTime: rule.break_start_time || null,
      breakEndTime: rule.break_end_time || null,
    });
    if (validationError) return validationError;

    if (rule.is_working !== false) {
      const house = businessHours.find((h) => h.day_of_week === rule.day_of_week);
      if (!house || !house.is_open) return "Um profissional não pode trabalhar em um dia em que o estabelecimento está fechado.";
      const houseStart = timeToMinutes(house.open_time)!;
      const houseEnd = timeToMinutes(house.close_time)!;
      const start = timeToMinutes(rule.start_time)!;
      const end = timeToMinutes(rule.end_time)!;
      if (start < houseStart || end > houseEnd) return "O expediente do profissional deve ficar dentro do horário de funcionamento do estabelecimento.";
    }
  }
  return null;
}

async function loadBusinessHours(tenantId: string): Promise<TenantBusinessHour[]> {
  if (pool) {
    const { rows } = await pool.query(
      `SELECT id, tenant_id, day_of_week, is_open, open_time::text, close_time::text,
              break_start_time::text, break_end_time::text
         FROM tenant_business_hours WHERE tenant_id = $1 ORDER BY day_of_week`,
      [tenantId]
    );
    return rows as TenantBusinessHour[];
  }
  return db.tenantBusinessHours.filter((h) => h.tenant_id === tenantId);
}

export async function GET(request: NextRequest) {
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
  if (!limitResult.success || !offsetResult.success) return NextResponse.json({ error: "Paginação inválida." }, { status: 400 });
  const limit = limitResult.data;
  const offset = offsetResult.data;

  if (pool) {
    const staffFilter = auth.user.role === "staff" ? " AND user_id = $2" : "";
    const params = auth.user.role === "staff" ? [tenantId, auth.user.id] : [tenantId];
    const [professionalsResult, rulesResult, timeOffResult, hoursResult] = await Promise.all([
      pool.query(
        `SELECT id, tenant_id, name,
                CASE
                  WHEN avatar_webp IS NOT NULL
                    THEN '/api/painel/professionals/media?professionalId=' || id || '&v=' || EXTRACT(EPOCH FROM COALESCE(avatar_updated_at, NOW()))::bigint
                  ELSE avatar_url
                END AS avatar_url,
                bio, commission_rate::float AS commission_rate, is_active, user_id,
                has_custom_schedule, created_at
           FROM professionals
          WHERE tenant_id = $1 AND is_active = true${staffFilter}
          ORDER BY name
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
      ),
      pool.query(`SELECT r.id, r.tenant_id, r.professional_id, r.day_of_week, r.is_working, r.start_time::text, r.end_time::text, r.break_start_time::text, r.break_end_time::text FROM availability_rules r JOIN professionals p ON p.id = r.professional_id WHERE r.tenant_id = $1${auth.user.role === "staff" ? " AND p.user_id = $2" : ""} ORDER BY r.professional_id, r.day_of_week`, params),
      pool.query(`SELECT toff.id, toff.tenant_id, toff.professional_id, toff.start_at, toff.end_at, toff.reason FROM time_off toff JOIN professionals p ON p.id = toff.professional_id WHERE toff.tenant_id = $1${auth.user.role === "staff" ? " AND p.user_id = $2" : ""} ORDER BY toff.start_at`, params),
      pool.query(`SELECT id, tenant_id, day_of_week, is_open, open_time::text, close_time::text, break_start_time::text, break_end_time::text FROM tenant_business_hours WHERE tenant_id = $1 ORDER BY day_of_week`, [tenantId]),
    ]);
    return NextResponse.json({
      professionals: professionalsResult.rows,
      rules: rulesResult.rows,
      timeOffs: timeOffResult.rows,
      tenantBusinessHours: hoursResult.rows,
      pagination: { limit, offset, hasMore: professionalsResult.rows.length === limit },
    });
  }

  const ownProfessionalIds = auth.user.role === "staff"
    ? new Set(db.professionals.filter((p) => p.tenant_id === tenantId && p.user_id === auth.user.id).map((p) => p.id))
    : null;
  const allProfessionals = db.professionals.filter((p) => p.tenant_id === tenantId && p.is_active && (!ownProfessionalIds || ownProfessionalIds.has(p.id)));
  const professionals = allProfessionals.slice(offset, offset + limit);
  const visibleIds = new Set(professionals.map((p) => p.id));
  return NextResponse.json({
    professionals,
    rules: db.availabilityRules.filter((r) => visibleIds.has(r.professional_id)),
    timeOffs: db.timeOffs.filter((to) => visibleIds.has(to.professional_id)),
    tenantBusinessHours: db.tenantBusinessHours.filter((h) => h.tenant_id === tenantId),
    pagination: { limit, offset, hasMore: offset + limit < allProfessionals.length },
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelCreate, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, ProfessionalSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { name, bio, avatar_url, commission_rate = 0, has_custom_schedule, rules = [] } = parsed.data;
    const tenantId = auth.user.tenantId;
    const businessHours = await loadBusinessHours(tenantId);
    const validationError = validateRules(rules as AvailabilityRule[], businessHours, Boolean(has_custom_schedule));
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });

    let currentCount: number;
    let plan: keyof typeof PLAN_LIMITS;
    if (pool) {
      const { rows: tenantRows } = await pool.query(`SELECT plan FROM tenants WHERE id = $1`, [tenantId]);
      const { rows: countRows } = await pool.query(`SELECT COUNT(*)::int AS count FROM professionals WHERE tenant_id = $1 AND is_active = true`, [tenantId]);
      if (!tenantRows[0]) return NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 });
      plan = tenantRows[0].plan;
      currentCount = countRows[0].count;
    } else {
      const tenant = db.tenants.find((t) => t.id === tenantId);
      if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 });
      plan = tenant.plan;
      currentCount = db.professionals.filter((p) => p.tenant_id === tenantId && p.is_active).length;
    }

    const planConfig = PLAN_LIMITS[plan];
    if (currentCount >= planConfig.maxProfessionals) {
      return NextResponse.json({ error: `O plano ${planConfig.name} permite até ${planConfig.maxProfessionals} profissional(is). Faça upgrade para adicionar mais.` }, { status: 403 });
    }

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          `INSERT INTO professionals (tenant_id, name, bio, avatar_url, commission_rate, is_active, has_custom_schedule)
           VALUES ($1, $2, $3, $4, $5, true, $6)
           RETURNING id, tenant_id, name, avatar_url, bio, commission_rate::float AS commission_rate, is_active, user_id, has_custom_schedule, created_at`,
          [tenantId, name, bio || null, avatar_url || null, commission_rate, Boolean(has_custom_schedule)]
        );
        const professional = { ...rows[0], bio: rows[0].bio ?? null };

        // Todo novo profissional começa vinculado aos serviços ativos atuais.
        // Assim ele não nasce invisível na agenda pública por falta de vínculo.
        await client.query(
          `INSERT INTO professional_services (tenant_id, professional_id, service_id)
           SELECT $1, $2, s.id
             FROM services s
            WHERE s.tenant_id = $1 AND s.is_active = true
           ON CONFLICT (tenant_id, professional_id, service_id) DO NOTHING`,
          [tenantId, professional.id]
        );

        if (has_custom_schedule && Array.isArray(rules)) {
          for (const rule of rules as AvailabilityRule[]) {
            await client.query(
              `INSERT INTO availability_rules
                 (tenant_id, professional_id, day_of_week, is_working, start_time, end_time, break_start_time, break_end_time)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [tenantId, professional.id, rule.day_of_week, rule.is_working ?? true, rule.start_time, rule.end_time, rule.break_start_time || null, rule.break_end_time || null]
            );
          }
        }
        await client.query("COMMIT");
        return NextResponse.json({ success: true, professional });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    const newProf = {
      id: `prof-${Date.now()}`,
      tenant_id: tenantId,
      name,
      bio,
      avatar_url: avatar_url || undefined,
      is_active: true,
      has_custom_schedule: Boolean(has_custom_schedule),
      created_at: new Date().toISOString(),
    };
    db.professionals.push(newProf);
    if (newProf.has_custom_schedule) {
      for (const r of rules as AvailabilityRule[]) {
        db.availabilityRules.push({ ...r, id: `avail-${newProf.id}-${r.day_of_week}`, tenant_id: tenantId, professional_id: newProf.id, is_working: r.is_working ?? true });
      }
    }
    return NextResponse.json({ success: true, professional: newProf });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao criar profissional.") }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  try {
    const parsed = await parseJson(request, ProfessionalUpdateSchema);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { id, name, bio, avatar_url, commission_rate, has_custom_schedule, rules = [] } = parsed.data;
    const tenantId = auth.user.tenantId;

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const { rows: currentRows } = await client.query(
          `SELECT id, tenant_id, name, avatar_url, bio, commission_rate::float AS commission_rate,
                  is_active, user_id, has_custom_schedule, created_at
             FROM professionals
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE`,
          [id, tenantId]
        );

        if (!currentRows[0]) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Profissional não encontrado" }, { status: 404 });
        }

        const current = currentRows[0];
        const nextCustomSchedule =
          has_custom_schedule === undefined
            ? Boolean(current.has_custom_schedule)
            : Boolean(has_custom_schedule);

        // Só valida/altera o expediente quando a edição realmente o inclui.
        if (has_custom_schedule !== undefined || rules.length > 0) {
          const businessHours = await loadBusinessHours(tenantId);
          const validationError = validateRules(
            rules as AvailabilityRule[],
            businessHours,
            nextCustomSchedule
          );
          if (validationError) {
            await client.query("ROLLBACK");
            return NextResponse.json({ error: validationError }, { status: 400 });
          }
        }

        const { rows } = await client.query(
          `UPDATE professionals
              SET name = COALESCE($3, name),
                  bio = CASE WHEN $4::boolean THEN $5::text ELSE bio END,
                  avatar_url = CASE WHEN $6::boolean THEN $7::text ELSE avatar_url END,
                  commission_rate = COALESCE($8, commission_rate),
                  has_custom_schedule = COALESCE($9, has_custom_schedule)
            WHERE id = $1 AND tenant_id = $2
            RETURNING id, tenant_id, name, avatar_url, bio,
                      commission_rate::float AS commission_rate, is_active, user_id,
                      has_custom_schedule, created_at`,
          [
            id,
            tenantId,
            name ?? null,
            bio !== undefined,
            bio ?? null,
            avatar_url !== undefined,
            avatar_url ?? null,
            commission_rate === undefined ? null : commission_rate,
            has_custom_schedule === undefined ? null : Boolean(has_custom_schedule),
          ]
        );

        // Recria as regras somente quando o expediente foi enviado nesta edição.
        if (has_custom_schedule !== undefined || rules.length > 0) {
          await client.query(
            `DELETE FROM availability_rules
              WHERE tenant_id = $1 AND professional_id = $2`,
            [tenantId, id]
          );

          if (nextCustomSchedule) {
            for (const rule of rules as AvailabilityRule[]) {
              await client.query(
                `INSERT INTO availability_rules
                   (tenant_id, professional_id, day_of_week, is_working, start_time, end_time, break_start_time, break_end_time)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
                [
                  tenantId,
                  id,
                  rule.day_of_week,
                  rule.is_working ?? true,
                  rule.start_time,
                  rule.end_time,
                  rule.break_start_time || null,
                  rule.break_end_time || null,
                ]
              );
            }
          }
        }

        await client.query("COMMIT");
        return NextResponse.json({ success: true, professional: rows[0] });
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    }

    const professional = db.professionals.find(
      (p) => p.id === id && p.tenant_id === tenantId
    );
    if (!professional) {
      return NextResponse.json({ error: "Profissional não encontrado" }, { status: 404 });
    }

    if (name !== undefined) professional.name = name;
    if (bio !== undefined) professional.bio = bio;
    if (avatar_url !== undefined) professional.avatar_url = avatar_url ?? undefined;
    if (commission_rate !== undefined) professional.commission_rate = commission_rate;

    if (has_custom_schedule !== undefined || rules.length > 0) {
      professional.has_custom_schedule =
        has_custom_schedule === undefined
          ? Boolean(professional.has_custom_schedule)
          : Boolean(has_custom_schedule);

      db.availabilityRules = db.availabilityRules.filter(
        (r) => !(r.tenant_id === tenantId && r.professional_id === id)
      );

      if (professional.has_custom_schedule) {
        for (const r of rules as AvailabilityRule[]) {
          db.availabilityRules.push({
            ...r,
            id: `avail-${id}-${r.day_of_week}`,
            tenant_id: tenantId,
            professional_id: id,
            is_working: r.is_working ?? true,
          });
        }
      }
    }

    return NextResponse.json({ success: true, professional });
  } catch (err: any) {
    return NextResponse.json(
      { error: publicApiErrorMessage(err, "Erro ao atualizar profissional.") },
      { status: 500 }
    );
  }
}

/** Soft-delete: desativa o profissional */
export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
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
        `UPDATE professionals
            SET is_active = false
          WHERE id = $1 AND tenant_id = $2
          RETURNING id, name, is_active`,
        [id, tenantId]
      );
      if (!rows[0]) {
        return NextResponse.json({ error: "Profissional não encontrado" }, { status: 404 });
      }
      return NextResponse.json({ success: true, professional: rows[0] });
    }

    const prof = db.professionals.find((p) => p.id === id && p.tenant_id === tenantId);
    if (!prof) return NextResponse.json({ error: "Profissional não encontrado" }, { status: 404 });
    prof.is_active = false;
    return NextResponse.json({ success: true, professional: prof });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao remover profissional") }, { status: 500 });
  }
}
