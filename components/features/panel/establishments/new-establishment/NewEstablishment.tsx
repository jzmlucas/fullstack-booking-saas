"use client";
import { useState } from "react";
import Link from "next/link";
export function NewEstablishment({ canCreate }: { canCreate: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slug, setSlug] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/conta/estabelecimentos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(f)),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      window.location.assign(d.redirectUrl);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Não foi possível criar a unidade.",
      );
      setBusy(false);
    }
  }
  if (!canCreate)
    return (
      <section className="max-w-xl rounded-2xl border border-line bg-white p-6">
        <h1 className="text-2xl font-bold text-ink">Não é possível adicionar outro estabelecimento</h1>
        <p className="mt-3 text-muted">A conta pode ter atingido o limite de unidades ou este acesso não permite criar estabelecimentos.</p>
        <Link href="/painel/estabelecimentos" className="mt-5 inline-block underline">Voltar aos estabelecimentos</Link>
      </section>
    );
  return (
    <>
      <h1 className="text-3xl font-bold">Adicionar estabelecimento</h1>
      <p className="my-4 text-muted">
        Cada estabelecimento tem sua própria assinatura. Esta unidade não recebe
        um novo teste gratuito.
      </p>
      <form
        onSubmit={submit}
        className="max-w-xl space-y-5 rounded-2xl border border-line bg-white p-6"
      >
        <label className="block">
          Nome do estabelecimento
          <input
            required
            name="name"
            minLength={2}
            maxLength={120}
            className="mt-2 w-full rounded-lg border p-3"
          />
        </label>
        <label className="block">
          Link da agenda pública
          <span className="block text-sm text-muted">folhaagenda.com.br/</span>
          <input
            required
            name="slug"
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            minLength={3}
            maxLength={30}
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
            className="mt-2 w-full rounded-lg border p-3"
          />
          <span className="mt-2 block text-sm text-muted" aria-live="polite">Prévia: folhaagenda.com.br/{slug || "seu-estabelecimento"}</span>
        </label>
        <label className="block">
          Telefone
          <input
            name="phone"
            maxLength={30}
            className="mt-2 w-full rounded-lg border p-3"
          />
        </label>
        <label className="block">
          Plano
          <select name="plan" className="mt-2 w-full rounded-lg border p-3">
            <option value="essencial">Essencial — R$ 29/mês</option>
            <option value="profissional">Profissional — R$ 69/mês</option>
            <option value="equipe">Equipe — R$ 139/mês</option>
          </select>
        </label>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="rounded-xl bg-brand px-5 py-3 font-bold text-white disabled:opacity-50"
        >
          {busy ? "Criando…" : "Criar e configurar pagamento"}
        </button>
        <Link
          href="/painel/estabelecimentos"
          className="block text-sm underline"
        >
          Voltar aos estabelecimentos
        </Link>
      </form>
    </>
  );
}
