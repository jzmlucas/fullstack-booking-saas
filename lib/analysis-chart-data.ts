import type { Snapshot } from "./ai-analysis";
import { weekdayOccurrences } from "./business-intelligence";

export type ChartDatasetId = "weekday_movement" | "weekday_estimated_value" | "service_estimated_value_per_hour" | "absences" | "period_comparison";
export type BarDatum = { label: string; value: number; display: string; note?: string; emphasis?: boolean };
export type ColumnDatum = { label: string; value: number; display: string; tooltip: string };
export type ComparisonDatum = { label: string; current: number; previous: number; currentDisplay: string; previousDisplay: string; changeText: string };

export type AnalysisChartData = {
  status: BarDatum[];
  weekdayMovement: ColumnDatum[];
  weekdayValue: ColumnDatum[];
  hours: ColumnDatum[];
  services: BarDatum[];
  professionals: BarDatum[];
  comparison: ComparisonDatum[];
  heatmap: { weekday: string; cells: { hour: number; bookings: number }[] }[];
  heatmapMax: number;
};

const integer = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
export const formatMoney = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const shortDay = (day: string) => day.slice(0, 3);
const percent = (part: number, whole: number) => whole > 0 ? `${decimal.format(part / whole * 100)}%` : "0%";

function change(current: number, previous: number): string {
  if (previous <= 0) return current > 0 ? "sem base no período anterior" : "sem dados nos dois períodos";
  const value = (current - previous) / previous * 100;
  if (Math.abs(value) < 0.05) return "estável";
  return `${value > 0 ? "+" : "−"}${decimal.format(Math.abs(value))}%`;
}

/** Pure function of the saved snapshot: charts never depend on the AI output. */
export function buildAnalysisChartData(snapshot: Snapshot): AnalysisChartData {
  const { totals } = snapshot;
  const occurrences = weekdayOccurrences(snapshot.period);
  const scheduledTotal = totals.bookings + totals.cancelled;
  const status: BarDatum[] = [
    { label: "Concluídos", value: totals.completed, display: `${integer.format(totals.completed)} · ${percent(totals.completed, scheduledTotal)}` },
    { label: "Confirmados (a realizar)", value: totals.confirmed, display: `${integer.format(totals.confirmed)} · ${percent(totals.confirmed, scheduledTotal)}` },
    { label: "Faltas", value: totals.no_show, display: `${integer.format(totals.no_show)} · ${percent(totals.no_show, scheduledTotal)}`, emphasis: totals.no_show > 0 },
    { label: "Cancelados", value: totals.cancelled, display: `${integer.format(totals.cancelled)} · ${percent(totals.cancelled, scheduledTotal)}`, emphasis: totals.cancelled > 0 },
  ];
  const weekdayMovement = snapshot.weekdays.map((day, index) => {
    const average = occurrences[index] ? day.completed / occurrences[index] : 0;
    return { label: shortDay(day.day), value: average, display: decimal.format(average),
      tooltip: `${day.day}: ${integer.format(day.completed)} concluídos em ${integer.format(occurrences[index])} ocorrências; ${integer.format(day.bookings)} agendamentos` };
  });
  const weekdayValue = snapshot.weekdays.map((day) => ({ label: shortDay(day.day), value: day.completedValueCents, display: formatMoney(day.completedValueCents),
    tooltip: `${day.day}: ${formatMoney(day.completedValueCents)} em ${integer.format(day.completed)} concluídos` }));
  const hours = snapshot.hours.filter((hour) => hour.bookings > 0).map((hour) => ({ label: `${String(hour.hour).padStart(2, "0")}h`, value: hour.bookings, display: integer.format(hour.bookings),
    tooltip: `${String(hour.hour).padStart(2, "0")}h: ${integer.format(hour.bookings)} agendamentos, ${integer.format(hour.no_show)} faltas` }));
  const services = [...snapshot.services].filter((service) => service.completedMinutes > 0).sort((a, b) => b.completedValueCents / b.completedMinutes - a.completedValueCents / a.completedMinutes).slice(0, 6).map((service) => ({
    label: service.name, value: service.completedValueCents / service.completedMinutes * 60, display: formatMoney(Math.round(service.completedValueCents / service.completedMinutes * 60)),
    note: `${integer.format(service.completed)} concluídos · valor cadastrado, não recebido` }));
  const professionals = [...snapshot.professionals].sort((a, b) => b.bookings - a.bookings).slice(0, 6).map((professional) => ({
    label: professional.name, value: professional.bookings, display: `${integer.format(professional.bookings)} agendamentos`,
    note: `${integer.format(professional.completed)} concluídos · ${integer.format(professional.no_show)} faltas · ${formatMoney(professional.completedValueCents)}` }));
  const previous = snapshot.previousPeriod?.totals;
  const comparison: ComparisonDatum[] = previous ? [
    { label: "Agendamentos", current: totals.bookings, previous: previous.bookings, currentDisplay: integer.format(totals.bookings), previousDisplay: integer.format(previous.bookings), changeText: change(totals.bookings, previous.bookings) },
    { label: "Atendimentos concluídos", current: totals.completed, previous: previous.completed, currentDisplay: integer.format(totals.completed), previousDisplay: integer.format(previous.completed), changeText: change(totals.completed, previous.completed) },
    { label: "Valor concluído estimado", current: totals.completedValueCents, previous: previous.completedValueCents, currentDisplay: formatMoney(totals.completedValueCents), previousDisplay: formatMoney(previous.completedValueCents), changeText: change(totals.completedValueCents, previous.completedValueCents) },
    { label: "Faltas", current: totals.no_show, previous: previous.no_show, currentDisplay: integer.format(totals.no_show), previousDisplay: integer.format(previous.no_show), changeText: change(totals.no_show, previous.no_show) },
  ] : [];
  const heatmap = snapshot.weekdays.map((day, weekday) => ({
    weekday: day.day,
    cells: (snapshot.movementHeatmap ?? []).filter((cell) => cell.weekday === weekday).map((cell) => ({ hour: cell.hour, bookings: cell.bookings })),
  }));
  const heatmapMax = Math.max(0, ...(snapshot.movementHeatmap ?? []).map((cell) => cell.bookings));
  return { status, weekdayMovement, weekdayValue, hours, services, professionals, comparison, heatmap, heatmapMax };
}
