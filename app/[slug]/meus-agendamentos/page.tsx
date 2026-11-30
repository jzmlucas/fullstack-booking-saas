"use client";

import { use, useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowLeft, Bell, CalendarDays, ChevronLeft, ChevronRight, Clock, Plus } from "lucide-react";
import { bookingCalendarIcs } from "@/lib/public-booking-calendar";
import { formatBRL } from "@/lib/utils";
import { hexToRgb, readableTextOnColor, THEME_PRESETS } from "@/lib/themes";

type Appointment = {
  id: string;
  start_at: string;
  end_at: string;
  service_name: string;
  duration_minutes: number;
  price_cents: number;
  professional_name: string;
  status: string;
  cancel_token: string;
  reminder_enabled: boolean;
  reminder_offset_minutes: number | null;
  reminder_channel: "whatsapp" | "calendar";
  reminder_sent_at: string | null;
};

function localDay(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

export default function MyAppointmentsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [timeZone, setTimeZone] = useState("America/Sao_Paulo");
  const [tenantName, setTenantName] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#0DB88D");
  const [themePreset, setThemePreset] = useState("default-green");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneRequired, setPhoneRequired] = useState(false);
  const [tab, setTab] = useState<"upcoming" | "history">("upcoming");
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [savingId, setSavingId] = useState<string | null>(null);

  const applyResult = (data: { appointments?: Appointment[]; timezone?: string; tenantName?: string; primaryColor?: string; themePreset?: string; requiresPhone?: boolean }) => {
    setAppointments(data.appointments || []);
    setPhoneRequired(Boolean(data.requiresPhone));
    setTimeZone(data.timezone || "America/Sao_Paulo");
    setTenantName(data.tenantName || slug);
    setPrimaryColor(data.primaryColor || "#0DB88D");
    setThemePreset(data.themePreset || "default-green");
  };

  const loadByPhone = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(slug)}/my-appointments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }), cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível buscar os agendamentos.");
      applyResult(data);
      if (!data.appointments?.length) setError("Nenhum agendamento encontrado para este telefone.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível buscar os agendamentos."); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/public/${encodeURIComponent(slug)}/my-appointments`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar os agendamentos.");
        applyResult(data);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar os agendamentos."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [slug]);

  const today = localDay(new Date().toISOString(), timeZone);
  const daysWithBookings = useMemo(() => new Set(appointments.map((appointment) => localDay(appointment.start_at, timeZone))), [appointments, timeZone]);
  const calendarStart = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const visible = appointments.filter((appointment) => tab === "upcoming"
    ? appointment.status === "confirmed" && new Date(appointment.start_at).getTime() >= Date.now()
    : appointment.status !== "confirmed" || new Date(appointment.start_at).getTime() < Date.now());

  const updateReminder = async (appointment: Appointment, enabled: boolean, offset = appointment.reminder_offset_minutes || 60) => {
    setSavingId(appointment.id);
    setError("");
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(slug)}/manage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: appointment.cancel_token, action: "reminder", reminderEnabled: enabled, reminderOffsetMinutes: offset }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o lembrete.");
      setAppointments((current) => current.map((item) => item.id === appointment.id ? { ...item, ...data.reminder } : item));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível atualizar o lembrete."); }
    finally { setSavingId(null); }
  };

  const addToCalendar = (appointment: Appointment) => {
    const ics = bookingCalendarIcs({ id: appointment.id, service: appointment.service_name, establishment: tenantName || slug,
      professional: appointment.professional_name, startAt: appointment.start_at, endAt: appointment.end_at,
      reminderOffsetMinutes: appointment.reminder_enabled ? appointment.reminder_offset_minutes as 30 | 60 | 120 | 1440 : null });
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "agendamento-folhaagenda.ics";
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const selectedTheme = THEME_PRESETS.find((item) => item.id === themePreset) || THEME_PRESETS[0];
  const themeStyle = { "--brand": primaryColor, "--brand-dark": themePreset === "default-green" ? "#087F66" : selectedTheme.hoverColor,
    "--brand-ink": themePreset === "default-green" ? "#087F66" : selectedTheme.textColor,
    "--brand-soft": `rgba(${hexToRgb(primaryColor)}, 0.12)`, "--primary-text": readableTextOnColor(primaryColor) } as CSSProperties;

  return <main style={themeStyle} className="mx-auto min-h-dvh max-w-2xl bg-canvas px-4 pb-28 pt-5 text-ink">
    <header className="flex items-center gap-3"><Link href={`/${encodeURIComponent(slug)}`} aria-label="Voltar à agenda" className="grid h-11 w-11 place-items-center rounded-xl bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><ArrowLeft className="h-5 w-5" /></Link><div><p className="text-xs text-muted">Minha agenda</p><h1 className="text-xl font-bold">Meus agendamentos</h1></div></header>
    <section aria-label="Calendário" className="mt-5 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between"><h2 className="text-base font-bold capitalize">{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(month)}</h2><div className="flex gap-1"><button type="button" aria-label="Mês anterior" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><ChevronLeft className="h-5 w-5" /></button><button type="button" aria-label="Próximo mês" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><ChevronRight className="h-5 w-5" /></button></div></div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center text-xs text-muted">{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => <span key={day}>{day}</span>)}</div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center">{Array.from({ length: calendarStart }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length: daysInMonth }, (_, index) => { const date = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`; return <span key={date} aria-label={`${index + 1}${daysWithBookings.has(date) ? ", com agendamento" : ""}`} className={`flex min-h-10 flex-col items-center justify-center rounded-xl text-sm ${date === today ? "bg-brand text-[var(--primary-text)]" : ""}`}>{index + 1}{daysWithBookings.has(date) && <span aria-hidden="true" className={`mt-0.5 h-1.5 w-1.5 rounded-full ${date === today ? "bg-[var(--primary-text)]" : "bg-brand"}`} />}</span>; })}</div>
    </section>
    <div className="mt-5 flex rounded-xl bg-white p-1"><button type="button" onClick={() => setTab("upcoming")} aria-pressed={tab === "upcoming"} className={`min-h-11 flex-1 rounded-lg text-sm font-semibold ${tab === "upcoming" ? "bg-brand-soft text-brand-ink" : "text-muted"}`}>Próximos</button><button type="button" onClick={() => setTab("history")} aria-pressed={tab === "history"} className={`min-h-11 flex-1 rounded-lg text-sm font-semibold ${tab === "history" ? "bg-brand-soft text-brand-ink" : "text-muted"}`}>Histórico</button></div>
    {phoneRequired && <form onSubmit={loadByPhone} className="mt-4 rounded-2xl bg-white p-4 shadow-sm"><label htmlFor="appointments-phone" className="text-sm font-semibold">Buscar pelo telefone</label><p className="mt-1 text-xs text-muted">Use o mesmo telefone informado no agendamento.</p><div className="mt-3 flex gap-2"><input id="appointments-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(11) 99999-9999" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line px-3 text-sm" /><button type="submit" disabled={loading || phone.trim().length < 8} className="min-h-11 rounded-xl bg-brand px-4 text-sm font-bold text-[var(--primary-text)] disabled:opacity-50">Buscar</button></div></form>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-danger">{error}</p>}
    {loading ? <p role="status" className="mt-5 text-sm text-muted">Carregando agendamentos…</p> : visible.length === 0 ? <div className="mt-4 rounded-2xl bg-white p-6 text-center"><CalendarDays aria-hidden="true" className="mx-auto h-7 w-7 text-brand-ink" /><p className="mt-2 text-sm font-semibold">Nenhum agendamento nesta seção</p><p className="mt-1 text-xs text-muted">Os agendamentos feitos neste navegador aparecem aqui.</p></div> : <ul className="mt-4 space-y-3">{visible.map((appointment) => <li key={appointment.id} className="rounded-2xl bg-white p-4 shadow-sm"><div className="flex justify-between gap-3"><div className="min-w-0"><h2 className="font-bold">{appointment.service_name}</h2><p className="mt-1 text-xs text-muted">{appointment.professional_name}</p></div><span className="text-right text-xs font-semibold text-brand-ink">{appointment.status === "confirmed" ? "Confirmado" : appointment.status === "cancelled" ? "Cancelado" : appointment.status}</span></div><p className="mt-3 flex items-center gap-2 text-sm"><Clock aria-hidden="true" className="h-4 w-4 text-brand-ink" />{new Intl.DateTimeFormat("pt-BR", { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(appointment.start_at))} · {formatBRL(appointment.price_cents)}</p>{tab === "upcoming" && <><div className="mt-3 flex items-center gap-2 border-t border-line pt-3"><Bell aria-hidden="true" className="h-4 w-4 text-brand-ink" /><label htmlFor={`reminder-${appointment.id}`} className="flex-1 text-xs font-semibold">Lembrar-me antes</label><input id={`reminder-${appointment.id}`} type="checkbox" checked={appointment.reminder_enabled} disabled={savingId === appointment.id || !!appointment.reminder_sent_at} onChange={(event) => void updateReminder(appointment, event.target.checked)} className="h-5 w-5 accent-[var(--brand)]" /></div>{appointment.reminder_enabled && <select aria-label={`Antecedência do lembrete de ${appointment.service_name}`} value={appointment.reminder_offset_minutes || 60} disabled={savingId === appointment.id || !!appointment.reminder_sent_at} onChange={(event) => void updateReminder(appointment, true, Number(event.target.value))} className="mt-2 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm"><option value={30}>30 minutos antes</option><option value={60}>1 hora antes</option><option value={120}>2 horas antes</option><option value={1440}>1 dia antes</option></select>}<p className="mt-1 text-xs text-muted">{appointment.reminder_channel === "whatsapp" ? "WhatsApp, se a conexão estiver disponível" : "Salve no calendário para receber o alerta"}</p></>}<div className="mt-3 flex flex-wrap gap-2"><Link href={`/${encodeURIComponent(slug)}/meu-agendamento/${encodeURIComponent(appointment.cancel_token)}`} className="inline-flex min-h-11 items-center rounded-xl border border-line px-3 text-xs font-semibold text-brand-ink">Ver, remarcar ou cancelar</Link><button type="button" onClick={() => addToCalendar(appointment)} className="inline-flex min-h-11 items-center rounded-xl border border-line px-3 text-xs font-semibold text-ink">Adicionar ao calendário</button></div></li>)}</ul>}
    <Link href={`/${encodeURIComponent(slug)}`} aria-label="Fazer novo agendamento" className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 grid h-14 w-14 place-items-center rounded-2xl bg-brand text-[var(--primary-text)] shadow-brand-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><Plus className="h-6 w-6" /></Link>
  </main>;
}
