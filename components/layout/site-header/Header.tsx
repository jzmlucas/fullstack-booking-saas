"use client";

import { ArrowRight, CalendarDays, ChevronDown, CreditCard, Menu, MessageCircle, Repeat2, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const resourceLinks = [
  { href: "#recursos", label: "Agendamento online", description: "Apresente serviços, preços e horários.", icon: CalendarDays },
  { href: "#equipe", label: "Agenda da equipe", description: "Organize os horários da operação.", icon: UsersRound },
  { href: "#automacoes", label: "WhatsApp e relacionamento", description: "Configure lembretes e mensagens de retorno.", icon: MessageCircle },
  { href: "#clubes", label: "Clubes de assinatura", description: "Organize benefícios e assinantes.", icon: Repeat2 },
];

const customerLinks = [
  { href: "/clubes/portal", label: "Encontrar clubes", icon: CreditCard },
  { href: "/clubes/minha-conta", label: "Minhas assinaturas", icon: UsersRound },
];

export function Header() {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [customersOpen, setCustomersOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const closeOnOutside = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        setResourcesOpen(false);
        setCustomersOpen(false);
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setResourcesOpen(false);
        setCustomersOpen(false);
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setResourcesOpen(false);
    setCustomersOpen(false);
  }, [pathname]);

  const closeMenus = () => {
    setMenuOpen(false);
    setResourcesOpen(false);
    setCustomersOpen(false);
  };

  return (
    <header ref={headerRef} className="public-site-nav fixed inset-x-0 top-2 z-[100] px-2 sm:top-4 sm:px-5">
      <div className="mx-auto flex min-h-[54px] max-w-[1320px] items-center justify-between gap-2 rounded-full border border-white/80 bg-white/90 px-2 shadow-[0_12px_36px_-24px_rgba(24,26,32,.32)] backdrop-blur-xl sm:min-h-[62px] sm:px-5 lg:px-6">
        <Link href="/" onClick={closeMenus} className="group flex min-w-0 shrink items-center gap-2" aria-label="FolhaAgenda — início">
          <img src="/brand/leaf-logo.svg" alt="" aria-hidden="true" className="h-8 w-8 shrink-0 object-contain sm:h-9 sm:w-9" />
          <span className="whitespace-nowrap text-[15px] font-extrabold tracking-[-.05em] text-ink sm:text-[19px]">Folha<span className="text-brand-ink">Agenda</span></span>
        </Link>

        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Navegação principal">
          {isLanding ? <>
            <div className="relative">
              <button type="button" aria-expanded={resourcesOpen} aria-controls="landing-resource-menu" onClick={() => { setResourcesOpen(!resourcesOpen); setCustomersOpen(false); }} className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">
                Recursos <ChevronDown className={`h-3.5 w-3.5 transition-transform ${resourcesOpen ? "rotate-180" : ""}`} />
              </button>
              {resourcesOpen && <div id="landing-resource-menu" className="absolute left-0 top-[calc(100%+12px)] w-[360px] max-w-[calc(100vw-24px)] rounded-2xl border border-line bg-white p-2.5 shadow-[0_24px_70px_-35px_rgba(24,26,32,.35)]">
                {resourceLinks.map(({ href, label, description, icon: Icon }) => <a key={href} href={href} onClick={closeMenus} className="flex items-center gap-3 rounded-xl p-3 transition hover:bg-brand-soft/60"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-ink"><Icon className="h-4 w-4" aria-hidden="true" /></span><span className="min-w-0"><span className="block text-xs font-extrabold text-ink">{label}</span><span className="mt-0.5 block text-[10px] leading-4 text-muted">{description}</span></span></a>)}
              </div>}
            </div>
            <a href="#como-funciona" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Como funciona</a>
            <Link href="/precos#planos" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Planos</Link>
            <a href="#faq" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Dúvidas</a>
          </> : <>
            <Link href="/funcionalidades#funcionalidades" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Funcionalidades</Link>
            <Link href="/precos#planos" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Planos</Link>
            <div className="relative">
              <button type="button" aria-expanded={customersOpen} aria-controls="customer-menu" onClick={() => { setCustomersOpen(!customersOpen); setResourcesOpen(false); }} className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold text-ink/75 transition hover:bg-brand-soft hover:text-ink">Para clientes <ChevronDown className={`h-3.5 w-3.5 transition-transform ${customersOpen ? "rotate-180" : ""}`} /></button>
              {customersOpen && <div id="customer-menu" className="absolute right-0 top-[calc(100%+12px)] w-64 rounded-2xl border border-line bg-white p-2 shadow-xl">{customerLinks.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={closeMenus} className="flex items-center gap-3 rounded-xl p-3 text-xs font-bold text-ink hover:bg-brand-soft"><Icon className="h-4 w-4 text-brand-ink" />{label}</Link>)}</div>}
            </div>
          </>}
        </nav>

        <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
          <Link href="/painel/login" onClick={closeMenus} className="rounded-full px-3 py-2 text-xs font-bold text-ink/70 transition hover:bg-brand-soft hover:text-ink">Entrar</Link>
          <Link href="/cadastro" onClick={closeMenus} className="group inline-flex min-h-10 items-center gap-2 rounded-full bg-brand-dark px-4 text-xs font-extrabold text-white transition hover:-translate-y-0.5 hover:shadow-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark">
            Testar grátis por 14 dias <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
          <Link href="/cadastro" onClick={closeMenus} className="inline-flex min-h-10 items-center whitespace-nowrap rounded-full bg-brand-dark px-3 py-2 text-[10px] font-extrabold text-white sm:text-xs">Testar grátis</Link>
          <button type="button" aria-label={menuOpen ? "Fechar navegação" : "Abrir navegação"} aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen(!menuOpen)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-white text-ink transition hover:bg-brand-soft">
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {menuOpen && <div id="mobile-navigation" className="mx-auto mt-2 max-h-[calc(100svh-6rem)] max-w-[1320px] overflow-y-auto overscroll-contain rounded-3xl border border-line bg-white p-3 shadow-[0_24px_70px_-35px_rgba(24,26,32,.35)] sm:p-4 lg:hidden">
        <nav className="grid gap-1" aria-label="Navegação móvel">
          {isLanding ? <>
            <a href="#inicio" onClick={closeMenus} className="rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">Início</a>
            <details className="group rounded-xl"><summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">Recursos <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></summary><div className="ml-3 border-l border-brand/25 py-1 pl-2">{resourceLinks.map(({ href, label }) => <a key={href} href={href} onClick={closeMenus} className="block rounded-lg px-4 py-2.5 text-xs font-semibold text-muted hover:bg-brand-soft hover:text-ink">{label}</a>)}</div></details>
            {[{ href: "#como-funciona", label: "Como funciona" }, { href: "/precos#planos", label: "Planos" }, { href: "#faq", label: "Dúvidas frequentes" }, { href: "#contato", label: "Contato" }].map(({ href, label }) => <Link key={href} href={href} onClick={closeMenus} className="rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">{label}</Link>)}
          </> : <>
            <Link href="/funcionalidades" onClick={closeMenus} className="rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">Funcionalidades</Link>
            <Link href="/precos" onClick={closeMenus} className="rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">Planos</Link>
            {customerLinks.map(({ href, label }) => <Link key={href} href={href} onClick={closeMenus} className="rounded-xl px-4 py-3 text-sm font-bold text-ink hover:bg-brand-soft">{label}</Link>)}
          </>}
          <div className="mt-2 grid gap-2 border-t border-line pt-3">
            <Link href="/painel/login" onClick={closeMenus} className="flex min-h-11 items-center justify-center rounded-full border border-line text-sm font-bold text-ink">Entrar</Link>
            <Link href="/cadastro" onClick={closeMenus} className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-dark px-4 text-sm font-extrabold text-white">Testar grátis <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </nav>
      </div>}
    </header>
  );
}
