"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CreditCard,
  ExternalLink,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type BillingType = "BOLETO" | "CREDIT_CARD";

interface PlanOption {
  id: "essencial" | "profissional" | "equipe";
  name: string;
  priceMonthly: number;
  annualPriceCents: number;
  maxProfessionals: number;
  whatsappQuota: number;
  features: string[];
  relation: "current" | "upgrade" | "downgrade" | "same";
  prorationAmountCents: number | null;
  blocker: string | null;
}

interface Billing {
  plan: string;
  planId: PlanOption["id"];
  monthlyPrice: number;
  billingCycle: "monthly" | "annual";
  billingCyclePreference: "monthly" | "annual";
  contractedAmountCents: number;
  status: "trialing" | "active" | "past_due" | "suspended" | "canceled";
  trialDaysLeft: number | null;
  billingType: BillingType | null;
  hasSubscription: boolean;
  hasPendingCheckout: boolean;
  billingProfileConfigured: boolean;
  currentPeriodEnd: string | null;
  subscriptionCancelAtPeriodEnd: boolean;
  subscriptionCancelRequestedAt: string | null;
  graceEndsAt: string | null;
  activeProfessionals: number;
  plans: PlanOption[];
  pending: {
    plan: PlanOption["id"];
    planName: string;
    kind: "upgrade" | "downgrade";
    effectiveAt: string | null;
    amountCents: number | null;
    invoiceUrl: string | null;
  } | null;
  whatsapp: { used: number; reserved: number; limit: number; cycleEndsAt: string | null };
}

const billingLabels: Record<BillingType, string> = {
  BOLETO: "Pix / Boleto",
  CREDIT_CARD: "Cartão de crédito",
};

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brlCents = (cents: number) => brl(cents / 100);
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—";

function statusBadge(b: Billing) {
  switch (b.status) {
    case "trialing":
      return { text: `Teste grátis · ${b.trialDaysLeft ?? 0} dia(s) restantes`, tone: "bg-brand-soft text-brand-ink border-brand/20" };
    case "active":
      return { text: "Assinatura ativa", tone: "bg-brand-soft text-brand-ink border-brand/20" };
    case "past_due":
      return { text: "Pagamento em atraso", tone: "bg-amber-50 text-amber-800 border-amber-200" };
    case "suspended":
      return { text: "Conta suspensa", tone: "bg-red-50 text-red-700 border-red-200" };
    default:
      return { text: "Assinatura cancelada", tone: "bg-slate-100 text-muted border-line" };
  }
}

