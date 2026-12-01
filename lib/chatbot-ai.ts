import { pool } from "@/lib/db";

const AI_URL = (process.env.CHATBOT_AI_URL || "http://chatbot-ai:8000").replace(/\/$/, "");

function internalHeaders() {
  const token = process.env.CHATBOT_INTERNAL_TOKEN || "";
  if (token.length < 32) throw new Error("CHATBOT_INTERNAL_TOKEN_NOT_CONFIGURED");
  return { "content-type": "application/json", "x-chatbot-token": token };
}

export async function askChatbot(input: { tenantId: string; contact: string; message: string; eventId: string }) {
  const response = await fetch(`${AI_URL}/internal/chat`, {
    method: "POST",
    headers: internalHeaders(),
    body: JSON.stringify({ tenant_id: input.tenantId, contact: input.contact, message: input.message, event_id: input.eventId }),
    cache: "no-store",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`CHATBOT_AI_HTTP_${response.status}`);
  const data = await response.json() as { reply?: unknown; handoff?: unknown };
  if (typeof data.reply !== "string") throw new Error("CHATBOT_AI_INVALID_REPLY");
  return { reply: data.reply.slice(0, 2000), handoff: data.handoff === true };
}

export async function syncChatbotKnowledge(tenantId: string, knowledgeNotesOverride?: string) {
  if (!pool) throw new Error("DATABASE_UNAVAILABLE");
  const [tenantResult, servicesResult, professionalsResult, hoursResult, policyResult, settingsResult] = await Promise.all([
    pool.query(`SELECT id,name,description,address_street,address_number,address_complement,address_neighborhood,address_city,address_state,contact_phone FROM tenants WHERE id=$1`, [tenantId]),
    pool.query(`SELECT s.id,s.name,s.description,s.duration_minutes,s.price_cents,
      COALESCE(string_agg(DISTINCT p.name || CASE WHEN ps.custom_price_cents IS NOT NULL OR ps.custom_duration_minutes IS NOT NULL
        THEN ' (R$ ' || to_char(COALESCE(ps.custom_price_cents,s.price_cents)::numeric / 100, 'FM999990D00') || ', ' || COALESCE(ps.custom_duration_minutes,s.duration_minutes) || ' min)'
        ELSE '' END, ', ' ORDER BY p.name || CASE WHEN ps.custom_price_cents IS NOT NULL OR ps.custom_duration_minutes IS NOT NULL
        THEN ' (R$ ' || to_char(COALESCE(ps.custom_price_cents,s.price_cents)::numeric / 100, 'FM999990D00') || ', ' || COALESCE(ps.custom_duration_minutes,s.duration_minutes) || ' min)'
        ELSE '' END) FILTER (WHERE p.id IS NOT NULL), '') AS professionals_info
      FROM services s
      LEFT JOIN professional_services ps ON ps.tenant_id=s.tenant_id AND ps.service_id=s.id
      LEFT JOIN professionals p ON p.tenant_id=ps.tenant_id AND p.id=ps.professional_id AND p.is_active=true
      WHERE s.tenant_id=$1 AND s.is_active=true
      GROUP BY s.id,s.name,s.description,s.duration_minutes,s.price_cents
      ORDER BY s.name`, [tenantId]),
    pool.query(`SELECT name,bio FROM professionals WHERE tenant_id=$1 AND is_active=true ORDER BY name`, [tenantId]),
    pool.query(`SELECT day_of_week,is_open,open_time::text,close_time::text,break_start_time::text,break_end_time::text FROM tenant_business_hours WHERE tenant_id=$1 ORDER BY day_of_week`, [tenantId]),
    pool.query(`SELECT online_booking_enabled,allow_customer_cancellation,allow_customer_reschedule FROM tenant_settings WHERE tenant_id=$1`, [tenantId]),
    knowledgeNotesOverride === undefined
      ? pool.query(`SELECT knowledge_notes FROM chatbot_settings WHERE tenant_id=$1`, [tenantId])
      : Promise.resolve({ rows: [{ knowledge_notes: knowledgeNotesOverride }] }),
  ]);
  const tenant = tenantResult.rows[0];
  if (!tenant) throw new Error("TENANT_NOT_FOUND");
  const policy = policyResult.rows[0] || {};
  const knowledgeNotes = String(knowledgeNotesOverride ?? settingsResult.rows[0]?.knowledge_notes ?? "").trim();
  const documents = [
    { key: "profile", title: "Estabelecimento", content: [tenant.name, tenant.description, tenant.address_street, tenant.address_number, tenant.address_complement, tenant.address_neighborhood, tenant.address_city, tenant.address_state, tenant.contact_phone].filter(Boolean).join("\n") },
    { key: "services", title: "Serviços e preços", content: servicesResult.rows.map((row) => `${row.name}: ${row.description || ""}; duração ${row.duration_minutes} minutos; preço R$ ${(Number(row.price_cents) / 100).toFixed(2).replace(".", ",")}${row.professionals_info ? `; profissionais: ${row.professionals_info}` : ""}`).join("\n") },
    { key: "professionals", title: "Profissionais", content: professionalsResult.rows.map((row) => `${row.name}: ${row.bio || ""}`).join("\n") },
    { key: "hours", title: "Expediente", content: hoursResult.rows.map((row) => `Dia ${row.day_of_week}: ${row.is_open ? `${row.open_time}-${row.close_time}${row.break_start_time ? `, intervalo ${row.break_start_time}-${row.break_end_time}` : ""}` : "fechado"}`).join("\n") },
    { key: "policies", title: "Políticas de atendimento", content: `Agendamento online: ${policy.online_booking_enabled ? "disponível" : "desativado"}. Cancelamento pelo cliente: ${policy.allow_customer_cancellation ? "permitido conforme regras do estabelecimento" : "não permitido"}. Remarcação pelo cliente: ${policy.allow_customer_reschedule ? "permitida conforme regras do estabelecimento" : "não permitida"}.` },
    { key: "faq", title: "Informações e perguntas frequentes", content: knowledgeNotes },
  ];

  const headers = internalHeaders();
  await Promise.all(documents.map(async (document) => {
    if (!document.content.trim()) {
      const response = await fetch(`${AI_URL}/internal/knowledge/${encodeURIComponent(tenantId)}/${encodeURIComponent(`tenant:${document.key}`)}`, {
        method: "DELETE", headers, cache: "no-store", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`CHATBOT_KNOWLEDGE_DELETE_HTTP_${response.status}`);
      return;
    }
    const response = await fetch(`${AI_URL}/internal/knowledge/sync`, {
      method: "POST", headers,
      body: JSON.stringify({ tenant_id: tenantId, source_key: `tenant:${document.key}`, title: document.title, content: document.content.slice(0, 12000) }),
      cache: "no-store", signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`CHATBOT_KNOWLEDGE_SYNC_HTTP_${response.status}`);
  }));
}
