"use client";

import { ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import {
  CORPORATE_ICON_CATEGORIES,
  CORPORATE_ICON_FILES,
  corporateIconCategory,
  corporateIconLabel,
  corporateIconPath,
  isCorporateIconPath,
  type CorporateIconCategory,
} from "@/lib/corporate-icons";

export function CorporateIconPicker({ kind, busy = false, selectedUrl = "", draft = false, onSelect }: {
  kind: "estabelecimento" | "profissional";
  busy?: boolean;
  selectedUrl?: string;
  draft?: boolean;
  onSelect: (url: string) => void;
}) {
  const [category, setCategory] = useState<CorporateIconCategory | "Todos">("Todos");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const title = kind === "estabelecimento" ? "Ícone do estabelecimento" : "Ícone do profissional";
  const selectedFile = selectedUrl.split("/").pop() || "";
  const selectedLabel = selectedFile ? corporateIconLabel(selectedFile) : "";
  const visibleIcons = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("pt-BR");
    return CORPORATE_ICON_FILES.filter((file) => {
      const matchesCategory = category === "Todos" || corporateIconCategory(file) === category;
      const matchesSearch = !query || `${corporateIconLabel(file)} ${file}`.toLocaleLowerCase("pt-BR").includes(query);
      return matchesCategory && matchesSearch;
    });
  }, [category, search]);

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls={`${kind}-icon-catalog`} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-brand-soft/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-canvas">
          {selectedUrl ? <img src={selectedUrl} alt="" className="h-full w-full object-contain" /> : <span className="text-[9px] font-bold text-muted">Prévia</span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-[11px] text-muted">{selectedUrl ? `${selectedLabel}${draft ? " · ainda não salvo" : " · selecionado"}` : "Escolha qualquer ilustração do catálogo."}</span>
        </span>
        <span className="hidden shrink-0 rounded-full bg-brand-soft px-2.5 py-1 text-[10px] font-bold text-brand-ink sm:inline-flex">{CORPORATE_ICON_FILES.length} ícones</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && <div id={`${kind}-icon-catalog`} className="space-y-3 overflow-y-auto overscroll-contain border-t border-line px-3 pb-3 pt-3" style={{ maxHeight: "min(44dvh, 22rem)" }}>
        <div className="flex items-center gap-3 rounded-xl bg-gradient-to-r from-emerald-50 to-lime-50/60 px-3 py-2" aria-live="polite">
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-white bg-white shadow-sm">
            {selectedUrl ? <img src={selectedUrl} alt="" className="h-full w-full object-contain" /> : <span className="text-[9px] font-semibold text-muted">Prévia</span>}
          </span>
          <span className="min-w-0"><span className="block truncate text-xs font-bold text-ink">{selectedUrl ? selectedLabel : "Prévia do ícone"}</span><span className="mt-0.5 block text-[10px] leading-4 text-muted">{selectedUrl ? draft ? "Prévia não salva. Confirme em Salvar alterações." : `Ícone deste ${kind === "profissional" ? "profissional" : "estabelecimento"}.` : "Escolha uma ilustração para visualizar."}</span></span>
        </div>
        <label className="relative block">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar ícone" aria-label="Buscar ícone por nome" className="h-10 w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-3 text-xs text-ink outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/10" />
        </label>
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Filtrar ícones por categoria">
          {(["Todos", ...CORPORATE_ICON_CATEGORIES] as const).map((item) => {
            const active = category === item;
            const count = item === "Todos" ? CORPORATE_ICON_FILES.length : CORPORATE_ICON_FILES.filter((file) => corporateIconCategory(file) === item).length;
            return <button key={item} type="button" onClick={() => setCategory(item)} aria-pressed={active} className={`shrink-0 rounded-full px-3 py-1.5 text-[10px] font-bold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${active ? "bg-brand text-white" : "bg-canvas text-muted hover:bg-brand-soft hover:text-brand-ink"}`}>{item} <span className={active ? "text-white/75" : "text-disabled"}>{count}</span></button>;
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 pr-1 sm:grid-cols-4" role="group" aria-label="Ícones disponíveis">
          {visibleIcons.map((file) => {
            const url = corporateIconPath(file);
            const selected = selectedUrl === url;
            return (
              <button key={file} type="button" disabled={busy} onClick={() => onSelect(url)} aria-label={`Selecionar ${corporateIconLabel(file)}`} aria-pressed={selected} className={`group relative flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition duration-150 hover:-translate-y-0.5 hover:border-brand/60 hover:bg-brand-soft/30 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-50 motion-reduce:transform-none ${selected ? "border-brand bg-brand-soft/50 ring-2 ring-brand/15" : "border-line bg-white"}`}>
                {selected && <span className="absolute right-1 top-1 z-10 rounded-full bg-brand px-1.5 py-0.5 text-[8px] font-bold text-white">Selecionado</span>}
                <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-lg bg-canvas"><img src={url} alt="" loading="lazy" className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none" /></span>
                <span className="w-full truncate text-[10px] font-semibold leading-4 text-ink">{corporateIconLabel(file)}</span>
              </button>
            );
          })}
          {visibleIcons.length === 0 && <p className="col-span-full rounded-xl bg-canvas p-5 text-center text-xs text-muted">Nenhum ícone encontrado. Tente outra busca.</p>}
        </div>
        <p className="border-t border-line pt-2 text-[10px] leading-4 text-muted">A escolha é apenas uma prévia até salvar. Você também pode enviar sua própria imagem.</p>
      </div>}
    </section>
  );
}

export async function iconUrlToFile(url: string): Promise<File> {
  const path = new URL(url, window.location.origin).pathname;
  if (!isCorporateIconPath(path)) throw new Error("Ícone inválido.");
  const response = await fetch(path);
  if (!response.ok) throw new Error("Não foi possível carregar o ícone.");
  const blob = await response.blob();
  return new File([blob], "icone-folhaagenda.webp", { type: "image/webp" });
}
