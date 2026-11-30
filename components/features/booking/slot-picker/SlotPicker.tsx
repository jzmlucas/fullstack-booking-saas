"use client";

import React, { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { TimeSlot } from "@/lib/types";

interface SlotPickerProps {
  slots: TimeSlot[];
  loading: boolean;
  error?: string;
  selectedDate: string;
  onDateChange: (date: string) => void;
  onSlotClick: (slot: TimeSlot) => void;
  selectedSlot?: TimeSlot | null;
  onFindNext?: () => void;
  nextLoading?: boolean;
  timeZone: string;
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const PERIODS = [
  { label: "Manhã", start: 5, end: 12 },
  { label: "Tarde", start: 12, end: 18 },
  { label: "Noite", start: 18, end: 24 },
] as const;
const DAY_COUNT = 7;

function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T12:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

function formatLongDate(date: string, timeZone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

export const SlotPicker: React.FC<SlotPickerProps> = ({
  slots,
  loading,
  error,
  selectedDate,
  onDateChange,
  onSlotClick,
  selectedSlot,
  onFindNext,
  nextLoading,
  timeZone,
}) => {
  const [calendarExpanded, setCalendarExpanded] = useState(false);
  const today = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }, [timeZone]);
  const days = useMemo(() => {
    const firstVisibleDay = selectedDate < today ? today : addDays(selectedDate, -2);
    return Array.from({ length: DAY_COUNT }, (_, index) => addDays(firstVisibleDay, index));
  }, [selectedDate, today]);
  const groupedSlots = useMemo(() => {
    const groups = PERIODS.map((period) => ({ ...period, slots: [] as TimeSlot[] }));
    for (const slot of slots) {
      const hour = Number(slot.time.slice(0, 2));
      const group = groups.find((period) => hour >= period.start && hour < period.end);
      if (group) group.slots.push(slot);
    }
    return groups;
  }, [slots]);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { timeZone, month: "long", year: "numeric" })
    .format(new Date(`${selectedDate}T12:00:00.000Z`));

  return (
    <section aria-labelledby="slot-picker-title" className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="hidden h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink sm:grid">3</span>
          <div>
            <h2 id="slot-picker-title" className="text-lg font-bold text-ink">Data e horário</h2>
            <p className="text-xs text-muted" role="status">{loading ? "Buscando horários…" : error ? "Horários indisponíveis" : `${slots.length} ${slots.length === 1 ? "horário livre" : "horários livres"}`}</p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={calendarExpanded}
          aria-controls="slot-picker-full-calendar"
          onClick={() => setCalendarExpanded((expanded) => !expanded)}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-2 text-xs font-bold text-brand-ink transition hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
        >
          <CalendarDays aria-hidden="true" className="h-4 w-4" />
          {calendarExpanded ? "Fechar calendário" : "Ver calendário"}
        </button>
      </div>

      <div className="flex items-center justify-between rounded-2xl bg-canvas px-2 py-1.5 sm:bg-transparent sm:px-0">
        <button type="button" aria-label="Dia anterior" disabled={selectedDate <= today} onClick={() => onDateChange(addDays(selectedDate, -1))} className="grid h-11 w-11 place-items-center rounded-xl text-ink hover:bg-brand-soft disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><ChevronLeft className="h-5 w-5" /></button>
        <span className="text-sm font-bold capitalize text-ink">{monthLabel}</span>
        <button type="button" aria-label="Próximo dia" onClick={() => onDateChange(addDays(selectedDate, 1))} className="grid h-11 w-11 place-items-center rounded-xl text-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><ChevronRight className="h-5 w-5" /></button>
      </div>

      <div className="-mx-1 flex snap-x snap-mandatory gap-1.5 overflow-x-auto px-1 pb-2 [scrollbar-width:thin] sm:gap-2" aria-label="Próximos dias">
        {days.map((day) => {
          const date = new Date(`${day}T12:00:00.000Z`);
          const weekday = new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "short" })
            .format(date).replace(".", "");
          const monthDay = new Intl.DateTimeFormat("pt-BR", { timeZone, day: "numeric" }).format(date);
          const selected = day === selectedDate;
          return (
            <button
              key={day}
              type="button"
              onClick={() => onDateChange(day)}
              aria-pressed={selected}
              aria-label={formatLongDate(day, timeZone)}
              className={`flex min-h-[68px] min-w-[54px] flex-1 snap-start flex-col items-center justify-center rounded-2xl border px-2 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:min-h-[68px] sm:min-w-[58px] sm:flex-none sm:px-3 ${selected ? "border-brand bg-brand text-[var(--primary-text)] shadow-sm" : "border-line bg-white text-ink hover:border-brand/50 hover:bg-brand-soft/50"}`}
            >
              <span className={`text-[11px] font-medium capitalize ${selected ? "text-[var(--primary-text)]" : "text-muted"}`}>{weekday}</span>
              <span className="mt-0.5 text-base font-bold">{monthDay}</span>
            </button>
          );
        })}
      </div>

      {calendarExpanded && (
        <div id="slot-picker-full-calendar" className="rounded-2xl border border-line bg-canvas p-4">
          <label htmlFor="slot-picker-date" className="flex items-center gap-2 text-sm font-bold text-ink">
            <CalendarDays aria-hidden="true" className="h-4 w-4 text-brand-ink" />
            Escolher outra data
          </label>
          <input
            id="slot-picker-date"
            type="date"
            value={selectedDate}
            min={today}
            onChange={(event) => onDateChange(event.target.value)}
            className="mt-3 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10 sm:w-auto"
          />
        </div>
      )}

      {loading ? (
        <div role="status" aria-label="Calculando horários livres" className="grid grid-cols-3 gap-2" >
          {[0, 1, 2, 3, 4, 5].map((index) => <span key={index} aria-hidden="true" className="h-12 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" />)}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-danger/20 bg-red-50 p-5 text-center text-sm text-danger">{error}</div>
      ) : slots.length === 0 ? (
        <div role="status" className="rounded-2xl border border-line bg-canvas p-8 text-center">
          <Clock aria-hidden="true" className="mx-auto mb-2 h-8 w-8 text-disabled" />
          <p className="text-sm font-medium text-ink">Nenhum horário disponível nesta data</p>
          <p className="mt-1 text-xs text-muted">Escolha outro dia ou profissional.</p>
          {onFindNext && <button type="button" onClick={onFindNext} disabled={nextLoading} className="mt-3 min-h-11 rounded-xl border border-brand px-4 text-xs font-bold text-brand-ink disabled:opacity-60">{nextLoading ? "Buscando…" : "Encontrar próxima vaga"}</button>}
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-5">
          {groupedSlots.filter((period) => period.slots.length > 0).map((period) => (
            <section key={period.label} aria-labelledby={`slot-period-${period.start}`} className="space-y-2">
              <h3 id={`slot-period-${period.start}`} className="text-sm font-bold text-ink">{period.label}</h3>
              <div className="grid grid-cols-3 gap-2 sm:gap-2.5 lg:grid-cols-4 xl:grid-cols-3">
                {period.slots.map((slot) => (
                  <button
                    key={slot.startAt}
                    type="button"
                    onClick={() => onSlotClick(slot)}
                    aria-pressed={selectedSlot?.startAt === slot.startAt && selectedSlot?.professionalId === slot.professionalId}
                    aria-label={`${slot.time}, ${slot.professionalName}`}
                    className={`min-h-12 rounded-xl border px-1 py-2 text-center text-xs font-semibold transition hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand active:scale-[.98] sm:px-3 sm:text-sm ${selectedSlot?.startAt === slot.startAt && selectedSlot?.professionalId === slot.professionalId ? "border-brand bg-brand-soft text-brand-ink shadow-sm" : "border-line bg-white text-ink hover:bg-brand-soft"}`}
                  >
                    <span className="block">{slot.time}</span>
                    <span className="mt-0.5 block truncate text-[10px] font-normal text-muted">{slot.professionalName.split(" ")[0]}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <p className="text-xs capitalize text-muted">{formatLongDate(selectedDate, timeZone)}</p>
    </section>
  );
};
