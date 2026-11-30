"use client";

import { ArrowRight, CheckCircle2, Eye, EyeOff, LockKeyhole } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") || "");
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError("");
    if (!token) { setError("O link de recuperação é inválido ou está incompleto."); return; }
    if (password !== confirm) { setError("As senhas não coincidem."); return; }
    setLoading(true);
    try { const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) }); const data = await res.json().catch(() => ({})); if (!res.ok) throw new Error(data.error || "Não foi possível redefinir a senha."); setDone(true); }
    catch (err: any) { setError(err.message || "Não foi possível redefinir a senha."); }
    finally { setLoading(false); }
  };

  return <main className="min-h-[100svh] bg-slate-50 px-4 py-8 sm:px-6"><div className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-md items-center"><section className="w-full rounded-3xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/40 sm:p-10">{done ? <div className="text-center"><div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><CheckCircle2 className="h-8 w-8" /></div><h1 className="mt-6 text-3xl font-extrabold text-ink">Senha redefinida</h1><p className="mt-3 text-sm leading-6 text-muted">Sua senha foi alterada e as outras sessões foram encerradas.</p><Link href="/painel/login" className="mt-7 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-sm font-extrabold text-white hover:bg-brand-dark">Ir para o login</Link></div> : <><div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand text-white"><LockKeyhole className="h-6 w-6" /></div><h1 className="mt-6 text-3xl font-extrabold tracking-tight text-ink">Criar nova senha</h1><p className="mt-2 text-sm leading-6 text-muted">Use pelo menos 12 caracteres, com maiúscula, minúscula, número e símbolo.</p>{error && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" role="alert">{error}</div>}<form onSubmit={submit} className="mt-7 space-y-5"><label className="block"><span className="mb-2 block text-sm font-bold text-ink">Nova senha</span><div className="relative"><input type={show ? "text" : "password"} minLength={12} required autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} className="h-14 w-full rounded-xl border border-slate-200 px-4 pr-12 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" placeholder="Mínimo de 12 caracteres" /><button type="button" onClick={()=>setShow(v=>!v)} className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-100" aria-label={show ? "Ocultar senha" : "Mostrar senha"}>{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div></label><label className="block"><span className="mb-2 block text-sm font-bold text-ink">Confirmar nova senha</span><input type={show ? "text" : "password"} minLength={12} required autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} className="h-14 w-full rounded-xl border border-slate-200 px-4 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" placeholder="Digite novamente" /></label><button disabled={loading} className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand text-sm font-extrabold text-white hover:bg-brand-dark disabled:opacity-60">{loading ? "Salvando..." : "Redefinir senha"}{!loading && <ArrowRight className="h-4 w-4" />}</button></form></>}</section></div></main>;
}
