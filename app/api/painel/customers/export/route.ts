import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";
import type { PoolClient } from "pg";
import { findTenantById } from "@/lib/server-data";

type ExportCustomer = {
  name: string;
  phone: string;
  email: string | null;
  notes: string | null;
  consent_messages: boolean;
  total_appointments: number;
  completed_count: number;
  no_show_count: number;
  last_visit: Date | string | null;
};

const csvCell = (value: unknown) => {
  let text = value == null ? "" : String(value);
  // Keep spreadsheet software from evaluating customer-provided values as formulas.
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

const toCsvRow = (customer: ExportCustomer) => [
  customer.name,
  customer.phone,
  customer.email,
  customer.notes,
  customer.consent_messages ? "Sim" : "Não",
  customer.total_appointments,
  customer.completed_count,
  customer.no_show_count,
  customer.last_visit ? new Date(customer.last_visit).toISOString() : "",
].map(csvCell).join(";");

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelExpensive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  const tenant = await findTenantById(auth.user.tenantId);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  if (tenant.plan === "essencial") {
    return securityHeaders(NextResponse.json({ error: "A exportação do histórico de clientes e serviços está disponível nos planos Profissional e Equipe.", code: "PLAN_FEATURE_LOCKED" }, { status: 403 }));
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let client: PoolClient | null = null;
      try {
        controller.enqueue(encoder.encode("\uFEFF" + ["Nome", "Telefone", "E-mail", "Observações", "Consentimento de WhatsApp", "Agendamentos", "Concluídos", "Faltas", "Última visita"].map(csvCell).join(";") + "\r\n"));
        if (pool) {
          client = await pool.connect();
          const batchSize = 1000;
          let offset = 0;
          while (true) {
            const { rows } = await client.query<ExportCustomer>(
              `WITH customer_page AS (
                 SELECT c.id, c.name, c.phone, c.email, c.notes, c.consent_messages
                   FROM customers c
                  WHERE c.tenant_id = $1
                  ORDER BY c.name, c.id
                  LIMIT $2 OFFSET $3
               )
               SELECT cp.name, cp.phone, cp.email, cp.notes, cp.consent_messages,
                      COALESCE(stats.total_appointments, 0)::int AS total_appointments,
                      COALESCE(stats.completed_count, 0)::int AS completed_count,
                      COALESCE(stats.no_show_count, 0)::int AS no_show_count,
                      stats.last_visit
                 FROM customer_page cp
                 LEFT JOIN LATERAL (
                   SELECT COUNT(*)::int AS total_appointments,
                          COUNT(*) FILTER (WHERE a.status = 'completed')::int AS completed_count,
                          COUNT(*) FILTER (WHERE a.status = 'no_show')::int AS no_show_count,
                          MAX(a.start_at) AS last_visit
                     FROM appointments a
                    WHERE a.tenant_id = $1 AND a.customer_id = cp.id
                 ) stats ON true
                ORDER BY cp.name, cp.id`,
              [auth.user.tenantId, batchSize, offset]
            );
            if (!rows.length) break;
            controller.enqueue(encoder.encode(rows.map(toCsvRow).join("\r\n") + "\r\n"));
            offset += rows.length;
            if (rows.length < batchSize) break;
          }
        } else {
          const customers = db.customers.filter((customer) => customer.tenant_id === auth.user.tenantId)
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
          for (const customer of customers) {
            const appointments = db.appointments.filter((appointment) => appointment.tenant_id === auth.user.tenantId && appointment.customer_id === customer.id);
            const lastVisit = appointments.reduce<string | null>((latest, appointment) => !latest || appointment.start_at > latest ? appointment.start_at : latest, null);
            controller.enqueue(encoder.encode(toCsvRow({
              name: customer.name,
              phone: customer.phone,
              email: customer.email || null,
              notes: customer.notes || null,
              consent_messages: customer.consent_messages,
              total_appointments: appointments.length,
              completed_count: appointments.filter((appointment) => appointment.status === "completed").length,
              no_show_count: appointments.filter((appointment) => appointment.status === "no_show").length,
              last_visit: lastVisit,
            }) + "\r\n"));
          }
        }
        controller.close();
      } catch (error) {
        console.error("[customers export]", error);
        controller.error(error);
      } finally {
        client?.release();
      }
    },
  });

  return securityHeaders(new NextResponse(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="clientes-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store, private",
    },
  }));
}