export default function PlanoPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "error"; text: string; invoiceUrl?: string | null; actionUrl?: string | null; firstDueDate?: string | null } | null>(null);
  const [billingType, setBillingType] = useState<BillingType>("BOLETO");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("annual");
  const [confirm, setConfirm] = useState<PlanOption | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await panelFetch("/api/painel/billing", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível carregar o plano.");
      setBilling(data.billing);
      if (data.billing?.billingCyclePreference === "monthly" || data.billing?.billingCyclePreference === "annual") setBillingCycle(data.billing.billingCyclePreference);
      setLoadError("");
      if (data.billing?.billingType === "BOLETO" || data.billing?.billingType === "CREDIT_CARD") setBillingType(data.billing.billingType);
    } catch (err: any) {
      setLoadError(err.message || "Não foi possível carregar o plano.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Depois de abrir a fatura do upgrade, a liberação chega pelo webhook: consulta de tempos em tempos.
  useEffect(() => {
    if (billing?.pending?.kind !== "upgrade") return;
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [billing?.pending?.kind, load]);

  async function request(url: string, method: "POST" | "DELETE", body?: unknown) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await panelFetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { const error = new Error(data.error || "Não foi possível concluir a operação."); (error as any).actionUrl = data.actionUrl || null; throw error; }
      setNotice({ type: "ok", text: data.message || "Pronto.", invoiceUrl: data.invoiceUrl ?? data.checkoutUrl ?? null, firstDueDate: data.firstDueDate ?? null });
      await load();
      return data;
    } catch (err: any) {
      setNotice({ type: "error", text: err.message || "Não foi possível concluir a operação.", actionUrl: err.actionUrl || null });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function subscribe(plan?: PlanOption["id"]) {
    const data = await request("/api/painel/billing/subscribe", "POST", { billingType, billingCycle, ...(plan ? { plan } : {}) });
    const paymentUrl = data?.checkoutUrl || data?.invoiceUrl;
    if (paymentUrl) window.open(paymentUrl, "_blank", "noopener,noreferrer");
  }

  async function changePlan(plan: PlanOption) {
    setConfirm(null);
    const data = await request("/api/painel/billing/plan", "POST", { plan: plan.id, billingType });
    if (data?.mode === "checkout" && data.invoiceUrl) window.open(data.invoiceUrl, "_blank", "noopener,noreferrer");
  }

  async function cancelSubscription() {
    if (!window.confirm("Cancelar a assinatura? Se houver um período já pago, você continuará com acesso até o fim dele e não haverá nova cobrança.")) return;
    await request("/api/painel/billing/subscription", "DELETE");
  }

  if (loadError && !billing) {
    return (
      <div className="max-w-3xl space-y-4">
        <h1 className="text-2xl font-bold text-ink">Plano e cobrança</h1>
        <div className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{loadError}</div>
        <Button variant="secondary" onClick={load}>Tentar de novo</Button>
      </div>
    );
  }
  if (!billing) {
    return (
      <div className="grid min-h-[40vh] place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-t-2 border-brand" />
      </div>
    );
  }

  const badge = statusBadge(billing);
  const needsSubscription = !billing.hasSubscription || billing.status === "canceled";
  const blockedByPayment = billing.status === "past_due" || billing.status === "suspended";
  const usagePct = Math.min(100, (billing.whatsapp.used / Math.max(1, billing.whatsapp.limit)) * 100);
  const currentPlan = billing.plans.find((p) => p.relation === "current");

  return (
    <div className={`max-w-5xl space-y-6 ${blockedByPayment || billing.status === "canceled" ? "min-h-[calc(100svh-9rem)]" : ""}`}>
      <div>
        <h1 className="text-2xl font-bold text-ink">Plano e cobrança</h1>
        <p className="text-sm text-muted">Veja seu plano, o consumo de WhatsApp e troque de plano quando precisar.</p>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-2xl border p-4 text-sm ${
            notice.type === "ok" ? "border-brand/20 bg-brand-soft text-brand-ink" : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          <p>{notice.text}</p>
          {notice.firstDueDate && (
            <p className="mt-1 font-semibold">Primeiro vencimento informado: {notice.firstDueDate.split("-").reverse().join("/")}.</p>
          )}
          {notice.invoiceUrl && (
            <a href={notice.invoiceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 font-bold underline">
              Abrir pagamento <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {notice.actionUrl && (
            <a href={notice.actionUrl} className="mt-2 inline-flex items-center gap-1 font-bold underline">
              Completar dados de cobrança
            </a>
          )}
        </div>
      )}

      {/* Situação atual */}
      <section className={`rounded-3xl border bg-white p-6 sm:p-8 space-y-5 ${blockedByPayment || billing.status === "canceled" ? "min-h-[48svh]" : "border-line"}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 text-brand-ink" />
            <div>
              <h2 className="text-base font-bold text-ink">
                Plano {billing.plan} · {brl(billing.monthlyPrice)}/mês
              </h2>
              <p className="text-xs text-muted">
                {billing.status === "trialing" && !billing.hasSubscription && "Você só começa a pagar quando assinar."}
                {billing.status === "trialing" && billing.hasSubscription && "Assinatura criada. Confira a data do primeiro vencimento na fatura do Asaas."}
                {billing.status === "active" && `Paga até ${day(billing.currentPeriodEnd)}${billing.billingType ? ` · ${billingLabels[billing.billingType]}` : ""}`}
                {billing.status === "past_due" && `Regularize até ${day(billing.graceEndsAt)} para não perder o acesso à agenda pública.`}
                {billing.status === "suspended" && "A agenda pública está indisponível até o pagamento ser confirmado."}
                {billing.status === "canceled" && "Assine novamente para voltar a receber agendamentos."}
              </p>
            </div>
          </div>
          <span className={`rounded-full border px-3 py-1 text-xs font-bold ${badge.tone}`}>{badge.text}</span>
        </div>

        {billing.subscriptionCancelAtPeriodEnd && billing.currentPeriodEnd && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <strong>Cancelamento agendado.</strong> Você continuará usando o FolhaAgenda até {day(billing.currentPeriodEnd)} e não haverá nova cobrança.
          </div>
        )}

        {billing.hasSubscription && ["active", "trialing"].includes(billing.status) && !billing.subscriptionCancelAtPeriodEnd && (
          <div className="flex justify-end">
            <Button variant="ghost" loading={busy} onClick={cancelSubscription}>
              Cancelar assinatura
            </Button>
          </div>
        )}

        {blockedByPayment && (
          <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <p>
              Há uma mensalidade em aberto. Pague a fatura enviada pelo Asaas (e-mail e WhatsApp cadastrados) e a conta volta ao normal
              assim que o pagamento for confirmado. Enquanto isso, não é possível trocar de plano.
            </p>
          </div>
        )}

        {needsSubscription && (
          <div className="rounded-2xl bg-canvas p-4 space-y-3">
            <p className="text-sm font-semibold text-ink">
              {billing.status === "canceled" ? "Reativar assinatura" : "Ativar assinatura"}
            </p>
            {!billing.billingProfileConfigured && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <p className="font-semibold">Falta um dado para liberar a cobrança</p>
                <p className="mt-1">Informe o CPF ou CNPJ do responsável pela cobrança antes de continuar.</p>
                <a
                  href={panelPath("/painel/plano/dados-cobranca")} 
                  className="mt-3 inline-flex rounded-xl bg-brand px-4 py-2 font-semibold text-ink"
                >
                  Informar CPF/CNPJ
                </a>
              </div>
            )}
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Forma de pagamento">
              {(Object.keys(billingLabels) as BillingType[]).map((type) => (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={billingType === type}
                  onClick={() => setBillingType(type)}
                  className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                    billingType === type ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-white text-muted hover:text-ink"
                  }`}
                >
                  {billingLabels[type]}
                </button>
              ))}
            </div>
            <div role="group" aria-label="Período da assinatura" className="flex gap-2">
              <button type="button" aria-pressed={billingCycle === "monthly"} onClick={() => setBillingCycle("monthly")} className="rounded-xl border px-4 py-2 text-sm">Mensal</button>
              <button type="button" aria-pressed={billingCycle === "annual"} onClick={() => setBillingCycle("annual")} className="rounded-xl border px-4 py-2 text-sm">Anual · economize pelo menos 15%</button>
            </div>
            <Button loading={busy} disabled={!billing.billingProfileConfigured} onClick={() => subscribe()}>
              Assinar {billingCycle === "annual" ? "anual" : "mensal"} por {billingCycle === "annual" ? brl((billing.plans.find((p) => p.id === billing.planId)?.annualPriceCents || billing.contractedAmountCents) / 100) + "/ano" : brl(billing.monthlyPrice) + "/mês"}
            </Button>
            <p className="text-xs text-muted">
              No plano recorrente, a opção Pix usa a cobrança em boleto do Asaas, que pode ser paga via Pix. Cartão de crédito abre a página segura do Asaas.
            </p>
            <p className="text-xs text-muted">
              {billing.status === "trialing"
                ? `Sem cobrança agora. A data do primeiro vencimento será informada quando a assinatura for criada (${billing.trialDaysLeft ?? 0} dia(s) restantes no teste).`
                : "A primeira fatura vence amanhã."}{" "}
              Cancele quando quiser, sem fidelidade.
            </p>
          </div>
        )}
      </section>

      {/* Mudança pendente */}
      {billing.pending && (
        <section className="rounded-3xl border border-brand/30 bg-brand-soft/40 p-6 space-y-3">
          {billing.pending.kind === "upgrade" ? (
            <>
              <h2 className="font-bold text-ink">Upgrade para {billing.pending.planName} aguardando pagamento</h2>
              <p className="text-sm text-muted">
                Pague {billing.pending.amountCents ? brlCents(billing.pending.amountCents) : "a diferença"} (valor proporcional até{" "}
                {day(billing.currentPeriodEnd)}). O novo plano e o novo limite de WhatsApp são liberados assim que o pagamento for confirmado.
              </p>
              <div className="flex flex-wrap gap-2">
                {billing.pending.invoiceUrl && (
                  <a
                    href={billing.pending.invoiceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-ink shadow-brand hover:bg-brand-dark"
                  >
                    Pagar agora <ExternalLink className="h-4 w-4" />
                  </a>
                )}
                <Button variant="secondary" loading={busy} onClick={() => request("/api/painel/billing/plan", "DELETE")}>
                  Desistir do upgrade
                </Button>
                <Button variant="ghost" onClick={load}>
                  <RefreshCw className="mr-1.5 h-4 w-4" /> Já paguei, atualizar
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="font-bold text-ink">Downgrade para {billing.pending.planName} agendado</h2>
              <p className="text-sm text-muted">
                Você continua no plano {billing.plan}, com tudo o que ele inclui, até {day(billing.pending.effectiveAt)}. A mensalidade seguinte já vem com o
                valor do {billing.pending.planName}.
              </p>
              <Button variant="secondary" loading={busy} onClick={() => request("/api/painel/billing/plan", "DELETE")}>
                Manter o plano {billing.plan}
              </Button>
            </>
          )}
        </section>
      )}

      {/* Consumo de WhatsApp */}
      <section className="rounded-3xl border border-line bg-white p-6 sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <MessageCircle className="h-5 w-5 text-brand-ink" />
            <div>
              <h2 className="text-base font-bold text-ink">Mensagens de WhatsApp</h2>
              <p className="text-xs text-muted">Renova em {day(billing.whatsapp.cycleEndsAt)}</p>
            </div>
          </div>
          <strong className="text-ink">
            {billing.whatsapp.used}/{billing.whatsapp.limit}
          </strong>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full ${usagePct >= 100 ? "bg-red-500" : usagePct >= 80 ? "bg-amber-400" : "bg-emerald-500"}`}
            style={{ width: `${usagePct}%` }}
          />
        </div>
        <p className="mt-3 text-xs text-muted">
          Cada confirmação, lembrete, remarcação ou cancelamento enviado conta 1 mensagem. Ao atingir o limite, os envios param até a renovação ou um upgrade.
        </p>
      </section>

      {/* Planos */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-ink">Planos</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {billing.plans.map((plan) => {
            const isCurrent = plan.relation === "current";
            const isPending = billing.pending?.plan === plan.id;
            const disabled = busy || isCurrent || isPending || blockedByPayment || Boolean(plan.blocker);
            return (
              <article
                key={plan.id}
                className={`flex flex-col rounded-3xl border p-6 ${isCurrent ? "border-2 border-brand bg-brand-soft/30" : "border-line bg-white"}`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold text-ink">{plan.name}</h3>
                  {isCurrent && <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold text-ink">Plano atual</span>}
                </div>
                <p className="mt-3">
                  <span className="text-3xl font-extrabold text-ink">{brl(plan.priceMonthly)}</span>
                  <span className="text-sm text-muted">/mês</span>
                </p>
                <ul className="mt-4 flex-1 space-y-2 text-sm">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2 font-medium text-ink">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" />
                      {feature}
                    </li>
                  ))}
                </ul>
                {plan.blocker && !isCurrent && <p className="mt-3 text-xs text-amber-700">{plan.blocker}</p>}
                {plan.relation === "upgrade" && plan.prorationAmountCents != null && (
                  <p className="mt-3 text-xs text-muted">
                    {plan.prorationAmountCents >= 500
                      ? `Você paga ${brlCents(plan.prorationAmountCents)} agora (proporcional até ${day(billing.currentPeriodEnd)}).`
                      : "Sem diferença a pagar agora: o período está acabando."}
                  </p>
                )}
                {plan.relation === "downgrade" && billing.status === "active" && !plan.blocker && (
                  <p className="mt-3 text-xs text-muted">Vale a partir de {day(billing.currentPeriodEnd)}, sem reembolso do período já pago.</p>
                )}
                <Button
                  className="mt-4"
                  variant={plan.relation === "upgrade" ? "primary" : "secondary"}
                  disabled={disabled}
                  onClick={() => setConfirm(plan)}
                >
                  {isCurrent ? (
                    "Plano atual"
                  ) : isPending ? (
                    "Mudança em andamento"
                  ) : plan.relation === "upgrade" ? (
                    <>
                      Fazer upgrade <ArrowUpRight className="ml-1.5 h-4 w-4" />
                    </>
                  ) : (
                    <>
                      Fazer downgrade <ArrowDownRight className="ml-1.5 h-4 w-4" />
                    </>
                  )}
                </Button>
              </article>
            );
          })}
        </div>
        <p className="text-xs text-muted">
          Você tem {billing.activeProfessionals} profissional(is) ativo(s). Planos menores só ficam disponíveis se couberem nesse número.
        </p>
      </section>

      <Modal isOpen={Boolean(confirm)} onClose={() => setConfirm(null)} title={confirm ? `Mudar para o plano ${confirm.name}` : undefined}>
        {confirm && currentPlan && (
          <div className="space-y-4 text-sm text-muted">
            {!billing.hasSubscription || billing.status === "trialing" ? (
              <p>
                A troca vale agora, sem cobrança. Durante o teste você usa os limites do plano {confirm.name}: {confirm.maxProfessionals} profissional(is)
                e {confirm.whatsappQuota.toLocaleString("pt-BR")} mensagens de WhatsApp por mês. A mensalidade passa a ser {brl(confirm.priceMonthly)}.
              </p>
            ) : confirm.relation === "upgrade" ? (
              <>
                <p>
                  {confirm.prorationAmountCents != null && confirm.prorationAmountCents >= 500
                    ? `Será gerada uma cobrança de ${brlCents(confirm.prorationAmountCents)}, a diferença proporcional até ${day(billing.currentPeriodEnd)}.`
                    : "Como o período está acabando, o upgrade vale na hora, sem cobrança extra."}{" "}
                  O plano {confirm.name} e o limite de {confirm.whatsappQuota.toLocaleString("pt-BR")} mensagens são liberados assim que o pagamento for confirmado, e seu consumo
                  deste mês é mantido. A próxima mensalidade será de {brl(confirm.priceMonthly)}.
                </p>
                {confirm.prorationAmountCents != null && confirm.prorationAmountCents >= 500 && (
                  <div>
                    <p className="mb-2 font-semibold text-ink">Forma de pagamento da diferença</p>
                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(billingLabels) as BillingType[]).map((type) => (
                        <button
                          key={type}
                          type="button"
                          onClick={() => setBillingType(type)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                            billingType === type ? "border-brand bg-brand-soft text-brand-ink" : "border-line text-muted"
                          }`}
                        >
                          {billingLabels[type]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p>
                Você continua no plano {currentPlan.name} até {day(billing.currentPeriodEnd)}. Depois dessa data o plano passa a ser o {confirm.name}
                ({confirm.maxProfessionals} profissional(is) e {confirm.whatsappQuota.toLocaleString("pt-BR")} mensagens/mês), e a mensalidade cai para{" "}
                {brl(confirm.priceMonthly)}. Não há reembolso do período já pago, e você pode desistir antes dessa data.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirm(null)}>Voltar</Button>
              <Button loading={busy} onClick={() => changePlan(confirm)}>Confirmar</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
