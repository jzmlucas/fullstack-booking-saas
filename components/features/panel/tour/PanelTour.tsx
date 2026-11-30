"use client";

import { Modal } from "@/components/ui/modal";
import { usePanelPath } from "@/lib/panel-client";
import { COOKIE_CONSENT_EVENT, hasFunctionalStorageConsent } from "@/lib/cookie-consent";
import { ArrowRight, ArrowLeft, BookOpen } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

type TourStep = { title: string; description: string; href: string; action: string; note: string };
type SavedTour = { index: number; dismissed?: boolean; completed?: boolean };

export function PanelTour({ userId, tenantSlug, role, enabled = true }: { userId?: string; tenantSlug?: string; role: string; enabled?: boolean }) {
  const panelPath = usePanelPath();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [functionalStorage, setFunctionalStorage] = useState(false);
  const [resolvedTours, setResolvedTours] = useState<Record<string, true>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);
  const storageKey = userId && tenantSlug ? `folhaagenda:tour:v1:${userId}:${tenantSlug}` : "";

  const steps = useMemo<TourStep[]>(() => {
    const shared: TourStep[] = [
      { title: "Organize a agenda", description: "Escolha o dia e o profissional para acompanhar horários. Use Novo para criar um atendimento e Reagendar para alterar um existente.", href: "/painel/agenda", action: "Abrir agenda", note: "O sistema valida disponibilidade e conflitos antes de salvar." },
      { title: "Prepare os serviços", description: "Cadastre duração e preço dos atendimentos. Eles serão usados na página pública e nos benefícios dos clubes.", href: "/painel/servicos", action: "Ver serviços", note: "Comece pelos serviços que você já oferece." },
      { title: "Conheça os clubes", description: "Em Clubes, crie um rascunho, defina os benefícios e revise pagamentos antes de publicar. A área traz ajuda para cada passo.", href: "/painel/clubes", action: "Explorar clubes", note: "Um rascunho ainda não aparece para os clientes." },
    ];
    if (role === "owner") return [
      { title: "Acompanhe a Visão geral", description: "Os cards e gráficos mostram dados reais do estabelecimento. Ajuste o período e os valores nos filtros para analisar os atendimentos.", href: "/painel/metricas", action: "Ver indicadores", note: "Os filtros não alteram os agendamentos." },
      ...shared,
      { title: "Personalize o estabelecimento", description: "Em Configurações, encontre horários, identidade visual, página pública e dados do cliente. O botão Salvar alterações fica junto dessas opções.", href: "/painel/configuracoes", action: "Abrir configurações", note: "Revise as opções antes de salvar." },
      { title: "Retome quando precisar", description: "O guia de configuração mostra o que falta para deixar a agenda pronta. A Central de ajuda explica clubes, pagamentos e relatórios.", href: "/painel/onboarding", action: "Ver configuração", note: "Você pode reabrir este guia pelo botão Guia do painel." },
    ];
    return [shared[0], shared[1], ...(role === "reception" ? [{ title: "Encontre clientes", description: "Consulte o cadastro e confira os dados antes de alterar um atendimento ou orientar uma assinatura.", href: "/painel/clientes", action: "Ver clientes", note: "As opções disponíveis respeitam sua função na equipe." }] : []), shared[2], { title: "Retome quando precisar", description: "A Central de ajuda reúne instruções para agenda, clientes e clubes.", href: "/painel/ajuda", action: "Abrir ajuda", note: "Você pode reabrir este guia pelo botão Guia do painel." }];
  }, [role]);

  useEffect(() => {
    const syncStorageChoice = () => setFunctionalStorage(hasFunctionalStorageConsent());
    syncStorageChoice();
    window.addEventListener(COOKIE_CONSENT_EVENT, syncStorageChoice);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, syncStorageChoice);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    // O usuário e o estabelecimento chegam depois da autenticação do layout.
    // Não abra o guia com uma chave vazia: isso pode reapresentá-lo a cada
    // mudança de rota enquanto o painel atualiza os dados da sessão.
    if (!storageKey) {
      setOpen(false);
      return;
    }
    if (resolvedTours[storageKey]) {
      setOpen(false);
      return;
    }
    if (!functionalStorage) {
      setIndex(0);
      setOpen(true);
      return;
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "{}") as SavedTour;
      setIndex(Math.min(Math.max(0, saved.index || 0), steps.length - 1));
      if (saved.completed || saved.dismissed) {
        setResolvedTours((current) => ({ ...current, [storageKey]: true }));
      }
      setOpen(!saved.completed && !saved.dismissed);
    } catch {
      setIndex(0);
      setOpen(true);
    }
  }, [enabled, storageKey, functionalStorage, resolvedTours]);

  useEffect(() => {
    const openTour = () => { if (enabled) setOpen(true); };
    window.addEventListener("folhaagenda:open-tour", openTour);
    return () => window.removeEventListener("folhaagenda:open-tour", openTour);
  }, [enabled]);

  useEffect(() => {
    if (open) headingRef.current?.focus();
  }, [open, index]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("folhaagenda:tour-state", { detail: { open } }));
  }, [open]);

  const save = (next: SavedTour) => {
    if (!storageKey || !functionalStorage) return;
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* O guia continua nesta sessão. */ }
  };
  const resolveForCurrentBusiness = () => {
    if (storageKey) setResolvedTours((current) => ({ ...current, [storageKey]: true }));
  };
  const dismiss = () => { save({ index, dismissed: true }); resolveForCurrentBusiness(); setOpen(false); };
  const finish = () => { save({ index: steps.length - 1, completed: true }); resolveForCurrentBusiness(); setOpen(false); };
  const move = (next: number) => { setIndex(next); save({ index: next, dismissed: false }); };
  const current = steps[index];

  return <Modal isOpen={open} onClose={dismiss} title="Conheça o FolhaAgenda" maxWidth="lg">
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-muted"><span>Passo {index + 1} de {steps.length}</span><span>{Math.round(((index + 1) / steps.length) * 100)}%</span></div>
      <div role="progressbar" aria-label="Progresso do guia" aria-valuenow={index + 1} aria-valuemin={0} aria-valuemax={steps.length} className="h-2 overflow-hidden rounded-full bg-brand-soft"><div className="h-full bg-brand" style={{ width: `${((index + 1) / steps.length) * 100}%` }} /></div>
      <div><h4 ref={headingRef} tabIndex={-1} className="text-xl font-bold text-ink outline-none">{current.title}</h4><p className="mt-2 text-sm leading-6 text-muted">{current.description}</p></div>
      <p className="rounded-xl bg-brand-soft p-3 text-xs leading-5 text-brand-ink">{current.note}</p>
      <Link href={panelPath(current.href)} onClick={() => { save({ index: Math.min(index + 1, steps.length - 1), dismissed: true }); resolveForCurrentBusiness(); setOpen(false); }} className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand-ink underline underline-offset-4">{current.action}<ArrowRight className="h-4 w-4" /></Link>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <button type="button" onClick={dismiss} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-canvas">Agora não</button>
        <div className="flex gap-2">
          {index > 0 && <button type="button" onClick={() => move(index - 1)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink"><ArrowLeft className="h-4 w-4" />Voltar</button>}
          {index < steps.length - 1 ? <button type="button" onClick={() => move(index + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-ink">Próximo<ArrowRight className="h-4 w-4" /></button> : <button type="button" onClick={finish} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-ink"><BookOpen className="h-4 w-4" />Concluir guia</button>}
        </div>
      </div>
    </div>
  </Modal>;
}
