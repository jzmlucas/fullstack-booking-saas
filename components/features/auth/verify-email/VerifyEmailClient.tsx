"use client";

import { Mail, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type Props = {
  email?: string;
  error?: string;
};

export default function VerifyEmailClient({ email = "", error = "" }: Props) {
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState(error);
  const [hasError, setHasError] = useState(Boolean(error));

  const resend = async () => {
    if (!email || sending) return;

    setSending(true);
    setHasError(false);
    setMessage("");

    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        cache: "no-store",
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.error || "Não foi possível reenviar o e-mail.");
      }

      setMessage(data.message || "Se houver uma conta pendente de confirmação, um novo link foi enviado.");
    } catch (err: unknown) {
      setHasError(true);
      setMessage(err instanceof Error ? err.message : "Não foi possível reenviar o e-mail.");
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="min-h-[100svh] bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-md items-center">
        <section className="w-full rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-xl shadow-slate-200/40 sm:p-10">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Mail className="h-8 w-8" />
          </div>

          <h1 className="mt-6 text-3xl font-extrabold tracking-tight text-ink">
            {hasError ? "Não foi possível confirmar" : "Confirme seu e-mail"}
          </h1>

          <p className="mt-3 text-sm leading-6 text-muted">
            {message || "Enviamos um link de confirmação para o seu e-mail. Ele é válido por 24 horas."}
          </p>
          {email && !hasError && <p className="mt-2 break-all text-sm font-bold text-ink">{email}</p>}

          {email ? (
            <button
              type="button"
              onClick={resend}
              disabled={sending}
              className="mt-7 inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-200 px-5 text-sm font-bold text-ink hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${sending ? "animate-spin" : ""}`} />
              {sending ? "Enviando..." : "Reenviar confirmação"}
            </button>
          ) : null}

          <Link
            href="/painel/login"
            className="mt-4 inline-flex h-10 items-center justify-center rounded-xl px-4 text-xs font-bold text-muted hover:bg-slate-50 hover:text-ink"
          >
            Ir para o login
          </Link>
        </section>
      </div>
    </main>
  );
}
