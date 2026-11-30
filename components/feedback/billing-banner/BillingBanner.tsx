"use client";
import { usePanelPath } from "@/lib/panel-client";

import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, CreditCard } from "lucide-react";
import type { AccessState } from "@/lib/billing-access";

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function BillingBanner({ access }: { access: AccessState | null | undefined }) {
  const panelPath = usePanelPath();
  if (!access || access.state === "active") return null;

  if (access.state === "trialing") {
    const urgent = (access.daysRemaining ?? 0) <= 3;
    return (
      <div className={`mb-4 flex flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${urgent ? "border-amber-200 bg-amber-50" : "border-brand/20 bg-brand-soft"}`} role="status">
        <div className="flex min-w-0 items-start gap-3">
          <Clock3 className={`mt-0.5 h-5 w-5 shrink-0 ${urgent ? "text-amber-700" : "text-brand-ink"}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className={`text-sm font-extrabold ${urgent ? "text-amber-900" : "text-brand-ink"}`}>
              {access.daysRemaining === 0 ? "Seu teste termina hoje." : `Seu teste grátis termina em ${access.daysRemaining} dia${access.daysRemaining === 1 ? "" : "s"}.`}
            </p>
            <p className={`mt-0.5 text-xs ${urgent ? "text-amber-800" : "text-muted"}`}>
              Data de término: <strong>{formatDate(access.trialEndsAt)}</strong>. Assine para continuar sem interrupção.
            </p>
          </div>
        </div>
        <Link href={panelPath("/painel/plano")}  className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold text-white transition ${urgent ? "bg-amber-700 hover:bg-amber-800" : "bg-brand hover:bg-brand-dark"}`}>
          Assinar <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  if (access.state === "past_due") {
    return (
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
        <div className="flex min-w-0 items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-amber-900">Pagamento pendente.</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Regularize até <strong>{formatDate(access.graceEndsAt)}</strong> para evitar a suspensão da conta.
            </p>
          </div>
        </div>
        <Link href={panelPath("/painel/plano")}  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-700 px-4 text-xs font-extrabold text-white transition hover:bg-amber-800">
          Regularizar <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-4" role="alert">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-red-900">Sua conta está sem acesso operacional.</p>
          <p className="mt-0.5 text-xs leading-5 text-red-800">Seus dados continuam salvos. Regularize o plano para voltar a receber agendamentos e usar o painel.</p>
          <Link href={panelPath("/painel/plano")}  className="mt-3 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 text-xs font-extrabold text-white transition hover:bg-red-800">
            Regularizar plano <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
