import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { clubPortalIdentity } from "@/lib/club-portal";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { BookingEngine } from "@/lib/core/booking-engine";
import { syncClubCreditsAfterStatus } from "@/lib/club-appointment-sync";
import { enqueueWhatsApp } from "@/lib/whatsapp-jobs";

const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));
const mutation = z.discriminatedUnion("action", [z.object({ action: z.literal("cancel"), appointmentId: z.string().uuid() }).strict(), z.object({ action: z.literal("reschedule"), appointmentId: z.string().uuid(), startAt: z.string().datetime({ offset: true }) }).strict()]);

export async function GET(req: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const slug = req.nextUrl.searchParams.get("slug") || "";
  const tenant = await pool.query(`SELECT id,slug FROM tenants WHERE slug=$1`, [slug]);
  if (!tenant.rowCount) return reply({ error: "Estabelecimento não encontrado." }, 404);
  const identity = await clubPortalIdentity(req, tenant.rows[0].id);
  if (!identity) return reply({ error: "Entre novamente para consultar seus agendamentos." }, 401);
  const result = await pool.query(`SELECT a.id,a.start_at,a.end_at,a.service_name,a.status,p.name AS professional_name,
      EXISTS(SELECT 1 FROM club_credit_ledger l WHERE l.tenant_id=a.tenant_id AND l.appointment_id=a.id AND l.operation='reserve') AS club_credit_used
    FROM appointments a JOIN professionals p ON p.tenant_id=a.tenant_id AND p.id=a.professional_id
    WHERE a.tenant_id=$1 AND a.customer_id=$2 AND EXISTS(
      SELECT 1 FROM club_credit_ledger l WHERE l.tenant_id=a.tenant_id AND l.appointment_id=a.id AND l.operation='reserve'
    ) ORDER BY a.start_at DESC LIMIT 100`, [identity.tenantId, identity.customerId]);
  return reply({ appointments: result.rows });
}

export async function PATCH(req: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const slug = req.nextUrl.searchParams.get("slug") || "";
  const tenant = await pool.query(`SELECT id FROM tenants WHERE slug=$1`, [slug]);
  if (!tenant.rowCount) return reply({ error: "Estabelecimento não encontrado." }, 404);
  const identity = await clubPortalIdentity(req, tenant.rows[0].id);
  if (!identity) return reply({ error: "Entre novamente para alterar seus agendamentos." }, 401);
  const limit = await consumeAuthRateLimit([`club-portal-appointments:${identity.customerId}`, `club-portal-appointments-ip:${clientIpFrom(req)}`], 10);
  if (!limit.ok) return reply({ error: "Aguarde antes de tentar outra alteração." }, 429);
  const parsed = mutation.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Confira os dados do agendamento." }, 400);
  const owned = await pool.query(`SELECT a.cancel_token FROM appointments a WHERE a.tenant_id=$1 AND a.customer_id=$2 AND a.id=$3 AND a.status='confirmed'
    AND EXISTS(SELECT 1 FROM club_credit_ledger l WHERE l.tenant_id=a.tenant_id AND l.appointment_id=a.id AND l.operation='reserve')`, [identity.tenantId, identity.customerId, parsed.data.appointmentId]);
  if (!owned.rowCount) return reply({ error: "Agendamento ativo não encontrado." }, 404);
  if (parsed.data.action === "cancel") {
    const result = await BookingEngine.cancelAppointment(identity.tenantId, owned.rows[0].cancel_token);
    if (!result.success) return reply({ error: result.errorMessage || "Não foi possível cancelar." }, result.errorCode === "INVALID_DATA" ? 404 : 409);
    const synced = await syncClubCreditsAfterStatus(pool, identity.tenantId, parsed.data.appointmentId, "cancelled").catch(() => ({ failures: ["sync"] }));
    enqueueWhatsApp("cancellation", { tenantId: identity.tenantId, appointmentId: parsed.data.appointmentId, kind: "cancellation", priority: 3 }, { priority: 3, jobId: `cancellation-${parsed.data.appointmentId}` }).catch(() => {});
    return reply({ success: true, creditSyncPending: synced.failures.length > 0 });
  }
  const result = await BookingEngine.rescheduleAtomic({ tenantId: identity.tenantId, appointmentId: parsed.data.appointmentId, newStartAt: parsed.data.startAt });
  if (!result.success) return reply({ error: result.errorMessage || "Não foi possível remarcar.", code: result.errorCode }, result.errorCode === "SLOT_TAKEN" || result.errorCode === "TIME_OFF" ? 409 : 400);
  return reply({ success: true, appointment: result.data });
}
