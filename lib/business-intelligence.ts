import type { Snapshot } from "./ai-analysis";

export type Indicator = { id: string; label: string; value: number; unit: "count" | "percent" | "cents" | "cents_per_hour"; numerator: number; denominator: number; period: string; limitation?: string };
export type IntelligencePayload = { period: string; indicators: Indicator[]; opportunities: { id: string; title: string; indicatorIds: string[]; limitation: string }[]; datasets: { id: string; indicatorIds: string[] }[]; unavailable: string[] };
const ratio = (id: string, label: string, numerator: number, denominator: number, period: string, unit: Indicator["unit"], limitation?: string): Indicator | null => denominator > 0 ? { id, label, value: Math.round(numerator / denominator * (unit === "percent" ? 10000 : unit === "cents_per_hour" ? 60 : 100)) / (unit === "percent" || unit === "count" ? 100 : 1), unit, numerator, denominator, period, ...(limitation ? { limitation } : {}) } : null;
const amount = (id: string, label: string, value: number, period: string, unit: Indicator["unit"]): Indicator => ({ id, label, value, unit, numerator: value, denominator: 1, period });

export function weekdayOccurrences(period: Snapshot["period"]): number[] {
  const counts = Array.from({ length: 7 }, () => 0);
  const day = new Date(`${period.start}T12:00:00Z`);
  const end = new Date(`${period.end}T12:00:00Z`);
  for (; day <= end; day.setUTCDate(day.getUTCDate() + 1)) counts[day.getUTCDay()]++;
  return counts;
}

