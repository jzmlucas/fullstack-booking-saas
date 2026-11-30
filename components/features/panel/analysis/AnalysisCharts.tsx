import type { ReactNode } from "react";
import type { BarDatum, ColumnDatum, ComparisonDatum, AnalysisChartData } from "@/lib/analysis-chart-data";

/*
 * Charts are plain HTML/CSS so they print, scale to phone width and need no
 * dependency. Every value is also present as text (visible or screen-reader
 * only), so color is never the only carrier of meaning.
 */
const BAR = "var(--brand)";
const TRACK = "var(--brand-soft)";
const keepColors = { printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" } as const;

export function ChartCard({ title, description, aiNote, children }: { title: string; description: string; aiNote?: string; children: ReactNode }) {
  return (
    <figure className="min-w-0 rounded-xl border border-line bg-white p-4 [break-inside:avoid]">
      <figcaption>
        <h4 className="text-sm font-bold text-ink">{title}</h4>
        <p className="mt-1 text-xs text-muted">{description}</p>
        {aiNote && <p className="mt-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-xs text-ink"><strong>Por que olhar:</strong> {aiNote}</p>}
      </figcaption>
      <div className="mt-4">{children}</div>
    </figure>
  );
}

export function BarChart({ items, label }: { items: BarDatum[]; label: string }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  if (items.length === 0) return <p className="text-xs text-muted">Sem dados suficientes neste período.</p>;
  return (
    <ul aria-label={label} className="space-y-3">
      {items.map((item) => (
        <li key={item.label}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate font-semibold text-ink" title={item.label}>{item.label}</span>
            <span className="shrink-0 tabular-nums text-ink">{item.display}</span>
          </div>
          <div className="mt-1 h-3 overflow-hidden rounded-full" style={{ background: TRACK, ...keepColors }} aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${item.value > 0 ? Math.max(2, item.value / max * 100) : 0}%`, background: BAR, ...keepColors }} />
          </div>
          {item.note && <p className="mt-1 text-[11px] text-muted">{item.note}</p>}
        </li>
      ))}
    </ul>
  );
}

export function ColumnChart({ items, label, highlight = "max" }: { items: ColumnDatum[]; label: string; highlight?: "max" | "none" }) {
  const max = Math.max(0, ...items.map((item) => item.value));
  if (items.length === 0 || max === 0) return <p className="text-xs text-muted">Sem dados suficientes neste período.</p>;
  const labelAll = items.length <= 8;
  return (
    <div>
      <ul aria-label={label} className="flex h-40 items-end gap-1 sm:gap-2">
        {items.map((item) => {
          const isMax = highlight === "max" && item.value === max;
          return (
            <li key={item.label} title={item.tooltip} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center">
              <span className={`mb-1 block truncate text-[10px] tabular-nums text-ink ${labelAll || isMax ? "" : "invisible"}`}>{item.display}</span>
              <span className="block w-full rounded-t-md" style={{ height: `${item.value > 0 ? Math.max(2, item.value / max * 100) : 0}%`, maxHeight: "calc(100% - 1.25rem)", background: BAR, opacity: isMax || highlight === "none" ? 1 : 0.55, ...keepColors }} aria-hidden="true" />
              <span className="mt-1 block truncate text-[10px] text-muted">{item.label}</span>
              <span className="sr-only">{item.tooltip}</span>
            </li>
          );
        })}
      </ul>
      {highlight === "max" && <p className="mt-2 text-[11px] text-muted">A coluna mais forte marca o maior valor. Os detalhes também aparecem no texto de cada coluna.</p>}
    </div>
  );
}

export function ComparisonChart({ items }: { items: ComparisonDatum[] }) {
  if (items.length === 0) return <p className="text-xs text-muted">Sem período anterior para comparar.</p>;
  return (
    <ul aria-label="Comparação com o período anterior" className="space-y-4">
      {items.map((item) => {
        const max = Math.max(1, item.current, item.previous);
        return (
          <li key={item.label}>
            <div className="flex items-baseline justify-between gap-3 text-xs"><span className="font-semibold text-ink">{item.label}</span><span className="tabular-nums text-muted">{item.changeText}</span></div>
            {([["Atual", item.current, item.currentDisplay, BAR], ["Anterior", item.previous, item.previousDisplay, "var(--disabled)"]] as const).map(([name, value, display, color]) => (
              <div key={name} className="mt-1 flex items-center gap-2 text-[11px]">
                <span className="w-14 shrink-0 text-muted">{name}</span>
                <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: TRACK, ...keepColors }} aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${value > 0 ? Math.max(2, value / max * 100) : 0}%`, background: color, ...keepColors }} /></div>
                <span className="w-24 shrink-0 text-right tabular-nums text-ink">{display}</span>
              </div>
            ))}
          </li>
        );
      })}
    </ul>
  );
}

export function Heatmap({ rows, max }: { rows: AnalysisChartData["heatmap"]; max: number }) {
  if (max === 0) return <p className="text-xs text-muted">Sem agendamentos para o mapa de movimento.</p>;
  const hours = rows[0]?.cells.map((cell) => cell.hour).filter((hour) => rows.some((row) => row.cells.find((cell) => cell.hour === hour)?.bookings)) ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-separate border-spacing-0.5 text-center text-[10px]">
        <caption className="sr-only">Agendamentos por dia da semana e hora</caption>
        <thead><tr><th scope="col" className="w-12" /><>{hours.map((hour) => <th key={hour} scope="col" className="font-normal text-muted">{String(hour).padStart(2, "0")}h</th>)}</></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.weekday}>
              <th scope="row" className="pr-1 text-left font-semibold text-ink">{row.weekday.slice(0, 3)}</th>
              {hours.map((hour) => {
                const bookings = row.cells.find((cell) => cell.hour === hour)?.bookings ?? 0;
                const intensity = bookings / max;
                return <td key={hour} title={`${row.weekday}, ${String(hour).padStart(2, "0")}h: ${bookings} agendamentos`} className="h-7 rounded" style={{ background: bookings === 0 ? "var(--brand-soft)" : `color-mix(in srgb, var(--brand-dark) ${Math.round(25 + intensity * 75)}%, white)`, color: intensity > 0.45 ? "white" : "var(--ink)", opacity: bookings === 0 ? 0.5 : 1, ...keepColors }}>{bookings > 0 ? bookings : ""}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-muted">Quanto mais escura a célula, mais agendamentos iniciados. Células claras podem ser dias fechados; isto não mede ocupação.</p>
    </div>
  );
}
