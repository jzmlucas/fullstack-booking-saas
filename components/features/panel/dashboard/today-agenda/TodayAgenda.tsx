"use client";

import { usePanelPath } from "@/lib/panel-client";
import { Calendar, ChevronRight } from "lucide-react";
import Link from "next/link";

type TodayAgendaProps = {
  appointments: any[];
  timeZone: string;
};

export function TodayAgenda({ appointments, timeZone }: TodayAgendaProps) {
  const panelPath = usePanelPath();
  const labels: Record<string, string> = { confirmed: "Confirmado", completed: "Concluído", no_show: "Falta", cancelled: "Cancelado", hold: "Aguardando" };
  return <section aria-labelledby="today-agenda-title" className="overflow-hidden rounded-2xl border border-line bg-white">
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5"><div><h2 id="today-agenda-title" className="font-semibold text-ink">Agenda de hoje</h2><p className="mt-1 text-xs text-muted">{appointments.length} {appointments.length === 1 ? "horário" : "horários"} no estabelecimento</p></div><Link href={panelPath("/painel/agenda")} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-bold text-brand-ink hover:bg-brand-soft">Abrir agenda <ChevronRight className="h-4 w-4" /></Link></div>
    {appointments.length ? <ol className="divide-y divide-line/70">{appointments.slice(0, 6).map((appointment) => <li key={appointment.id} className="grid grid-cols-[54px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-5"><time dateTime={appointment.startAt} className="text-sm font-bold tabular-nums text-ink">{new Date(appointment.startAt).toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" })}</time><div className="min-w-0"><div className="truncate text-sm font-semibold text-ink">{appointment.customerName}</div><div className="truncate text-xs text-muted">{appointment.serviceName} · {appointment.professionalName}{appointment.durationMinutes ? ` · ${appointment.durationMinutes} min` : ""}</div></div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${appointment.status === "completed" ? "bg-success-soft text-success-dark" : appointment.status === "cancelled" || appointment.status === "no_show" ? "bg-red-50 text-danger" : appointment.status === "hold" ? "bg-amber-50 text-amber-800" : "bg-brand-soft text-brand-ink"}`}>{labels[appointment.status] || "Situação indisponível"}</span></li>)}{appointments.length > 6 && <li className="px-5 py-3 text-center text-xs text-muted">+ {appointments.length - 6} horários na agenda</li>}</ol> : <div className="px-5 py-10 text-center"><Calendar className="mx-auto h-7 w-7 text-disabled" /><p className="mt-3 text-sm font-semibold text-ink">Nenhum horário para hoje</p><p className="mt-1 text-xs text-muted">Novos agendamentos aparecerão aqui.</p><Link href={`${panelPath("/painel/agenda")}?novo=1`} className="mt-4 inline-flex min-h-10 items-center rounded-xl bg-brand px-4 text-xs font-bold text-white">Criar agendamento</Link></div>}
  </section>;
}
