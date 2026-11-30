"use client";

import { ArrowLeft, ArrowRight, Mail } from "lucide-react";
import Link from "next/link";
import { FormEvent, useState } from "react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true); setError("");
    try {
      const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível processar a solicitação.");
      setSent(true);
    } catch (err: any) { setError(err.message || "Não foi possível processar a solicitação."); }
    finally { setLoading(false); }
  };

  return <main className="min-h-[100svh] bg-slate-50 px-4 py-8 sm:px-6 sm:py-12"><div className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-md items-center"><section className="w-full rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/40 sm:p-9"><Link href="/painel/login" className="inline-flex items-center gap-2 text-xs font-bold text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> Voltar para o login</Link><div className="mt-8 grid h-12 w-12 place-items-center rounded-2xl bg-brand text-white"><Mail className="h-6 w-6" /></div><h1 className="mt-6 text-3xl font-extrabold tracking-tight text-ink">Esqueceu sua senha?</h1><p className="mt-2 text-sm leading-6 text-muted">Informe seu e-mail e, se houver uma conta associada, enviaremos um link para criar uma nova senha.</p>{error && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" role="alert">{error}</div>}{sent ? <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm leading-6 text-emerald-800">Verifique sua caixa de entrada. O link de recuperação é válido por 1 hora.</div> : <form onSubmit={submit} className="mt-7 space-y-5"><label className="block"><span className="mb-2 block text-sm font-bold text-ink">E-mail</span><input className="h-14 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" type="email" required autoComplete="email" inputMode="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="voce@seunegocio.com" /></label><button disabled={loading} className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand text-sm font-extrabold text-white transition hover:bg-brand-dark disabled:opacity-60">{loading ? "Enviando..." : "Enviar link de recuperação"}{!loading && <ArrowRight className="h-4 w-4" />}</button></form>}<p className="mt-7 text-center text-sm text-muted">Lembrou da senha? <Link href="/painel/login" className="font-extrabold text-brand-ink hover:underline">Entrar</Link></p></section></div></main>;
}
