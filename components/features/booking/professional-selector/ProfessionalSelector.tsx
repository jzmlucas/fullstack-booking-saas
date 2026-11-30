import React from "react";
import { Sparkles } from "lucide-react";
import { Professional } from "@/lib/types";

interface ProfessionalSelectorProps {
  professionals: Professional[];
  selectedProfId: string;
  onSelectProfessional: (profId: string) => void;
  onNavigateProfessional?: (profId: string) => void;
}

export const ProfessionalSelector: React.FC<ProfessionalSelectorProps> = ({
  professionals,
  selectedProfId,
  onSelectProfessional,
  onNavigateProfessional = onSelectProfessional,
}) => {
  const ids = ["any", ...professionals.map((prof) => prof.id)];
  const moveSelection = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + ids.length) % ids.length;
    onNavigateProfessional(ids[next]);
    (event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next])?.focus();
  };
  return (
    <section className="space-y-4">
      <div role="radiogroup" aria-label="Profissional" className="flex min-w-0 snap-x gap-2 overflow-x-auto pb-2 sm:grid sm:grid-cols-3 sm:gap-3 md:grid-cols-4">
        <button
          type="button"
          onClick={() => onSelectProfessional("any")}
          onKeyDown={(event) => moveSelection(event, 0)}
          role="radio"
          aria-checked={selectedProfId === "any"}
          tabIndex={selectedProfId === "any" ? 0 : -1}
          className={`min-h-28 min-w-32 w-32 shrink-0 snap-start p-2.5 rounded-2xl text-center border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:min-h-28 sm:min-w-0 sm:w-auto sm:p-3 ${
            selectedProfId === "any"
              ? "bg-brand-soft border-brand shadow-brand"
              : "bg-white border-line hover:border-brand/30"
          }`}
        >
          <div className="mx-auto mb-1.5 flex h-10 w-10 items-center justify-center rounded-full bg-canvas text-xs font-bold text-brand-ink sm:mb-2 sm:h-12 sm:w-12">
            <Sparkles className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <p className="text-xs font-semibold text-ink">Sem preferência</p>
          <p className="text-[10px] leading-4 text-muted">Primeiro livre</p>
        </button>

        {professionals.map((prof, index) => {
          const isSelected = selectedProfId === prof.id;
          return (
            <button
              key={prof.id}
              type="button"
              onClick={() => onSelectProfessional(prof.id)}
              onKeyDown={(event) => moveSelection(event, index + 1)}
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`min-h-28 min-w-32 w-32 shrink-0 snap-start p-2.5 rounded-2xl text-center border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:min-h-28 sm:min-w-0 sm:w-auto sm:p-3 ${
                isSelected
                  ? "bg-brand-soft border-brand shadow-brand"
                  : "bg-white border-line hover:border-brand/30"
              }`}
            >
              {prof.avatar_url ? <img src={prof.avatar_url} alt="" className="mx-auto mb-1.5 h-10 w-10 rounded-full border border-line object-cover sm:mb-2 sm:h-12 sm:w-12" /> : <span aria-hidden="true" className="mx-auto mb-1.5 grid h-10 w-10 place-items-center rounded-full border border-line bg-brand-soft text-sm font-bold text-brand-ink sm:mb-2 sm:h-12 sm:w-12">{prof.name.trim().slice(0, 2).toLocaleUpperCase("pt-BR")}</span>}
              <p className="line-clamp-2 text-xs font-semibold leading-4 text-ink">{prof.name}</p>
              {prof.bio && <p className="text-[11px] text-muted line-clamp-2">{prof.bio}</p>}
            </button>
          );
        })}
      </div>
    </section>
  );
};
