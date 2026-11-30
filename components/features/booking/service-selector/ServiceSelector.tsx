import React from "react";
import { Clock } from "lucide-react";
import { Service } from "@/lib/types";
import { formatBRL } from "@/lib/utils";

interface ServiceSelectorProps {
  services: Service[];
  selectedService: Service | null;
  onSelectService: (service: Service) => void;
}

export const ServiceSelector: React.FC<ServiceSelectorProps> = ({
  services,
  selectedService,
  onSelectService,
}) => {
  const moveSelection = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta || services.length === 0) return;
    event.preventDefault();
    const next = (index + delta + services.length) % services.length;
    onSelectService(services[next]);
    (event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next])?.focus();
  };
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-ink text-xs font-bold">
          1
        </span>
        <h2 className="text-lg font-bold text-ink">Escolha o serviço</h2>
      </div>

      <div role="radiogroup" aria-label="Serviço" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {services.map((srv, index) => {
          const isSelected = selectedService?.id === srv.id;
          return (
            <button
              key={srv.id}
              type="button"
              onClick={() => onSelectService(srv)}
              onKeyDown={(event) => moveSelection(event, index)}
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`min-h-24 p-4 rounded-2xl text-left border transition flex flex-col justify-between ${
                isSelected
                  ? "bg-brand-soft border-brand shadow-brand"
                  : "bg-white border-line hover:border-brand/30"
              }`}
            >
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-semibold text-ink text-sm sm:text-base">{srv.name}</h3>
                <span className="font-bold text-brand-ink text-sm">
                  {srv.public_price_cents == null ? "Consultar" : formatBRL(srv.public_price_cents)}
                </span>
              </div>
              {srv.description && (
                <p className="text-xs text-muted mb-3 line-clamp-2">{srv.description}</p>
              )}
              <div className="flex items-center gap-2 text-xs text-muted">
                <Clock className="w-3.5 h-3.5 text-brand-ink" />
                <span>{srv.duration_minutes} minutos</span>
              </div>
              {(srv as Service & { clubBenefits?: string[] }).clubBenefits?.length ? <p className="mt-2 rounded-lg bg-brand-soft px-2.5 py-2 text-xs font-semibold text-brand-ink">Disponível em clube: {(srv as Service & { clubBenefits?: string[] }).clubBenefits!.join(", ")}</p> : null}
            </button>
          );
        })}
      </div>
    </section>
  );
};
