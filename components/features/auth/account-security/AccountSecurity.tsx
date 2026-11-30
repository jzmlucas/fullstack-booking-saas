"use client";

import { FormEvent, useState } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";

export function AccountSecurity() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch("/api/painel/security/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível alterar a senha.");
      setCurrentPassword("");
      setNewPassword("");
      setMessage("Senha alterada. As outras sessões foram encerradas.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível alterar a senha.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="max-w-2xl rounded-2xl border border-line bg-white p-6 shadow-sm">
      <div className="flex items-start gap-3 border-b border-line pb-5">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand-soft text-brand-ink"><ShieldCheck className="h-5 w-5" /></div>
        <div><h2 className="text-lg font-bold text-ink">Segurança</h2><p className="text-sm text-muted">Altere a senha usada para acessar sua conta.</p></div>
      </div>
      <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="mb-2 block text-sm font-semibold">Senha atual</span><span className="flex items-center gap-2 rounded-xl border border-line px-3"><LockKeyhole aria-hidden="true" className="h-4 w-4 text-muted" /><input required type="password" maxLength={128} value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} autoComplete="current-password" className="w-full bg-transparent py-3 text-sm outline-none" /></span></label>
        <label className="block"><span className="mb-2 block text-sm font-semibold">Nova senha</span><span className="flex items-center gap-2 rounded-xl border border-line px-3"><LockKeyhole aria-hidden="true" className="h-4 w-4 text-muted" /><input required type="password" minLength={12} maxLength={128} value={newPassword} onChange={e => setNewPassword(e.target.value)} autoComplete="new-password" className="w-full bg-transparent py-3 text-sm outline-none" /></span></label>
        <p className="text-xs text-muted sm:col-span-2">Use pelo menos 12 caracteres, incluindo maiúscula, minúscula, número e símbolo.</p>
        {message && <p role="status" className="sm:col-span-2 rounded-xl border border-brand/20 bg-brand-soft p-3 text-sm text-brand-ink">{message}</p>}
        {error && <p role="alert" className="sm:col-span-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-danger">{error}</p>}
        <button disabled={busy} className="rounded-xl bg-ink px-4 py-3 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{busy ? "Alterando…" : "Alterar senha"}</button>
      </form>
    </section>
  );
}
