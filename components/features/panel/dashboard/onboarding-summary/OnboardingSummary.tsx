"use client";

import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import Link from "next/link";
import { useEffect, useState } from "react";

type Progress = { steps: Record<string, boolean>; };

export function OnboardingSummary() {
  const panelFetch = usePanelFetch();
  const panelPath = usePanelPath();
  const [data, setData] = useState<Progress | null>(null);
  useEffect(() => {
    let active = true;
    panelFetch("/api/painel/onboarding", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((value) => { if (active && value?.steps) setData(value); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  if (!data) return null;
  const completed = Object.values(data.steps).filter(Boolean).length;
  const total = Object.keys(data.steps).length;
  if (!total || completed === total) return null;
  const progress = Math.round((completed / total) * 100);
  return <Link href={panelPath("/painel/onboarding")} className="mt-5 block rounded-2xl border border-brand/20 bg-white p-4 transition hover:border-brand/50 sm:p-5">
    <div className="flex items-center justify-between gap-3"><div><h2 className="font-bold text-ink">Comece por aqui</h2><p className="mt-1 text-sm text-muted">Conclua a configuração para preparar sua agenda pública.</p></div><span className="shrink-0 text-sm font-bold text-brand-ink">{completed}/{total}</span></div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-brand-soft" role="progressbar" aria-label="Progresso da configuração" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={total}><div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} /></div>
  </Link>;
}
