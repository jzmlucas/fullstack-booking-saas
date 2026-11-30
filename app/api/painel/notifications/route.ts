import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db, pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function validSince(value: string | null): Date | null | false {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : false;
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;

  const rate = await enforceRateLimit(request, RATE_LIMITS.panelRead, rateLimitDimensions(
    request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId },
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  const since = validSince(request.nextUrl.searchParams.get("since"));
  if (since === false) return NextResponse.json({ error: "Cursor de notificações inválido." }, { status: 400 });

  if (pool) {
    const baseWhere = [
      "pn.tenant_id = $1",
      "pn.created_at >= NOW() - INTERVAL '7 days'",
    ];
    const baseParams: unknown[] = [auth.user.tenantId];
    if (auth.user.role === "staff") {
      baseParams.push(auth.user.id);
      baseWhere.push(`p.user_id = $${baseParams.length}`);
    }

    const select = `SELECT pn.id, pn.created_at, pn.read_at, a.start_at, a.service_name,
                           c.name AS customer_name, p.name AS professional_name
                      FROM panel_notifications pn
                      JOIN appointments a ON a.id = pn.appointment_id AND a.tenant_id = pn.tenant_id
                      JOIN professionals p ON p.id = a.professional_id AND p.tenant_id = a.tenant_id
                      LEFT JOIN customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id`;
    const recentParams = [...baseParams];
    const recentWhere = [...baseWhere];
    recentParams.push(30);
    const recentQuery = pool.query(
      `${select} WHERE ${recentWhere.join(" AND ")} ORDER BY pn.created_at DESC, pn.id DESC LIMIT $${recentParams.length}`,
      recentParams,
    );

    let newQuery: Promise<{ rows: any[] }> = Promise.resolve({ rows: [] });
    if (since) {
      const newParams = [...baseParams, since, 50];
      newQuery = pool.query(
        `${select} WHERE ${baseWhere.join(" AND ")} AND pn.created_at > $${baseParams.length + 1}
           ORDER BY pn.created_at ASC, pn.id ASC LIMIT $${newParams.length}`,
        newParams,
      );
    }

    const [{ rows: recentRows }, { rows: newRows }] = await Promise.all([recentQuery, newQuery]);
    const mapNotification = (row: any) => ({
      id: row.id,
      createdAt: row.created_at,
      readAt: row.read_at,
      startAt: row.start_at,
      customerName: row.customer_name || "Cliente",
      serviceName: row.service_name || "Serviço",
      professionalName: row.professional_name || "Profissional",
    });
    return NextResponse.json({
      recent: recentRows.map(mapNotification),
      new: newRows.map(mapNotification),
    }, { headers: { "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate" } });
  }

  const staffProfessionalIds = auth.user.role === "staff"
    ? new Set(db.professionals.filter((professional) => professional.tenant_id === auth.user.tenantId && professional.user_id === auth.user.id).map((professional) => professional.id))
    : null;
  const sinceTime = since?.getTime() ?? null;
  const eligibleNotifications = db.panelNotifications
    .filter((notification) => notification.tenant_id === auth.user.tenantId)
    .filter((notification) => new Date(notification.created_at).getTime() >= Date.now() - 7 * 24 * 60 * 60 * 1000)
    .filter((notification) => {
      const appointment = db.appointments.find((item) => item.id === notification.appointment_id && item.tenant_id === notification.tenant_id);
      return appointment && (!staffProfessionalIds || staffProfessionalIds.has(appointment.professional_id));
    })
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  const mapNotification = (notification: typeof eligibleNotifications[number]) => {
    const appointment = db.appointments.find((item) => item.id === notification.appointment_id && item.tenant_id === notification.tenant_id)!;
    return {
      id: notification.id,
      createdAt: notification.created_at,
      readAt: notification.read_at || null,
      startAt: appointment.start_at,
      customerName: appointment.customer_name || "Cliente",
      serviceName: appointment.service_name || "Serviço",
      professionalName: db.professionals.find((professional) => professional.id === appointment.professional_id)?.name || "Profissional",
    };
  };

  return NextResponse.json({
    recent: eligibleNotifications.slice(-30).reverse().map(mapNotification),
    new: sinceTime === null ? [] : eligibleNotifications.filter((notification) => new Date(notification.created_at).getTime() > sinceTime).slice(0, 50).map(mapNotification),
  }, { headers: { "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate" } });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelWrite, rateLimitDimensions(
    request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId },
  ));
  if (!rate.allowed) return rateLimitResponse(rate);

  const body = await request.json().catch(() => null) as { ids?: unknown } | null;
  const validId = (id: unknown) => typeof id === "string" && (pool
    ? /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
    : /^[a-zA-Z0-9_-]{1,128}$/.test(id));
  if (!Array.isArray(body?.ids) || body.ids.length < 1 || body.ids.length > 50 || body.ids.some((id) => !validId(id))) {
    return NextResponse.json({ error: "Informe notificações válidas." }, { status: 400 });
  }

  const ids = body.ids as string[];
  if (pool) {
    const params: unknown[] = [auth.user.tenantId, ids];
    const staffClause = auth.user.role === "staff" ? `AND p.user_id = $3` : "";
    if (auth.user.role === "staff") params.push(auth.user.id);
    const { rowCount } = await pool.query(
      `UPDATE panel_notifications pn
          SET read_at = COALESCE(pn.read_at, NOW())
         FROM appointments a
         JOIN professionals p ON p.id = a.professional_id AND p.tenant_id = a.tenant_id
        WHERE pn.tenant_id = $1 AND pn.id = ANY($2::uuid[])
          AND a.tenant_id = pn.tenant_id AND a.id = pn.appointment_id
          ${staffClause}`,
      params,
    );
    return NextResponse.json({ success: true, updated: rowCount || 0 });
  }

  const idSet = new Set(ids);
  const staffProfessionalIds = auth.user.role === "staff"
    ? new Set(db.professionals.filter((professional) => professional.tenant_id === auth.user.tenantId && professional.user_id === auth.user.id).map((professional) => professional.id))
    : null;
  let updated = 0;
  for (const notification of db.panelNotifications) {
    if (notification.tenant_id !== auth.user.tenantId || !idSet.has(notification.id) || notification.read_at) continue;
    const appointment = db.appointments.find((item) => item.id === notification.appointment_id && item.tenant_id === notification.tenant_id);
    if (!appointment || (staffProfessionalIds && !staffProfessionalIds.has(appointment.professional_id))) continue;
    notification.read_at = new Date().toISOString();
    updated += 1;
  }
  return NextResponse.json({ success: true, updated });
}
