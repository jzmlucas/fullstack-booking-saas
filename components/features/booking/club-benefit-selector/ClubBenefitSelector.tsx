"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export type ClubBenefitChoice = { subscriptionId: string; benefitId: string };
type Benefit = {
  subscription_id: string;
  benefit_id: string;
  service_id: string | null;
  plan_name: string;
  balance: number | string;
};

/** Optional entitlement selection. The server is authoritative about ownership,
 * service eligibility and remaining balance; this component is only a hint. */
export function ClubBenefitSelector({serviceId, slug, selected, onChange}: {
  serviceId: string | null;
  slug: string;
  selected: ClubBenefitChoice | null;
  onChange: (value: ClubBenefitChoice | null) => void;
}) {
  const [benefits, setBenefits] = useState<Benefit[]>([]);
  const [state, setState] = useState<"loading"|"guest"|"ready"|"error">("loading");
  useEffect(() => {
    let live = true;
    onChange(null); // A previously selected credit cannot carry over to another service.
    setBenefits([]);
    setState("loading");
    fetch("/api/clubes/portal/beneficios?slug="+encodeURIComponent(slug), {credentials:"same-origin", cache:"no-store"})
      .then(async (response) => {
        if (response.status === 401) return { guest: true };
        if (!response.ok) throw new Error("Não foi possível consultar os benefícios.");
        return response.json();
      })
      .then((data) => {
        if (!live) return;
        if (data.guest) { setState("guest"); return; }
        setBenefits(Array.isArray(data.benefits) ? data.benefits : []);
        setState("ready");
      })
      .catch(() => { if (live) setState("error"); });
    return () => { live = false; };
  }, [serviceId, slug, onChange]);

  if (!serviceId) return null;
  const eligible = benefits.filter(b => (b.service_id === null || b.service_id === serviceId) && Number(b.balance) > 0);
  return (
    <section className="rounded-2xl border border-line bg-white p-4 sm:p-5 md:p-6" aria-label="Benefícios do clube">
      <h3 className="font-semibold text-ink">Benefício do clube (opcional)</h3>
      <p className="mt-1 text-sm text-muted">Use um crédito da sua assinatura para este serviço.</p>
      {state === "loading" && <p className="mt-3 text-sm text-muted" role="status">Consultando benefícios...</p>}
      {state === "guest" && <p className="mt-3 text-sm text-muted">Já é assinante? <Link className="underline" href={`/${encodeURIComponent(slug)}/clubes`}>Entre no portal do clube</Link> e retorne para selecionar seus créditos.</p>}
      {state === "error" && <p className="mt-3 text-sm text-red-700" role="alert">Não foi possível consultar os créditos. Você ainda pode agendar normalmente.</p>}
      {state === "ready" && eligible.length === 0 && <p className="mt-3 text-sm text-muted">Nenhum crédito disponível para este serviço. O agendamento normal continua disponível.</p>}
      {state === "ready" && eligible.length > 0 && <div className="mt-3 space-y-2">
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="radio" name="club-benefit" checked={!selected} onChange={() => onChange(null)} />
          Agendar sem usar crédito
        </label>
        {eligible.map(b => <label key={`${b.subscription_id}:${b.benefit_id}`} className="flex items-center gap-2 text-sm text-ink">
          <input type="radio" name="club-benefit"
            checked={selected?.subscriptionId === b.subscription_id && selected?.benefitId === b.benefit_id}
            onChange={() => onChange({subscriptionId:b.subscription_id, benefitId:b.benefit_id})} />
          {b.plan_name} · {b.service_id === null ? "Todos os serviços" : "Este serviço"} — {Number(b.balance)} crédito(s) disponível(is)
        </label>)}
      </div>}
      {selected && <p className="mt-3 text-xs text-muted">O crédito será reservado após a confirmação do agendamento. Informe o mesmo WhatsApp da assinatura; o sistema conferirá o saldo novamente.</p>}
    </section>
  );
}