/** Only server-calculated, appointment-based indicators may leave this boundary. */
export function buildIntelligencePayload(snapshot: Snapshot): IntelligencePayload {
  const period = `${snapshot.period.start} a ${snapshot.period.end}`;
  const indicators: Indicator[] = [
    amount("bookings", "Agendamentos não cancelados", snapshot.totals.bookings, period, "count"),
    amount("completed", "Atendimentos concluídos", snapshot.totals.completed, period, "count"),
    amount("estimated_completed_value", "Valor cadastrado dos atendimentos concluídos, não recebido", snapshot.totals.completedValueCents, period, "cents"),
  ];
  const add = (indicator: Indicator | null) => { if (indicator) indicators.push(indicator); };
  add(ratio("no_show_rate", "Taxa de faltas", snapshot.totals.no_show, snapshot.totals.bookings, period, "percent"));
  add(ratio("cancellation_rate", "Taxa de cancelamentos", snapshot.totals.cancelled, snapshot.totals.bookings + snapshot.totals.cancelled, period, "percent"));
  add(ratio("estimated_value_per_completed_hour", "Valor concluído estimado por hora agendada", snapshot.totals.completedValueCents, snapshot.totals.completedMinutes, period, "cents_per_hour", "Duração configurada no agendamento, não tempo efetivamente trabalhado."));
  const occurrences = weekdayOccurrences(snapshot.period);
  snapshot.weekdays.forEach((day, index) => {
    indicators.push(amount(`weekday_${index}_bookings`, `${day.day}: agendamentos`, day.bookings, period, "count"));
    indicators.push(amount(`weekday_${index}_completed`, `${day.day}: concluídos`, day.completed, period, "count"));
    add(ratio(`weekday_${index}_completed_per_occurrence`, `${day.day}: concluídos por ocorrência`, day.completed, occurrences[index], period, "count", "Dia atual pode estar incompleto; não mede disponibilidade."));
    indicators.push(amount(`weekday_${index}_estimated_value`, `${day.day}: valor concluído estimado`, day.completedValueCents, period, "cents"));
    add(ratio(`weekday_${index}_estimated_value_per_hour`, `${day.day}: valor concluído estimado por hora agendada`, day.completedValueCents, day.completedMinutes, period, "cents_per_hour"));
    add(ratio(`weekday_${index}_no_show_rate`, `${day.day}: taxa de faltas`, day.no_show, day.bookings, period, "percent"));
  });
  snapshot.hours.filter((hour) => hour.bookings > 0).sort((a, b) => b.bookings - a.bookings).slice(0, 8).forEach((hour) => {
    indicators.push(amount(`hour_${hour.hour}_bookings`, `${hour.hour}h: agendamentos`, hour.bookings, period, "count"));
    indicators.push(amount(`hour_${hour.hour}_estimated_value`, `${hour.hour}h: valor concluído estimado`, hour.completedValueCents, period, "cents"));
  });
  snapshot.services.slice(0, 6).forEach((service, index) => {
    indicators.push(amount(`service_${index}_completed`, `Serviço ${index + 1}: concluídos`, service.completed, period, "count"));
    indicators.push(amount(`service_${index}_estimated_value`, `Serviço ${index + 1}: valor concluído estimado`, service.completedValueCents, period, "cents"));
    add(ratio(`service_${index}_estimated_value_per_hour`, `Serviço ${index + 1}: valor concluído estimado por hora agendada`, service.completedValueCents, service.completedMinutes, period, "cents_per_hour"));
    add(ratio(`service_${index}_no_show_rate`, `Serviço ${index + 1}: taxa de faltas`, service.no_show, service.bookings, period, "percent"));
  });
  snapshot.professionals.slice(0, 6).forEach((professional, index) => {
    indicators.push(amount(`professional_${index}_completed`, `Profissional ${index + 1}: concluídos`, professional.completed, period, "count"));
    add(ratio(`professional_${index}_estimated_value_per_hour`, `Profissional ${index + 1}: valor concluído estimado por hora agendada`, professional.completedValueCents, professional.completedMinutes, period, "cents_per_hour", "Não compara qualidade ou produtividade; jornadas e serviços podem variar."));
  });
  if (snapshot.previousPeriod) {
    indicators.push(amount("previous_bookings", "Agendamentos no período anterior", snapshot.previousPeriod.totals.bookings, `${snapshot.previousPeriod.start} a ${snapshot.previousPeriod.end}`, "count"));
    indicators.push(amount("previous_estimated_value", "Valor concluído estimado no período anterior", snapshot.previousPeriod.totals.completedValueCents, `${snapshot.previousPeriod.start} a ${snapshot.previousPeriod.end}`, "cents"));
  }
  add(ratio("completion_rate", "Taxa de conclusão dos agendamentos", snapshot.totals.completed, snapshot.totals.bookings, period, "percent", "Agendamentos futuros ainda confirmados reduzem a taxa."));
  const topHours = [...snapshot.hours].sort((a, b) => b.bookings - a.bookings).slice(0, 3);
  add(ratio("top3_hours_share", "Participação dos três horários mais procurados", topHours.reduce((sum, hour) => sum + hour.bookings, 0), snapshot.totals.bookings, period, "percent", "Descreve concentração; não mede ocupação."));
  add(ratio("top_service_value_share", "Participação do serviço líder no valor concluído estimado", Math.max(0, ...snapshot.services.map((service) => service.completedValueCents)), snapshot.totals.completedValueCents, period, "percent", "Valor cadastrado, não receita recebida."));
  if (snapshot.previousPeriod) {
    const prev = snapshot.previousPeriod.totals;
    const comparison = `${snapshot.previousPeriod.start} a ${snapshot.period.end}`;
    add(ratio("bookings_change", "Variação de agendamentos contra o período anterior", snapshot.totals.bookings - prev.bookings, prev.bookings, comparison, "percent", "Períodos de trinta dias; sazonalidade não foi ajustada."));
    add(ratio("estimated_value_change", "Variação do valor concluído estimado contra o período anterior", snapshot.totals.completedValueCents - prev.completedValueCents, prev.completedValueCents, comparison, "percent", "Valor cadastrado, não receita recebida."));
  }
  const opportunities: IntelligencePayload["opportunities"] = [];
  const observedDays = snapshot.weekdays.map((day, index) => ({ day, index, average: occurrences[index] ? day.completed / occurrences[index] : 0 })).filter(({ day }) => day.bookings > 0);
  if (observedDays.length > 0) {
    observedDays.sort((a, b) => b.average - a.average);
    opportunities.push({ id: "weekday_most_completed", title: `Maior média de atendimentos concluídos: ${observedDays[0].day.day}`, indicatorIds: [`weekday_${observedDays[0].index}_completed_per_occurrence`], limitation: "Comparação descritiva; disponibilidade e dia atual incompleto não foram ajustados." });
    if (observedDays.length > 1) opportunities.push({ id: "weekday_least_completed", title: `Menor média entre dias com agendamentos: ${observedDays.at(-1)!.day.day}`, indicatorIds: [`weekday_${observedDays.at(-1)!.index}_completed_per_occurrence`], limitation: "Dias sem agendamentos foram excluídos porque podem estar fechados." });
  }
  const noShowDays = snapshot.weekdays.map((day, index) => ({ index, rate: day.bookings >= 3 ? day.no_show / day.bookings : -1 })).filter((day) => day.rate > 0).sort((a, b) => b.rate - a.rate);
  if (noShowDays.length > 0) opportunities.push({ id: "weekday_highest_no_show", title: `Maior taxa de faltas entre dias com ao menos três agendamentos: ${snapshot.weekdays[noShowDays[0].index].day}`, indicatorIds: [`weekday_${noShowDays[0].index}_no_show_rate`], limitation: "Amostra pequena por dia; não indica a causa das faltas." });
  const serviceRates = indicators.filter((indicator) => indicator.id.startsWith("service_") && indicator.id.endsWith("_estimated_value_per_hour"));
  if (serviceRates.length > 0) {
    const highest = [...serviceRates].sort((a, b) => b.value - a.value)[0];
    opportunities.push({ id: "service_highest_estimated_hour", title: "Serviço com maior valor estimado por hora agendada entre os exibidos", indicatorIds: [highest.id], limitation: "Preço cadastrado não comprova recebimento, margem ou lucro; duração real pode diferir." });
  }
  const datasets = [
    { id: "weekday_movement", indicatorIds: indicators.filter((item) => item.id.endsWith("_completed_per_occurrence")).map((item) => item.id) },
    { id: "weekday_estimated_value", indicatorIds: indicators.filter((item) => /^weekday_\d+_estimated_value$/.test(item.id)).map((item) => item.id) },
    { id: "service_estimated_value_per_hour", indicatorIds: serviceRates.map((item) => item.id) },
    { id: "absences", indicatorIds: ["no_show_rate", "cancellation_rate"].filter((id) => indicators.some((item) => item.id === id)) },
    { id: "period_comparison", indicatorIds: ["bookings", "previous_bookings", "estimated_completed_value", "previous_estimated_value"].filter((id) => indicators.some((item) => item.id === id)) },
  ].filter((dataset) => dataset.indicatorIds.length > 0);
  return { period, indicators, opportunities, datasets, unavailable: ["receita recebida", "lucro", "margem", "ocupação e horas disponíveis", "antecedência e motivo dos cancelamentos"] };
}
