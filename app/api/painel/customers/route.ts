import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";
import { paginationLimitSchema, paginationOffsetSchema, parseJson } from "@/lib/api-validation";
import { CustomerUpdateSchema } from "@/lib/schemas";
import { normalizePhoneE164 } from "@/lib/utils";
import { recordCustomerMessageConsent } from "@/lib/customer-message-consent";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelExpensive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  const tenantId = auth.user.tenantId;
  const { searchParams } = new URL(request.url);
  const limitResult = paginationLimitSchema.safeParse(searchParams.get("limit") ?? "100");
  const offsetResult = paginationOffsetSchema.safeParse(searchParams.get("offset") ?? "0");
  if (!limitResult.success || !offsetResult.success) {
    return securityHeaders(NextResponse.json({ error: "Paginação inválida. Use limit entre 1 e 100 e offset entre 0 e 100000." }, { status: 400 }));
  }
  const limit = limitResult.data;
  const offset = offsetResult.data;
  const q = (searchParams.get("q") || "").trim();
  if (q.length > 100) return securityHeaders(NextResponse.json({ error: "Busca muito longa" }, { status: 400 }));

  if (pool) {
    const { rows: countRows } = await pool.query<{ total: string; plan: string }>(
      `SELECT COUNT(*)::text AS total,
              (SELECT plan FROM tenants WHERE id = $3) AS plan
         FROM customers
        WHERE tenant_id = $1 AND ($2::text = '' OR name ILIKE '%' || $2 || '%' OR phone ILIKE '%' || $2 || '%' OR email ILIKE '%' || $2 || '%')`,
      [tenantId, q, tenantId]
    );
    const { rows: customers } = await pool.query(
      `SELECT id, tenant_id, name, phone, email, consent_messages, notes, created_at
         FROM customers
        WHERE tenant_id = $1 AND ($4::text = '' OR name ILIKE '%' || $4 || '%' OR phone ILIKE '%' || $4 || '%' OR email ILIKE '%' || $4 || '%')
        ORDER BY name
        LIMIT $2 OFFSET $3`,
      [tenantId, limit, offset, q]
    );

    const { rows: stats } = await pool.query(
      `SELECT customer_id,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
              COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show,
              MAX(start_at) AS last_visit
         FROM appointments
        WHERE tenant_id = $1 AND customer_id = ANY($2::uuid[])
        GROUP BY customer_id`,
      [tenantId, customers.map((c) => c.id)]
    );

    const byId = new Map(stats.map((s) => [s.customer_id, s]));
    const enriched = customers.map((c) => {
      const s = byId.get(c.id);
      return {
        ...c,
        totalAppointments: s?.total ?? 0,
        completedCount: s?.completed ?? 0,
        noShowCount: s?.no_show ?? 0,
        lastVisit: s?.last_visit ?? null,
      };
    });

    return securityHeaders(NextResponse.json({
      customers: enriched,
      plan: countRows[0]?.plan || "essencial",
      pagination: { limit, offset, hasMore: offset + customers.length < Number(countRows[0]?.total || 0), total: Number(countRows[0]?.total || 0) },
    }));
  }

  const allCustomers = db.customers.filter((c) => c.tenant_id === tenantId && (!q || [c.name,c.phone,c.email].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(q.toLocaleLowerCase('pt-BR')))));
  const customers = allCustomers.slice(offset, offset + limit);
  const enriched = customers.map((c) => {
    const apps = db.appointments.filter((a) => a.customer_id === c.id && a.tenant_id === tenantId);
    const completedCount = apps.filter((a) => a.status === "completed").length;
    const noShowCount = apps.filter((a) => a.status === "no_show").length;
    const lastApp = [...apps].sort(
      (a, b) => new Date(b.start_at).getTime() - new Date(a.start_at).getTime()
    )[0];
    return {
      ...c,
      totalAppointments: apps.length,
      completedCount,
      noShowCount,
      lastVisit: lastApp ? lastApp.start_at : null,
    };
  });

  return securityHeaders(NextResponse.json({
    customers: enriched,
    plan: db.tenants.find((tenant) => tenant.id === tenantId)?.plan || "essencial",
    pagination: { limit, offset, hasMore: offset + customers.length < allCustomers.length, total: allCustomers.length },
  }));
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  const parsed = await parseJson(request, CustomerUpdateSchema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const { id, name, phone, email, notes, consent_messages } = parsed.data;
  const normalizedPhone = normalizePhoneE164(phone);
  const digits = normalizedPhone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) {
    return securityHeaders(NextResponse.json({ error: "Informe um telefone válido com DDD." }, { status: 400 }));
  }

  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows: currentRows } = await client.query(
        `SELECT id, consent_messages FROM customers WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [id, auth.user.tenantId]
      );
      if (!currentRows[0]) {
        await client.query("ROLLBACK");
        return securityHeaders(NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 }));
      }
      const { rows } = await client.query(
        `UPDATE customers
            SET name = $1, phone = $2, email = $3, notes = $4, consent_messages = $5
          WHERE id = $6 AND tenant_id = $7
          RETURNING id, name, phone, email, notes, consent_messages, created_at`,
        [name, normalizedPhone, email?.trim() || null, notes?.trim() || null, consent_messages, id, auth.user.tenantId]
      );
      if (Boolean(currentRows[0].consent_messages) !== consent_messages) {
        await recordCustomerMessageConsent(client, {
          tenantId: auth.user.tenantId,
          customerId: id,
          actorId: auth.user.id,
          actorType: "user",
          consented: consent_messages,
          previous: Boolean(currentRows[0].consent_messages),
          source: "business_panel",
          noticeVersion: "customer-panel-preference-v1",
        });
      }
      await client.query("COMMIT");
      return securityHeaders(NextResponse.json({ success: true, customer: rows[0] }));
    } catch (error: any) {
      await client.query("ROLLBACK").catch(() => {});
      if (error?.code === "23505") {
        return securityHeaders(NextResponse.json({ error: "Este telefone já está cadastrado para outro cliente deste estabelecimento." }, { status: 409 }));
      }
      console.error("[customers PATCH]", error);
      return securityHeaders(NextResponse.json({ error: "Não foi possível salvar os dados do cliente." }, { status: 500 }));
    } finally {
      client.release();
    }
  }

  const customer = db.customers.find((item) => item.id === id && item.tenant_id === auth.user.tenantId);
  if (!customer) return securityHeaders(NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 }));
  if (db.customers.some((item) => item.id !== id && item.tenant_id === auth.user.tenantId && item.phone === normalizedPhone)) {
    return securityHeaders(NextResponse.json({ error: "Este telefone já está cadastrado para outro cliente deste estabelecimento." }, { status: 409 }));
  }
  Object.assign(customer, { name, phone: normalizedPhone, email: email?.trim() || undefined, notes: notes?.trim() || undefined, consent_messages });
  return securityHeaders(NextResponse.json({ success: true, customer }));
}
