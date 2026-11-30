"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import { FloatingSaveButton } from "@/components/forms/floating-save-button";

import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DadosCobrancaPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [document, setDocument] = useState("");
  const [masked, setMasked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    panelFetch("/api/painel/billing/profile", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) setMasked(data.documentMasked || null);
      })
      .catch(() => {});
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await panelFetch("/api/painel/billing/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ document }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível salvar os dados.");
      setMasked(data.documentMasked);
      setDocument("");
      setMessage({ type: "ok", text: data.message || "Dados de cobrança salvos." });
    } catch (error: any) {
      setMessage({ type: "error", text: error.message || "Não foi possível salvar os dados." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <a href={panelPath("/painel/plano")}  className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Voltar para plano e cobrança
      </a>

      <div>
        <h1 className="text-2xl font-bold text-ink">Dados de cobrança</h1>
        <p className="mt-1 text-sm text-muted">
          Precisamos do CPF ou CNPJ do responsável para cadastrar o pagador no Asaas.
        </p>
      </div>

      <section className="rounded-3xl border border-line bg-white p-6 sm:p-8">
        <div className="flex gap-3 rounded-2xl bg-brand-soft p-4 text-sm text-brand-ink">
          <ShieldCheck className="h-5 w-5 shrink-0" />
          <p>Esse dado é usado somente para identificar o pagador na integração de cobrança.</p>
        </div>

        {masked && (
          <div className="mt-5 flex items-center gap-2 rounded-2xl border border-brand/20 bg-brand-soft/40 p-4 text-sm text-brand-ink">
            <CheckCircle2 className="h-5 w-5" />
            Documento cadastrado: <strong>{masked}</strong>
          </div>
        )}

        <form id="billing-profile-form" onSubmit={save} className="mt-6 space-y-4">
          <label className="block">
            <span className="text-sm font-semibold text-ink">CPF ou CNPJ</span>
            <input
              value={document}
              onChange={(e) => setDocument(e.target.value)}
              inputMode="numeric"
              autoComplete="off"
              placeholder="Digite apenas números ou use a formatação"
              className="mt-2 w-full rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none focus:border-brand"
              maxLength={18}
              required
            />
          </label>

          {message && (
            <div className={`rounded-2xl p-4 text-sm ${message.type === "ok" ? "bg-brand-soft text-brand-ink" : "bg-red-50 text-red-700"}`}>
              {message.text}
            </div>
          )}

          <Button type="submit" loading={busy}>Salvar dados de cobrança</Button>
        </form>
      </section>
      <FloatingSaveButton type="submit" form="billing-profile-form" label="Salvar dados" loading={busy} />
    </div>
  );
}
