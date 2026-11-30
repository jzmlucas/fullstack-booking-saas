"use client";

import { CalendarDays, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="FolhaAgenda — início"
      className="group inline-flex items-center gap-2.5"
    >
      <img
        src="/brand/leaf-logo.svg"
        alt=""
        aria-hidden="true"
        className={`${footer ? "h-8 w-8" : "h-9 w-9"} object-contain transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 motion-reduce:transform-none`}
      />
      <span className={`${footer ? "text-lg" : "text-[19px] sm:text-[21px]"} font-extrabold tracking-[-0.045em] text-ink`}>
        Folha<span className="text-brand">Agenda</span>
      </span>
    </Link>
  );
}

export function AccountShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  async function logout() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/painel/auth", { method: "DELETE" });
      if (!response.ok) throw new Error();
      window.location.assign("/painel/login");
    } catch {
      setError("Não foi possível encerrar a sessão.");
      setBusy(false);
    }
  }

  const linkClass = (active: boolean) =>
    `rounded-full px-4 py-2.5 text-sm font-bold transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
      active
        ? "bg-brand-soft text-brand-ink"
        : "text-muted hover:bg-brand-soft/60 hover:text-ink"
    }`;

  return (
    <div className="account-shell flex min-h-screen flex-col bg-[var(--surface-ground)] text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
      <header className="sticky top-0 z-50 border-b border-line bg-white/95 shadow-sm backdrop-blur-xl">
        <nav className="mx-auto flex min-h-[72px] max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8 lg:px-10" aria-label="Navegação da conta">
          <Brand />

          <div className="hidden items-center gap-1 md:flex">
            <Link href="/painel/estabelecimentos" aria-current={pathname === "/painel/estabelecimentos" ? "page" : undefined} className={linkClass(pathname === "/painel/estabelecimentos")}>Estabelecimentos</Link>
            <Link href="/painel/conta" aria-current={pathname === "/painel/conta" ? "page" : undefined} className={linkClass(pathname === "/painel/conta")}>Minha conta</Link>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <button
              onClick={logout}
              disabled={busy}
              className="rounded-full px-4 py-2.5 text-sm font-bold text-ink transition-colors hover:bg-brand-soft disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {busy ? "Saindo…" : "Sair"}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={menuOpen}
            aria-controls="account-mobile-menu"
            className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-white text-ink shadow-sm transition hover:bg-brand-soft md:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </nav>

        {menuOpen && (
          <div id="account-mobile-menu" className="border-t border-line bg-white px-5 py-4 shadow-xl md:hidden">
            <div className="mx-auto grid max-w-[1280px] gap-2 sm:px-3">
              <Link href="/painel/estabelecimentos" onClick={() => setMenuOpen(false)} aria-current={pathname === "/painel/estabelecimentos" ? "page" : undefined} className={linkClass(pathname === "/painel/estabelecimentos")}>Estabelecimentos</Link>
              <Link href="/painel/conta" onClick={() => setMenuOpen(false)} aria-current={pathname === "/painel/conta" ? "page" : undefined} className={linkClass(pathname === "/painel/conta")}>Minha conta</Link>
              <button onClick={logout} disabled={busy} className="mt-2 flex h-11 items-center justify-center rounded-xl border border-black/10 text-sm font-bold text-ink transition hover:bg-brand-soft disabled:opacity-60">{busy ? "Saindo…" : "Sair da conta"}</button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 py-8 sm:px-8 md:py-10 lg:px-10">
        {error && <p role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-danger">{error}</p>}
        {children}
      </main>

      <footer className="border-t border-black/[0.06] bg-white">
        <div className="mx-auto max-w-[1280px] px-5 py-10 sm:px-8 lg:px-10">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_.8fr_.8fr]">
            <div>
              <Brand footer />
              <p className="mt-4 max-w-sm text-sm leading-6 text-muted">Plataforma de agendamento online inteligente para profissionais de beleza, estética, barbearias e autônomos.</p>
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-ink">Acesse seus estabelecimentos e dados da conta</h2>
              <div className="mt-4 space-y-3 text-sm text-muted">
                <Link className="block transition-colors hover:text-brand-ink" href="/painel/estabelecimentos">Estabelecimentos</Link>
                <Link className="block transition-colors hover:text-brand-ink" href="/painel/conta">Dados e segurança</Link>
                <Link className="block transition-colors hover:text-brand-ink" href="/">Página inicial</Link>
              </div>
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-ink">Leia políticas ou fale com o suporte</h2>
              <div className="mt-4 space-y-3 text-sm text-muted">
                <Link className="block transition-colors hover:text-brand-ink" href="/legal?origem=negocios">Termos e privacidade</Link>
                <Link className="block transition-colors hover:text-brand-ink" href="/cookies?origem=negocios">Cookies</Link>
                <a className="block transition-colors hover:text-brand-ink" href="mailto:contato@folhaagenda.com.br">Fale com a gente</a>
              </div>
            </div>
          </div>
          <div className="mt-9 flex flex-col gap-3 border-t border-black/[0.06] pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} FolhaAgenda. Todos os direitos reservados.</span>
            <span className="inline-flex items-center gap-1.5 font-medium"><CalendarDays className="h-3.5 w-3.5 text-brand" /> Agendamento inteligente e automatizado.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
