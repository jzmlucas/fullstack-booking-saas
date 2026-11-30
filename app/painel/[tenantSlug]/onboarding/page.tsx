"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { CheckCircle2, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

type OnboardingData = {
  steps: {
    whatsapp: boolean;
    publicPage: boolean;
    services: boolean;
    professionals: boolean;
    hours: boolean;
  };
  whatsappStatus: string;
  publicUrl: string;
};

type Step = {
  key: keyof OnboardingData["steps"];
  label: string;
  href: string;
};

export default function OnboardingPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [data, setData] = useState<OnboardingData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setError("");
        const response = await panelFetch("/api/painel/onboarding", {
          cache: "no-store",
        });
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload.error || "Não foi possível carregar os primeiros passos.");
        }

        if (!cancelled) setData(payload);
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Não foi possível carregar os primeiros passos."
          );
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  const steps: Step[] = data
    ? [
        {
          key: "whatsapp",
          label: "Conecte o WhatsApp para configurar mensagens",
          href: panelPath("/painel/whatsapp"),
        },
        {
          key: "publicPage",
          label: "Revise e compartilhe sua página de agendamento",
          href: data.publicUrl,
        },
        {
          key: "services",
          label: "Adicione os serviços que você oferece",
          href: panelPath("/painel/servicos"),
        },
        {
          key: "professionals",
          label: "Cadastre quem atende",
          href: panelPath("/painel/profissionais"),
        },
        {
          key: "hours",
          label: "Defina os horários de atendimento",
          href: panelPath("/painel/configuracoes"),
        },
      ]
    : [];

  if (error) {
    return (
      <div className="max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
        <p className="font-semibold">Não foi possível carregar os primeiros passos.</p>
        <p className="mt-1">Confira sua conexão e tente carregar a configuração novamente. Se continuar sem acesso, fale com o suporte.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 rounded-xl bg-white px-4 py-2 font-semibold text-red-700 shadow-sm"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!data) {
    return <div className="max-w-2xl text-sm text-muted">Carregando...</div>;
  }

  const completed = steps.filter((step) => data.steps[step.key]).length;
  const progress = Math.round((completed / steps.length) * 100);

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Comece por aqui</h1>
        <p className="text-sm text-muted">
          Prepare os serviços, horários e profissionais que aparecerão na sua página. O WhatsApp é opcional e pode ser configurado quando quiser.
        </p>
      </div>

      <div className="rounded-2xl border border-line bg-white p-5" aria-label={`Configuração ${progress}% concluída`}>
        <div className="flex items-center justify-between gap-3 text-sm"><strong className="text-ink">Sua configuração</strong><span className="font-semibold text-brand-ink">{completed} de {steps.length} etapas</span></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-brand-soft" role="progressbar" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={steps.length} aria-label="Etapas concluídas">
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
        {completed < steps.length && <p className="mt-3 text-xs text-muted">Próximo passo: {steps.find((step) => !data.steps[step.key])?.label}.</p>}
        {completed === steps.length && <p className="mt-3 text-xs font-semibold text-brand-ink">Configuração concluída. Compartilhe a página para que clientes consultem seus horários.</p>}
      </div>

      <div className="space-y-3">
        {steps.map((step) => (
          <Link
            href={step.href}
            key={step.key}
            className="flex items-center gap-4 rounded-2xl border border-line bg-white p-5"
          >
            <CheckCircle2
              className={`h-6 w-6 ${
                data.steps[step.key] ? "text-brand-ink" : "text-slate-300"
              }`}
            />
            <span className="flex-1 text-sm font-semibold">{step.label}</span>
            <ChevronRight className="h-4 w-4 text-muted" />
          </Link>
        ))}
      </div>
    </div>
  );
}
