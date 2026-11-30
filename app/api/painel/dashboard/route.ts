import { requireAuth } from "@/lib/auth";
import { getAccessState } from "@/lib/billing-access";
import { db, pool } from "@/lib/db";
import { enforceRateLimit, RATE_LIMITS, rateLimitDimensions, rateLimitResponse } from "@/lib/rate-limit";
import { PLAN_LIMITS, TenantPlan } from "@/lib/types";
import { NextRequest, NextResponse } from "next/server";
import { autoCompleteOverdueAppointments } from "@/lib/appointment-auto-completion";

export const dynamic = "force-dynamic";

const DAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function localDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addCalendarDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function startOfWeekMondayKey(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const day = date.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  return addCalendarDays(dateKey, diff);
}

function buildWeeklySeries(
  appointments: { start_at: string; status: string; is_club_subscriber?: boolean }[],
  timeZone: string
) {
  const weekStart = startOfWeekMondayKey(localDateKey(new Date(), timeZone));
  const series: { label: string; date: string; count: number; subscribers: number; regular: number }[] = [];

  for (let i = 0; i < 7; i++) {
    const date = addCalendarDays(weekStart, i);
    const [y, m, d] = date.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
    series.push({ label: DAY_LABELS[weekday], date, count: 0, subscribers: 0, regular: 0 });
  }

  const validDates = new Set(series.map((item) => item.date));
  for (const a of appointments) {
    if (!a.start_at || a.status === "cancelled" || a.status === "expired" || a.status === "hold") continue;
    const key = localDateKey(new Date(a.start_at), timeZone);
    if (validDates.has(key)) {
      const bucket = series.find((item) => item.date === key);
      if (bucket) { bucket.count += 1; if (a.is_club_subscriber) bucket.subscribers += 1; else bucket.regular += 1; }
    }
  }

  return series;
}

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelExpensive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  const tenantId = auth.user.tenantId;
  if (pool) {
    const autoCompletion = await autoCompleteOverdueAppointments(pool, tenantId);
    for (const failure of autoCompletion.creditSyncFailures) {
      console.error("[dashboard-auto-completion] club credit sync failed", failure);
    }
  }
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const validDate = (value: string | null) => {
    if (!value || !datePattern.test(value)) return false;
    const date = new Date(`${value}T12:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const startDate = request.nextUrl.searchParams.get("start");
  const endDate = request.nextUrl.searchParams.get("end");
  const minValueParam = request.nextUrl.searchParams.get("minValue");
  const maxValueParam = request.nextUrl.searchParams.get("maxValue");
  if ((startDate && !validDate(startDate)) || (endDate && !validDate(endDate)) ||
      (startDate && endDate && startDate > endDate)) {
    return NextResponse.json({ error: "Informe um período válido." }, { status: 400 });
  }
  const parseCents = (value: string | null) => value === null || value === "" ? null :
    /^\d{1,8}(?:\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : Number.NaN;
  const minValueCents = parseCents(minValueParam);
  const maxValueCents = parseCents(maxValueParam);
  if (Number.isNaN(minValueCents) || Number.isNaN(maxValueCents) ||
      (minValueCents !== null && maxValueCents !== null && minValueCents > maxValueCents)) {
    return NextResponse.json({ error: "Informe uma faixa de valores válida." }, { status: 400 });
  }

  let tenant: any;
  let appointments: any[] = [];
  let waSentCount = 0;
  let waQuota = 300;
  let waCycleEndsAt: string | null = null;
  let totalCustomers = 0;
  let professionalsList: any[] = [];
  let activeClubSubscribers = 0;
  let pendingClubSubscribers = 0;

  if (pool) {
    const [
      { rows: tenantRows },
      { rows: appointmentRows },
      { rows: waUsageRows },
      { rows: customerRows },
      { rows: professionalRows },
      { rows: clubRows },
    ] = await Promise.all([
      pool.query(
        `SELECT id, name, plan, subscription_status, timezone,
                trial_ends_at, paid_until, promotional_access_until, past_due_since,
                current_period_start, current_period_end, asaas_subscription_id
           FROM tenants WHERE id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT a.id, a.professional_id, a.service_id, a.service_name, a.status, a.price_cents, a.start_at, a.end_at, a.duration_minutes, a.created_at, a.hold_expires_at,
                a.customer_id, c.name AS customer_name, c.created_at AS customer_created_at,
                EXISTS (SELECT 1 FROM club_subscriptions cs
                  WHERE cs.tenant_id=a.tenant_id AND cs.customer_id=a.customer_id
                    AND cs.period_start<=a.start_at AND cs.period_end>a.start_at
                    AND cs.status IN ('active','grace','cancel_at_period_end','canceled','expired')) AS is_club_subscriber,
                p.name AS professional_name, COALESCE(p.commission_rate, 0)::float AS professional_commission_rate,
                ps.commission_type, ps.commission_value::float AS commission_value
           FROM appointments a
           LEFT JOIN customers c ON c.id = a.customer_id AND c.tenant_id = a.tenant_id
           LEFT JOIN professionals p ON p.id = a.professional_id
           LEFT JOIN professional_services ps ON ps.tenant_id = a.tenant_id
             AND ps.professional_id = a.professional_id AND ps.service_id = a.service_id
          WHERE a.tenant_id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT t.plan,
                p.name AS plan_name,
                COALESCE(c.limit_messages, p.monthly_message_limit, 300) AS limit_messages,
                c.cycle_started_at,
                c.cycle_ends_at,
                COALESCE(c.used_messages, 0) AS used_messages,
                COALESCE(c.reserved_messages, 0) AS reserved_messages
           FROM tenants t
           LEFT JOIN whatsapp_plans p ON p.code = t.plan
           LEFT JOIN LATERAL (
             SELECT * FROM whatsapp_message_cycles
              WHERE tenant_id = t.id AND cycle_started_at <= NOW() AND cycle_ends_at > NOW()
              ORDER BY cycle_started_at DESC
              LIMIT 1
           ) c ON true
          WHERE t.id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count FROM customers WHERE tenant_id = $1`,
        [tenantId]
      ),
      pool.query(
        `SELECT id, name, COALESCE(commission_rate, 0)::float AS commission_rate, avatar_url
           FROM professionals
          WHERE tenant_id = $1 AND is_active = true
          ORDER BY name`,
        [tenantId]
      ),
      pool.query(`SELECT count(DISTINCT customer_id) FILTER (WHERE status IN ('active','grace','cancel_at_period_end') AND period_start<=NOW() AND period_end>NOW())::int AS active,
                         count(DISTINCT customer_id) FILTER (WHERE status='pending')::int AS pending
                    FROM club_subscriptions WHERE tenant_id=$1`, [tenantId]),
    ]);

    tenant = tenantRows[0];
    appointments = appointmentRows;
    totalCustomers = customerRows[0]?.count || 0;
    professionalsList = professionalRows;
    activeClubSubscribers = clubRows[0]?.active || 0;
    pendingClubSubscribers = clubRows[0]?.pending || 0;

    const cycleRow = waUsageRows[0];
    const planKey = (tenant?.plan as TenantPlan) || "essencial";
    const defaultQuota = PLAN_LIMITS[planKey]?.monthlyWhatsAppQuota || 300;

    const cycleUsed = Number(cycleRow?.used_messages ?? 0);
    // The cycle ledger is the authoritative quota count. Lifetime message logs
    // are deliberately not mixed into the current cycle display.
    waSentCount = cycleUsed;
    waQuota = Number(cycleRow?.limit_messages ?? defaultQuota);
    waCycleEndsAt = cycleRow?.cycle_ends_at ? new Date(cycleRow.cycle_ends_at).toISOString() : null;
  } else {
    tenant = db.tenants.find((t) => t.id === tenantId);
    appointments = db.appointments.filter((a) => a.tenant_id === tenantId);
    totalCustomers = db.customers?.filter((c) => c.tenant_id === tenantId).length || 0;
    const currentMonth = new Date().toISOString().slice(0, 7);
    waSentCount = db.notifications.filter(
      (n) =>
        n.tenant_id === tenantId &&
        n.channel === "whatsapp" &&
        n.status === "sent" &&
        n.created_at.startsWith(currentMonth)
    ).length;
    const planKey = (tenant?.plan as TenantPlan) || "essencial";
    waQuota = PLAN_LIMITS[planKey]?.monthlyWhatsAppQuota || 300;
  }

  if (!pool) {
    appointments = appointments.map((a) => {
      const setting = db.professionalServices.find((ps) => ps.tenant_id === tenantId && ps.professional_id === a.professional_id && ps.service_id === a.service_id) as any;
      const professional = db.professionals.find((p) => p.id === a.professional_id);
      const customer = db.customers.find((c) => c.id === a.customer_id && c.tenant_id === tenantId);
      return { ...a, customer_name: customer?.name, customer_created_at: customer?.created_at, end_at: a.end_at, duration_minutes: a.duration_minutes,
        professional_name: professional?.name, professional_commission_rate: professional?.commission_rate || 0,
        commission_type: setting?.commission_type ?? null, commission_value: setting?.commission_value ?? null };
    });
  }
  const allAppointments = appointments;
  const timeZone = tenant?.timezone || "America/Sao_Paulo";
  const filteredAppointments = allAppointments.filter((appointment) => {
    const day = localDateKey(new Date(appointment.start_at), timeZone);
    const cents = Number(appointment.price_cents || 0);
    return (!startDate || day >= startDate) && (!endDate || day <= endDate) &&
      (minValueCents === null || cents >= minValueCents) &&
      (maxValueCents === null || cents <= maxValueCents);
  });
  appointments = filteredAppointments;
  const completed = appointments.filter((a) => a.status === "completed");
  const noShows = appointments.filter((a) => a.status === "no_show");
  const confirmed = appointments.filter((a) => a.status === "confirmed");
  const cancelled = appointments.filter((a) => a.status === "cancelled");
  const totalRevenueCents = completed.reduce((acc, curr) => acc + Number(curr.price_cents || 0), 0);
  const now = Date.now();
  const upcomingConfirmed = confirmed.filter((appointment) => new Date(appointment.start_at).getTime() >= now);
  const estimatedUpcomingRevenueCents = upcomingConfirmed.reduce(
    (acc, curr) => acc + Number(curr.price_cents || 0),
    0
  );
  const totalFinishedOrMissed = completed.length + noShows.length;
  const noShowRate =
    totalFinishedOrMissed > 0
      ? ((noShows.length / totalFinishedOrMissed) * 100).toFixed(1)
      : "0.0";
  const completedByCustomer = new Map<string, number>();
  for (const appointment of allAppointments) {
    if (appointment.status !== "completed" || !appointment.customer_id) continue;
    completedByCustomer.set(appointment.customer_id, (completedByCustomer.get(appointment.customer_id) || 0) + 1);
  }
  const completedCustomerIds = new Set(completed.map((appointment) => appointment.customer_id).filter(Boolean));
  const uniqueCustomersAttended = completedCustomerIds.size;
  const returningCustomersAttended = [...completedCustomerIds].filter((id) => (completedByCustomer.get(id) || 0) > 1).length;
  const newCustomersAttended = new Set(completed
    .filter((appointment) => appointment.customer_created_at && startDate && endDate)
    .filter((appointment) => {
      const createdDay = localDateKey(new Date(appointment.customer_created_at), timeZone);
      return createdDay >= startDate! && createdDay <= endDate!;
    })
    .map((appointment) => appointment.customer_id)
    .filter(Boolean)).size;
  let previousTotalAppointmentsCount: number | null = null;
  let previousTotalRevenueCents: number | null = null;
  let appointmentChangePercent: number | null = null;
  if (startDate && endDate) {
    const [year, month, day] = startDate.split("-").map(Number);
    const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
    const periodLength = (Date.UTC(endYear, endMonth - 1, endDay) - Date.UTC(year, month - 1, day)) / 86_400_000 + 1;
    const previousStartDate = addCalendarDays(startDate, -periodLength);
    const previousEndDate = addCalendarDays(startDate, -1);
    const previousAppointments = allAppointments.filter((appointment) => {
      const appointmentDay = localDateKey(new Date(appointment.start_at), timeZone);
      const cents = Number(appointment.price_cents || 0);
      return appointmentDay >= previousStartDate && appointmentDay <= previousEndDate &&
        (minValueCents === null || cents >= minValueCents) &&
        (maxValueCents === null || cents <= maxValueCents);
    });
    previousTotalAppointmentsCount = previousAppointments.length;
    previousTotalRevenueCents = previousAppointments
      .filter((appointment) => appointment.status === "completed")
      .reduce((sum, appointment) => sum + Number(appointment.price_cents || 0), 0);
    appointmentChangePercent = previousTotalAppointmentsCount > 0
      ? Math.round(((appointments.length - previousTotalAppointmentsCount) / previousTotalAppointmentsCount) * 100)
      : null;
  }

  const planKey = (tenant?.plan as TenantPlan) || "essencial";
  const planConfig = PLAN_LIMITS[planKey] || PLAN_LIMITS.essencial;

  const access = tenant
    ? getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo")
    : {
        state: "trialing" as const,
        daysRemaining: null,
        isTrial: true,
        isPastDue: false,
        allowed: true,
      };

  const serviceCountMap: Record<string, { name: string; count: number; revenueCents: number }> = {};
  appointments.forEach((a) => {
    if (!a.service_name) return;
    if (a.status === "cancelled" || a.status === "expired" || a.status === "hold") return;
    if (!serviceCountMap[a.service_name]) {
      serviceCountMap[a.service_name] = { name: a.service_name, count: 0, revenueCents: 0 };
    }
    serviceCountMap[a.service_name].count += 1;
    if (a.status === "completed") {
      serviceCountMap[a.service_name].revenueCents += Number(a.price_cents || 0);
    }
  });

  const weeklySeries = buildWeeklySeries(allAppointments, timeZone);
  const weeklyTotal = weeklySeries.reduce((s, d) => s + d.count, 0);
  const todayKey = localDateKey(new Date(), timeZone);
  const completedToday = allAppointments.filter((appointment) => appointment.status === "completed" && localDateKey(new Date(appointment.start_at), timeZone) === todayKey);
  const clubVisitsToday = completedToday.filter((appointment) => appointment.is_club_subscriber).length;
  const todayAppointments = allAppointments
    .filter((appointment) => localDateKey(new Date(appointment.start_at), timeZone) === todayKey &&
      !["expired"].includes(appointment.status) &&
      !(appointment.status === "hold" && appointment.hold_expires_at && new Date(appointment.hold_expires_at).getTime() < now))
    .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
    .map((appointment) => ({
      id: appointment.id,
      startAt: appointment.start_at,
      endAt: appointment.end_at || null,
      durationMinutes: Number(appointment.duration_minutes || 0),
      customerName: appointment.customer_name || "Cliente",
      serviceName: appointment.service_name || "Serviço",
      professionalName: appointment.professional_name || "Profissional",
      status: appointment.status,
    }));
  const periodSeriesMap = new Map<string, number>();
  for (const appointment of appointments) {
    if (!["confirmed", "completed"].includes(appointment.status)) continue;
    const key = localDateKey(new Date(appointment.start_at), timeZone);
    periodSeriesMap.set(key, (periodSeriesMap.get(key) || 0) + 1);
  }
  const periodStart = startDate || (endDate ? endDate : todayKey);
  const periodEnd = endDate || todayKey;
  const periodSeries: { date: string; label: string; count: number }[] = [];
  let cursor = periodStart;
  // Keep the visual series bounded even if a broad date range was requested.
  if (addCalendarDays(periodEnd, -29) > cursor) cursor = addCalendarDays(periodEnd, -29);
  while (cursor <= periodEnd) {
    periodSeries.push({
      date: cursor,
      label: `${cursor.slice(8, 10)}/${cursor.slice(5, 7)}`,
      count: periodSeriesMap.get(cursor) || 0,
    });
    cursor = addCalendarDays(cursor, 1);
  }

  // Eixo 2: Cálculo e detalhamento das comissões por profissional, disponível em todos os planos.
  const commissionsMap: Record<string, { id: string; name: string; avatarUrl?: string; commissionRate: number; commissionLabel: string; completedCount: number; grossRevenueCents: number; commissionCents: number; netHouseCents: number }> = {};

  for (const prof of professionalsList) {
    commissionsMap[prof.id] = {
      id: prof.id,
      name: prof.name,
      avatarUrl: prof.avatar_url,
      commissionRate: Number(prof.commission_rate || 0),
      commissionLabel: `${Number(prof.commission_rate || 0)}% (padrão)`,
      completedCount: 0,
      grossRevenueCents: 0,
      commissionCents: 0,
      netHouseCents: 0,
    };
  }

  let totalCommissionCents = 0;
  for (const a of completed) {
    if (!a.professional_id) continue;
    const entry = commissionsMap[a.professional_id] || {
      id: a.professional_id,
      name: a.professional_name || "Profissional",
      commissionRate: Number(a.professional_commission_rate || 0),
      commissionLabel: `${Number(a.professional_commission_rate || 0)}% (padrão)`,
      completedCount: 0,
      grossRevenueCents: 0,
      commissionCents: 0,
      netHouseCents: 0,
    };
    const price = Number(a.price_cents || 0);
    const overrideValue = a.commission_value === null || a.commission_value === undefined ? null : Number(a.commission_value);
    const rate = a.commission_type === "percentage" && overrideValue !== null ? overrideValue : entry.commissionRate;
    const comm = a.commission_type === "fixed" && overrideValue !== null
      ? Math.round(overrideValue * 100)
      : Math.round(price * (rate / 100));
    if (overrideValue !== null) entry.commissionLabel = "Configurado por serviço";
    entry.completedCount += 1;
    entry.grossRevenueCents += price;
    entry.commissionCents += comm;
    entry.netHouseCents += (price - comm);
    totalCommissionCents += comm;
    commissionsMap[a.professional_id] = entry;
  }

  const netHouseTotalCents = Math.max(0, totalRevenueCents - totalCommissionCents);
  const professionalCommissions = Object.values(commissionsMap).sort((a, b) => b.grossRevenueCents - a.grossRevenueCents);

  return NextResponse.json(
    {
      metrics: {
        confirmedCount: confirmed.length,
        completedCount: completed.length,
        cancelledCount: cancelled.length,
        totalAppointmentsCount: appointments.length,
        noShowCount: noShows.length,
        noShowRate: `${noShowRate}%`,
        totalRevenueCents,
        totalCommissionCents,
        netHouseTotalCents,
        estimatedUpcomingRevenueCents,
        upcomingConfirmedCount: upcomingConfirmed.length,
        waSentCount,
        waQuota,
        waCycleEndsAt,
        plan: planConfig.name,
        planId: planKey,
        subscriptionStatus: tenant?.subscription_status || "trialing",
        accessState: access.state,
        daysRemaining: access.daysRemaining,
        totalCustomers,
        uniqueCustomersAttended,
        newCustomersAttended,
        returningCustomersAttended,
        previousTotalAppointmentsCount,
        previousTotalRevenueCents,
        appointmentChangePercent,
        weeklyTotal,
        filter: { startDate, endDate, minValueCents, maxValueCents },
      },
      weeklySeries,
      periodSeries,
      todayAppointments,
      timeZone,
      clubMetrics: {
        activeSubscribers: activeClubSubscribers,
        pendingSubscribers: pendingClubSubscribers,
        subscriberVisitsToday: clubVisitsToday,
        regularVisitsToday: completedToday.length - clubVisitsToday,
      },
      topServices: Object.values(serviceCountMap).sort((a, b) => b.count - a.count),
      professionalCommissions,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, max-age=0, must-revalidate",
      },
    }
  );
}
