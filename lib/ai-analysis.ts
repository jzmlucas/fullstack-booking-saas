import { z } from "zod";
import type { Pool } from "pg";
import { buildIntelligencePayload } from "./business-intelligence";

const statuses = ["confirmed", "completed", "no_show", "cancelled"] as const;
type Status = (typeof statuses)[number];
type Booking = { status: Status; price_cents: number; duration_minutes?: number; service_id: string; professional_id: string; service_name: string; professional_name: string; local_hour: number; local_weekday: number };
type Counts = Record<Status, number> & { bookings: number; completedValueCents: number; scheduledMinutes: number; completedMinutes: number };
const emptyCounts = (): Counts => ({ bookings: 0, confirmed: 0, completed: 0, no_show: 0, cancelled: 0, completedValueCents: 0, scheduledMinutes: 0, completedMinutes: 0 });

export const AnalysisSchema = z.object({
  summary: z.string().min(30).max(4000),
  sections: z.array(z.object({
    title: z.string().min(3).max(100),
    findings: z.array(z.object({
      observation: z.string().min(15).max(1000),
      interpretation: z.string().min(15).max(1000),
      evidence: z.array(z.string().min(1).max(120)).min(1).max(5),
    })).min(1).max(2),
  })).max(6),
  actions: z.array(z.object({
    id: z.string().regex(/^a[1-4]$/),
    title: z.string().min(10).max(200),
    why: z.string().min(15).max(800),
    how: z.string().min(15).max(1000),
    measurement: z.object({
      indicator: z.string().min(3).max(200),
      numerator: z.string().min(3).max(200),
      denominator: z.string().min(3).max(200),
      observationPeriod: z.string().min(3).max(200),
      reviewAfter: z.string().min(3).max(200),
    }).strict(),
    evidence: z.array(z.string().min(1).max(120)).min(1).max(5),
    indicatorIds: z.array(z.string()).optional(),
    evidenceValues: z.array(z.string()).optional(),
  })).max(4),
  priorities: z.array(z.object({
    actionId: z.string().regex(/^a[1-4]$/),
    reason: z.string().min(15).max(1000),
  })).max(4),
  caveats: z.string().min(20).max(2000),
}).strict().superRefine((analysis, context) => {
  const ids = analysis.actions.map((action) => action.id);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", message: "Ações duplicadas." });
  const priorities = analysis.priorities.map((priority) => priority.actionId);
  if (new Set(priorities).size !== priorities.length || priorities.some((id) => !ids.includes(id))) context.addIssue({ code: "custom", message: "Prioridades devem referenciar ações distintas." });
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export type Snapshot = {
  period: { start: string; end: string; timezone: string };
  totals: Counts;
  services: (Counts & { name: string })[];
  professionals: (Counts & { name: string; topServices: { name: string; bookings: number }[]; topHours: { hour: number; bookings: number }[] })[];
  weekdays: ({ day: string } & Counts)[];
  hours: ({ hour: number } & Counts)[];
  movementHeatmap?: { weekday: number; hour: number; bookings: number; completed: number }[];
  previousPeriod?: { start: string; end: string; totals: Counts };
};

const weekdays = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export function localPeriod(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const end = `${values.year}-${values.month}-${values.day}`;
  const startDate = new Date(`${end}T12:00:00Z`);
  startDate.setUTCDate(startDate.getUTCDate() - 29);
  return { start: startDate.toISOString().slice(0, 10), end, timezone };
}
export function monthKey(timezone: string, now = new Date()): string {
  return localPeriod(timezone, now).end.slice(0, 7);
}
function priorPeriod(period: Snapshot["period"]) {
  const endDate = new Date(`${period.start}T12:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() - 1);
  const end = endDate.toISOString().slice(0, 10);
  endDate.setUTCDate(endDate.getUTCDate() - 29);
  return { start: endDate.toISOString().slice(0, 10), end };
}
function record(counts: Counts, booking: Booking) {
  counts[booking.status]++;
  if (booking.status !== "cancelled") counts.bookings++;
  if (booking.status === "completed") counts.completedValueCents += booking.price_cents;
  if (booking.status !== "cancelled") counts.scheduledMinutes += booking.duration_minutes || 0;
  if (booking.status === "completed") counts.completedMinutes += booking.duration_minutes || 0;
}

export function summarizeBookings(bookings: Booking[], period: Snapshot["period"]): Snapshot {
  const totals = emptyCounts();
  const services = new Map<string, Snapshot["services"][number]>();
  const professionals = new Map<string, Omit<Snapshot["professionals"][number], "topServices" | "topHours">>();
  const professionalServices = new Map<string, Map<string, { name: string; bookings: number }>>();
  const professionalHours = new Map<string, Map<number, number>>();
  const dayCounts = weekdays.map((day) => ({ day, ...emptyCounts() }));
  const hourCounts = Array.from({ length: 24 }, (_, hour) => ({ hour, ...emptyCounts() }));
  const movementHeatmap = Array.from({ length: 7 * 24 }, (_, index) => ({ weekday: Math.floor(index / 24), hour: index % 24, bookings: 0, completed: 0 }));
  for (const booking of bookings) {
    if (!statuses.includes(booking.status)) continue;
    record(totals, booking);
    for (const [map, id, name] of [[services, booking.service_id, booking.service_name], [professionals, booking.professional_id, booking.professional_name]] as const) {
      const item = map.get(id) ?? { name, ...emptyCounts() };
      record(item, booking);
      map.set(id, item);
    }
    if (Number.isInteger(booking.local_weekday) && booking.local_weekday >= 0 && booking.local_weekday < 7) record(dayCounts[booking.local_weekday], booking);
    if (Number.isInteger(booking.local_hour) && booking.local_hour >= 0 && booking.local_hour < 24) record(hourCounts[booking.local_hour], booking);
    if (booking.status !== "cancelled" && Number.isInteger(booking.local_weekday) && booking.local_weekday >= 0 && booking.local_weekday < 7 && Number.isInteger(booking.local_hour) && booking.local_hour >= 0 && booking.local_hour < 24) {
      const cell = movementHeatmap[booking.local_weekday * 24 + booking.local_hour];
      cell.bookings++;
      if (booking.status === "completed") cell.completed++;
    }
    if (booking.status === "cancelled") continue;
    const serviceMix = professionalServices.get(booking.professional_id) ?? new Map<string, { name: string; bookings: number }>();
    const serviceItem = serviceMix.get(booking.service_id) ?? { name: booking.service_name, bookings: 0 };
    serviceItem.bookings++;
    serviceMix.set(booking.service_id, serviceItem);
    professionalServices.set(booking.professional_id, serviceMix);
    const hourMix = professionalHours.get(booking.professional_id) ?? new Map<number, number>();
    hourMix.set(booking.local_hour, (hourMix.get(booking.local_hour) || 0) + 1);
    professionalHours.set(booking.professional_id, hourMix);
  }
  const rank = <T extends { bookings: number; name: string }>(items: Map<string, T>) => [...items.values()].sort((a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name, "pt-BR"));
  const professionalRank = [...professionals.entries()].sort((a, b) => b[1].bookings - a[1].bookings || a[1].name.localeCompare(b[1].name, "pt-BR"));
  return { period, totals, services: rank(services), professionals: professionalRank.map(([id, item]) => ({
    ...item,
    topServices: [...(professionalServices.get(id)?.values() || [])].sort((a, b) => b.bookings - a.bookings).slice(0, 3),
    topHours: [...(professionalHours.get(id)?.entries() || [])].map(([hour, bookings]) => ({ hour, bookings })).sort((a, b) => b.bookings - a.bookings || a.hour - b.hour).slice(0, 3),
  })), weekdays: dayCounts, hours: hourCounts, movementHeatmap };
}

export async function buildSnapshot(pool: Pool, tenantId: string): Promise<Snapshot> {
  const tenant = await pool.query<{ timezone: string }>("SELECT timezone FROM tenants WHERE id=$1", [tenantId]);
  if (!tenant.rows[0]) throw new Error("Estabelecimento não encontrado.");
  const period = localPeriod(tenant.rows[0].timezone || "America/Sao_Paulo");
  const previous = priorPeriod(period);
  type AggregateRow = { kind: string; id: string; secondary: string; name: string; bucket: number; status: Status; quantity: number; completed_value_cents: number; scheduled_minutes: number; completed_minutes: number };
  const result = await pool.query<AggregateRow>(
    `WITH base AS (
       SELECT a.status, a.price_cents, a.duration_minutes, a.service_id::text, a.professional_id::text,
              a.service_name, p.name AS professional_name,
              (a.start_at AT TIME ZONE $2)::date AS local_date,
              EXTRACT(HOUR FROM a.start_at AT TIME ZONE $2)::int AS local_hour,
              EXTRACT(DOW FROM a.start_at AT TIME ZONE $2)::int AS local_weekday
         FROM appointments a
         JOIN professionals p ON p.id=a.professional_id AND p.tenant_id=a.tenant_id
        WHERE a.tenant_id=$1 AND a.start_at >= ($3::date AT TIME ZONE $2)
          AND a.start_at < (($4::date + 1) AT TIME ZONE $2)
          AND a.status IN ('confirmed','completed','no_show','cancelled')
     ), grouped AS (
       SELECT CASE WHEN local_date >= $5::date THEN 'totals' ELSE 'previous' END AS kind,
              ''::text AS id, ''::text AS secondary, ''::text AS name, -1 AS bucket,
              status, COUNT(*)::int AS quantity,
              COALESCE(SUM(price_cents) FILTER (WHERE status='completed'),0)::bigint AS completed_value_cents,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status <> 'cancelled'),0)::bigint AS scheduled_minutes,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status='completed'),0)::bigint AS completed_minutes
         FROM base GROUP BY 1,status
       UNION ALL
       SELECT 'service', service_id, '', MAX(service_name), -1, status, COUNT(*)::int,
              COALESCE(SUM(price_cents) FILTER (WHERE status='completed'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status <> 'cancelled'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status='completed'),0)::bigint
         FROM base WHERE local_date >= $5::date GROUP BY service_id,status
       UNION ALL
       SELECT 'professional', professional_id, '', MAX(professional_name), -1, status, COUNT(*)::int,
              COALESCE(SUM(price_cents) FILTER (WHERE status='completed'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status <> 'cancelled'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status='completed'),0)::bigint
         FROM base WHERE local_date >= $5::date GROUP BY professional_id,status
       UNION ALL
       SELECT 'weekday', '', '', '', local_weekday, status, COUNT(*)::int,
              COALESCE(SUM(price_cents) FILTER (WHERE status='completed'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status <> 'cancelled'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status='completed'),0)::bigint
         FROM base WHERE local_date >= $5::date GROUP BY local_weekday,status
       UNION ALL
       SELECT 'hour', '', '', '', local_hour, status, COUNT(*)::int,
              COALESCE(SUM(price_cents) FILTER (WHERE status='completed'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status <> 'cancelled'),0)::bigint,
              COALESCE(SUM(duration_minutes) FILTER (WHERE status='completed'),0)::bigint
         FROM base WHERE local_date >= $5::date GROUP BY local_hour,status
       UNION ALL
       SELECT 'professional_service', professional_id, service_id, MAX(service_name), -1, status,
              COUNT(*)::int, 0::bigint, 0::bigint, 0::bigint FROM base
         WHERE local_date >= $5::date AND status <> 'cancelled'
         GROUP BY professional_id,service_id,status
       UNION ALL
       SELECT 'professional_hour', professional_id, '', '', local_hour, status,
              COUNT(*)::int, 0::bigint, 0::bigint, 0::bigint FROM base
         WHERE local_date >= $5::date AND status <> 'cancelled'
         GROUP BY professional_id,local_hour,status
       UNION ALL
       SELECT 'weekday_hour', '', local_weekday::text, '', local_hour, status,
              COUNT(*)::int, 0::bigint, 0::bigint, 0::bigint FROM base
         WHERE local_date >= $5::date AND status <> 'cancelled'
         GROUP BY local_weekday,local_hour,status
     ) SELECT * FROM grouped`,
    [tenantId, period.timezone, previous.start, period.end, period.start],
  );
  const totals = emptyCounts();
  const previousTotals = emptyCounts();
  const services = new Map<string, Snapshot["services"][number]>();
  const professionals = new Map<string, Snapshot["professionals"][number]>();
  const dayCounts = weekdays.map((day) => ({ day, ...emptyCounts() }));
  const hourCounts = Array.from({ length: 24 }, (_, hour) => ({ hour, ...emptyCounts() }));
  const movementHeatmap = Array.from({ length: 7 * 24 }, (_, index) => ({ weekday: Math.floor(index / 24), hour: index % 24, bookings: 0, completed: 0 }));
  const professionalServices = new Map<string, Map<string, { name: string; bookings: number }>>();
  const professionalHours = new Map<string, Map<number, number>>();
  for (const row of result.rows) {
    const quantity = Number(row.quantity);
    const add = (counts: Counts) => {
      counts[row.status] += quantity;
      if (row.status !== "cancelled") counts.bookings += quantity;
      counts.completedValueCents += Number(row.completed_value_cents);
      counts.scheduledMinutes += Number(row.scheduled_minutes || 0);
      counts.completedMinutes += Number(row.completed_minutes || 0);
    };
    if (row.kind === "totals") add(totals);
    else if (row.kind === "previous") add(previousTotals);
    else if (row.kind === "service") {
      const item = services.get(row.id) ?? { name: row.name, ...emptyCounts() };
      add(item); services.set(row.id, item);
    } else if (row.kind === "professional") {
      const item = professionals.get(row.id) ?? { name: row.name, ...emptyCounts(), topServices: [], topHours: [] };
      add(item); professionals.set(row.id, item);
    } else if (row.kind === "weekday" && row.bucket >= 0 && row.bucket < 7) add(dayCounts[row.bucket]);
    else if (row.kind === "hour" && row.bucket >= 0 && row.bucket < 24) add(hourCounts[row.bucket]);
    else if (row.kind === "professional_service") {
      const mix = professionalServices.get(row.id) ?? new Map();
      const item = mix.get(row.secondary) ?? { name: row.name, bookings: 0 };
      item.bookings += quantity; mix.set(row.secondary, item); professionalServices.set(row.id, mix);
    } else if (row.kind === "professional_hour") {
      const mix = professionalHours.get(row.id) ?? new Map();
      mix.set(row.bucket, (mix.get(row.bucket) || 0) + quantity); professionalHours.set(row.id, mix);
    } else if (row.kind === "weekday_hour") {
      const weekday = Number(row.secondary);
      if (Number.isInteger(weekday) && weekday >= 0 && weekday < 7 && row.bucket >= 0 && row.bucket < 24) {
        const cell = movementHeatmap[weekday * 24 + row.bucket];
        cell.bookings += quantity;
        if (row.status === "completed") cell.completed += quantity;
      }
    }
  }
  const byVolume = <T extends { bookings: number; name: string }>(a: T, b: T) => b.bookings - a.bookings || a.name.localeCompare(b.name, "pt-BR");
  return { period, totals,
    services: [...services.values()].sort(byVolume),
    professionals: [...professionals.entries()].map(([id, item]) => ({ ...item,
      topServices: [...(professionalServices.get(id)?.values() || [])].sort(byVolume).slice(0, 3),
      topHours: [...(professionalHours.get(id)?.entries() || [])].map(([hour, bookings]) => ({ hour, bookings })).sort((a,b) => b.bookings - a.bookings || a.hour - b.hour).slice(0, 3),
    })).sort(byVolume),
    weekdays: dayCounts, hours: hourCounts, movementHeatmap, previousPeriod: { ...previous, totals: previousTotals } };
}

const string = { type: "string" };

export const ANALYSIS_PROMPT_VERSION = "2026-10-30-v4";
