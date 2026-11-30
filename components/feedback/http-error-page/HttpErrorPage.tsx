"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";

export function HttpErrorPage({
  code,
  title,
  description,
  image,
  retry = false,
}: {
  code: string;
  title: string;
  description: string;
  image: string;
  retry?: boolean;
}) {
  return (
    <main className="min-h-[100svh] bg-white text-ink">
      <div className="mx-auto flex min-h-[100svh] w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-10">
        <header>
          <Link href="/" className="inline-flex items-center gap-2.5" aria-label="FolhaAgenda — página inicial">
            <img src="/brand/leaf-logo.svg" alt="" aria-hidden="true" className="h-9 w-9 object-contain" />
            <span className="text-[19px] font-extrabold tracking-[-0.045em] sm:text-[21px]">Folha<span className="text-brand">Agenda</span></span>
          </Link>
        </header>
        <section className="flex flex-1 flex-col items-center justify-center py-8 text-center">
          <div className="w-full max-w-3xl">
            <Image src={image} alt={`Ilustração da página de erro ${code}`} width={1536} height={1024} priority sizes="(max-width: 768px) 94vw, 820px" className="mx-auto h-auto w-full object-contain" />
          </div>
          <div className="-mt-4 max-w-xl sm:-mt-10">
            <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand">Erro {code}</p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-[-0.04em] text-ink sm:text-4xl">{title}</h1>
            <p className="mx-auto mt-4 max-w-lg text-sm leading-6 text-muted sm:text-base">{description}</p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/" className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-6 text-sm font-extrabold text-white shadow-brand transition hover:bg-brand-dark">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Site do FolhaAgenda
              </Link>
              <Link href="/clubes/portal" className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line bg-white px-6 text-sm font-extrabold text-ink transition hover:bg-brand-soft">
                Portal de clubes
              </Link>
              {retry && (
                <button type="button" onClick={() => window.location.reload()} className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line bg-white px-6 text-sm font-extrabold text-ink transition hover:bg-slate-50">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" /> Tentar novamente
                </button>
              )}
            </div>
          </div>
        </section>
        <footer className="border-t border-black/[0.06] py-6 text-center text-xs text-muted">
          <p>© {new Date().getFullYear()} FolhaAgenda. Todos os direitos reservados.</p>
          <nav aria-label="Atalhos" className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2">
            <Link href="/precos" className="hover:text-brand-ink">Planos e preços para negócios</Link>
            <Link href="/painel/login" className="hover:text-brand-ink">Entrar no painel</Link>
            <Link href="/clubes/minha-conta" className="hover:text-brand-ink">Minhas assinaturas</Link>
          </nav>
        </footer>
      </div>
    </main>
  );
}
