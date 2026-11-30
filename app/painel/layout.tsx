"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { BillingBanner } from "@/components/feedback/billing-banner";
import { NotificationCenter } from "@/components/feedback/notification-center";
import { PanelTour } from "@/components/features/panel/tour";
import { COOKIE_CONSENT_EVENT, hasFunctionalStorageConsent } from "@/lib/cookie-consent";
import type { SessionUser } from "@/lib/auth";
import type { AccessState } from "@/lib/billing-access";
import {
  Calendar,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  CircleHelp,
  CreditCard,
  Crown,
  ExternalLink,
  LayoutGrid,
  LockKeyhole,
  QrCode,
  LogOut,
  Menu,
  MessageCircle,
  Scissors,
  Sparkles,
  Settings,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export default function PainelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [access, setAccess] = useState<AccessState | null>(null);
  const [authError, setAuthError] = useState("");
  const [establishments, setEstablishments] = useState<
    Array<{ slug: string; name: string }>
  >([]);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    const syncPreference = () => {
      if (!hasFunctionalStorageConsent()) {
        setSidebarCollapsed(false);
        return;
      }
      try { setSidebarCollapsed(window.localStorage.getItem("folhaagenda:sidebar-collapsed") === "true"); }
      catch { setSidebarCollapsed(false); }
    };
    syncPreference();
    window.addEventListener(COOKIE_CONSENT_EVENT, syncPreference);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, syncPreference);
  }, []);

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      if (!hasFunctionalStorageConsent()) return;
      window.localStorage.setItem("folhaagenda:sidebar-collapsed", String(next));
    } catch {
      // A navegação permanece funcional mesmo quando o navegador bloqueia armazenamento.
    }
  };

  const isLoginPage = pathname === "/painel/login";
  const isAccountPage =
    pathname === "/painel" ||
    /^\/painel\/(?:estabelecimentos|conta)(?:\/|$)/.test(pathname);
  const isPlanPage = pathname.split("/")[3] === "plano";

  useEffect(() => {
    if (isLoginPage || isAccountPage) {
      setUser(null);
      setTenant(null);
      setAccess(null);
      setAuthError("");
      return;
    }

    // A autenticação é verificada em segundo plano. O layout nunca bloqueia
    // a renderização das páginas do painel esperando esta requisição.
    // O proxy já impede acesso sem cookie; se a sessão estiver inválida,
    // esta verificação redireciona para o login sem deixar um spinner infinito.
    setUser(null);
    setTenant(null);
    setAccess(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);

    async function checkAuth() {
      try {
        setAuthError("");
        const res = await panelFetch("/api/painel/auth", {
          cache: "no-store",
          credentials: "include",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        const data = await res.json().catch(() => ({}));

        if (res.status === 401 || !data.authenticated) {
          window.location.replace("/painel/login");
          return;
        }

        if (!res.ok && res.status !== 402) {
          throw new Error(data.error || "Não foi possível verificar a sessão.");
        }

        setUser(data.user);
        setTenant(data.tenant);
        setAccess(data.access || data.user?.billingAccess || null);

        if (data.access && !data.access.allowed && !isPlanPage) {
          window.location.replace(panelPath("/painel/plano"));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setAuthError("A verificação de sessão demorou mais que o esperado.");
        } else {
          console.error("[painel auth]", err);
          setAuthError("Não foi possível verificar sua sessão.");
        }
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    void checkAuth();
    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isLoginPage, isAccountPage, isPlanPage, pathname, panelFetch, panelPath]);

  useEffect(() => {
    if (isLoginPage || isAccountPage) return;
    const controller = new AbortController();
    fetch("/api/conta/estabelecimentos", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setEstablishments(d.establishments);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isLoginPage, isAccountPage, pathname]);

  // Atualiza a foto do estabelecimento imediatamente após o upload/remoção.
  useEffect(() => {
    const onBrandingUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ hasLogo?: boolean; updatedAt?: number }>
      ).detail;
      const updatedAt = detail?.updatedAt || Date.now();
      setLogoFailed(false);
      setTenant((current: any) =>
        current
          ? {
              ...current,
              has_public_logo: Boolean(detail?.hasLogo),
              public_logo_updated_at: new Date(updatedAt).toISOString(),
            }
          : current,
      );
      // Releia o estado persistido para manter o menu alinhado com o servidor.
      void fetch("/api/painel/auth", { cache: "no-store", credentials: "include" })
        .then((response) => response.ok ? response.json() : null)
        .then((data) => {
          if (data?.tenant) {
            setTenant(data.tenant);
            setLogoFailed(false);
          }
        })
        .catch(() => {});
    };
    window.addEventListener("folhaagenda:branding-updated", onBrandingUpdated);
    return () =>
      window.removeEventListener(
        "folhaagenda:branding-updated",
        onBrandingUpdated,
      );
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    setLogoFailed(false);
  }, [
    tenant?.public_logo_updated_at,
    tenant?.logo_url,
    tenant?.has_public_logo,
  ]);

  const handleLogout = async () => {
    try {
      await panelFetch("/api/painel/auth", { method: "DELETE" });
      router.push("/painel/login");
    } catch (err) {
      console.error(err);
    }
  };

  if (isLoginPage || isAccountPage) {
    return <>{children}</>;
  }

  const unitSelector = (
    <label className="block text-xs text-muted">
      Estabelecimento atual
      <select
        aria-label="Selecionar estabelecimento"
        value={pathname.split("/")[2] || ""}
        onChange={(e) =>
          window.location.assign(
            `/painel/${encodeURIComponent(e.target.value)}`,
          )
        }
        className="my-2 w-full rounded-lg border border-line bg-white p-2 text-sm text-ink"
      >
        {establishments.map((t) => (
          <option key={t.slug} value={t.slug}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  const role = user?.role || "owner";
  const routeParts = pathname.split("/");
  const panelSection = routeParts[3] || "metricas";
  const clubHelpTopics: Record<string, string> = {
    clubes: "criar-clube", divulgar: "divulgar-clube", contratar: "contratacao-assistida",
    assinantes: "assinantes", creditos: "creditos", dependentes: "dependentes",
    leitor: "carteirinha", reconciliacao: "reconciliacao", relatorios: "relatorios-clube",
    integracoes: "pagamentos-clube", auditoria: "auditoria", politicas: "politicas",
  };
  const panelHelpTopics: Record<string, string> = {
    agenda: "agenda", metricas: "visao-geral", servicos: "servicos", profissionais: "profissionais",
    clientes: "clientes", divulgacao: "divulgacao", whatsapp: "whatsapp",
    plano: "plano", configuracoes: "configuracoes",
  };
  const helpTopic = panelSection === "ajuda" ? "" : panelSection === "clubes"
    ? clubHelpTopics[routeParts[4] || "clubes"] || "criar-clube"
    : panelHelpTopics[panelSection] || "";
  const helpHref = `${panelPath("/painel/ajuda")}${helpTopic ? `#${helpTopic}` : ""}`;

  const navItems = [
    {
      name: "Visão geral",
      category: "PAINEL",
      href: "/painel/metricas",
      icon: LayoutGrid,
      roles: ["owner"] as string[] | undefined,
      short: "Visão",
    },
    {
      name: "Análise com IA",
      category: "PAINEL",
      href: "/painel/analises",
      icon: Sparkles,
      roles: ["owner"],
      short: "Análise",
      upcoming: false,
    },
    {
      name: "Agenda",
      category: "PAINEL",
      href: "/painel/agenda",
      icon: Calendar,
      exact: true,
      short: "Agenda",
    },
    {
      name: "Serviços",
      category: "GESTÃO",
      href: "/painel/servicos",
      icon: Scissors,
      short: "Serviços",
    },
    {
      name: "Profissionais",
      category: "GESTÃO",
      href: "/painel/profissionais",
      icon: Users,
      roles: ["owner"],
      short: "Equipe",
    },
    {
      name: "Clientes",
      category: "RELACIONAMENTO",
      href: "/painel/clientes",
      icon: UserCheck,
      roles: ["owner", "reception"],
      short: "Clientes",
    },
    {
      name: "Clubes",
      category: "RELACIONAMENTO",
      href: "/painel/clubes",
      icon: Crown,
      roles: ["owner", "reception", "staff"],
      short: "Clubes",
    },
    {
      name: "Divulgar minha página",
      category: "CRESCIMENTO",
      href: "/painel/divulgacao",
      icon: QrCode,
      roles: ["owner"],
      short: "Divulgar",
    },
    {
      name: "WhatsApp",
      category: "CRESCIMENTO",
      href: "/painel/whatsapp",
      icon: MessageCircle,
      roles: ["owner"],
      short: "WhatsApp",
    },
    {
      name: "Atendente de IA",
      category: "CRESCIMENTO",
      href: "/painel/atendente-ia",
      icon: Sparkles,
      roles: ["owner"],
      short: "IA",
    },
    {
      name: "Plano e cobrança",
      category: "CONTA",
      href: "/painel/plano",
      icon: CreditCard,
      roles: ["owner"],
      short: "Plano",
    },
    {
      name: "Configurações",
      category: "CONTA",
      href: "/painel/configuracoes",
      icon: Settings,
      roles: ["owner"],
      short: "Config",
    },
  ];

  const allowedNavItems = navItems
    .filter(
      (item) =>
        (!item.roles || item.roles.includes(role)) &&
        (access?.allowed !== false || item.href === "/painel/plano"),
    )
    .map((item) => ({ ...item, href: panelPath(item.href) }));
  const navCategories = Array.from(new Set(allowedNavItems.map((item) => item.category)));

  // Bottom bar: max 4 main items + more goes in menu
  const bottomItems =
    access?.allowed === false
      ? allowedNavItems.filter((i) => i.name === "Plano e cobrança")
      : allowedNavItems
          .filter((i) =>
            ["Agenda", "Visão geral", "Clientes"].includes(i.name),
          )
          .slice(0, 3);

  const roleLabels: Record<string, string> = {
    owner: "Dono",
    reception: "Recepção",
    staff: "Profissional",
  };

  const tenantLogoUrl =
    tenant?.slug && tenant?.has_public_logo
      ? `/api/public/${encodeURIComponent(tenant.slug)}/branding/logo?v=${tenant.public_logo_updated_at ? new Date(tenant.public_logo_updated_at).getTime() : ""}`
      : tenant?.logo_url || null;

  return (
    <div className={`panel-shell min-h-screen flex flex-col lg:flex-row ${sidebarCollapsed ? "panel-shell--collapsed" : ""}`}>
      {authError && !user && (
        <div
          className="fixed right-4 top-4 z-[100] max-w-sm rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg"
          role="status"
        >
          {authError}
        </div>
      )}
      {/* Sidebar Desktop */}
      <aside className="panel-sidebar fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-white lg:flex">
        <div className="flex h-[88px] items-center justify-between gap-2 px-4">
          <Link href="/painel" className="flex items-center gap-2 min-w-0" aria-label="FolhaAgenda — painel">
            <img
              src="/brand/leaf-logo.svg"
              alt=""
              aria-hidden="true"
              className="h-9 w-9 shrink-0 object-contain"
            />
            <span className="panel-sidebar-label whitespace-nowrap text-[19px] font-extrabold tracking-[-0.045em] text-ink">
              Folha<span className="text-brand">Agenda</span>
            </span>
          </Link>
          <button type="button" onClick={toggleSidebar} aria-label={sidebarCollapsed ? "Expandir menu lateral" : "Recolher menu lateral"} aria-expanded={!sidebarCollapsed} title={sidebarCollapsed ? "Expandir menu" : "Recolher menu"} className="panel-sidebar-toggle grid h-11 w-11 shrink-0 place-items-center rounded-xl text-brand-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
            {sidebarCollapsed ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-5 w-5" />}
          </button>
        </div>

        <div className="panel-sidebar-details px-4 py-2">
          {unitSelector}
          <Link
            href="/painel/estabelecimentos"
            className="text-sm font-semibold text-brand-ink"
          >
            Todos os estabelecimentos
          </Link>
        </div>
        <nav aria-label="Menu do painel" className="flex-1 space-y-3 px-3 pt-3 overflow-y-auto">
          {navCategories.map((category) => <section key={category} aria-label={category}>
          <div className="panel-sidebar-label px-3 pb-1.5 pt-2 text-[10px] font-bold tracking-[0.14em] text-disabled">{category}</div>
          <div className="space-y-1">{allowedNavItems.filter((item) => item.category === category).map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
              <div key={item.href}>
              {item.upcoming ? <Link
                href={item.href}
                aria-label={`${item.name} — em breve`}
                aria-current={active ? "page" : undefined}
                title={sidebarCollapsed ? `${item.name} — em breve` : undefined}
                className={`panel-nav-link flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${active ? "bg-brand-soft text-brand-ink" : "text-muted hover:bg-slate-50 hover:text-ink"}`}
              >
                <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.8} />
                <span className="panel-sidebar-label flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="truncate">{item.name}</span>
                  <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand-ink">Em breve</span>
                </span>
              </Link> : <Link
                href={item.href}
                title={sidebarCollapsed ? item.name : undefined}
                aria-label={item.name}
                aria-current={active ? "page" : undefined}
                className={`panel-nav-link flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${
                  active
                    ? "bg-brand-soft text-brand-ink"
                    : "text-muted hover:bg-slate-50 hover:text-ink"
                }`}
              >
                <Icon
                  className="h-[19px] w-[19px] shrink-0"
                  strokeWidth={1.8}
                />
                <span className="panel-sidebar-label truncate">{item.name}</span>
              </Link>}
              </div>
            );
          })}</div>
          </section>)}
        </nav>

        <div className="m-3 space-y-2">
          {tenant?.slug && (
            <Link
              href={`/${tenant.slug}`}
              target="_blank"
              title="Ver página pública"
              aria-label="Ver página pública em nova aba"
              className="panel-nav-link flex min-h-11 items-center justify-between rounded-xl border border-line px-3 py-2.5 text-xs font-semibold text-ink transition hover:border-brand/30 hover:bg-brand-soft"
            >
              <span className="panel-sidebar-label">Ver página pública</span>
              <ExternalLink className="h-4 w-4 text-muted shrink-0" />
            </Link>
          )}
          <Link href="/painel/conta" title="Conta e segurança" className="panel-nav-link flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold text-ink transition hover:bg-brand-soft">
            <LockKeyhole className="h-5 w-5 shrink-0" /><span className="panel-sidebar-label">Conta e segurança</span>
          </Link>
        </div>
      </aside>

      {/* Mobile Header */}
      <header data-panel-header className="sticky top-0 z-20 flex h-14 sm:h-16 items-center justify-between border-b border-line/80 bg-white/95 px-3 sm:px-4 backdrop-blur-md lg:hidden safe-top">
        <div className="flex min-w-0 items-center gap-2">
          {tenantLogoUrl && !logoFailed ? <img src={tenantLogoUrl} alt={tenant?.name || "Logo do estabelecimento"} onError={() => setLogoFailed(true)} className="h-9 w-9 shrink-0 rounded-full border border-line object-contain" /> : <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink">{(tenant?.name || "E").slice(0, 1).toUpperCase()}</div>}
          <div className="min-w-0">
            <span className="block max-w-[130px] truncate text-sm font-bold text-ink sm:max-w-[220px]">{tenant?.name || "Estabelecimento"}</span>
            <span className="block max-w-[130px] truncate text-[10px] text-muted sm:max-w-[220px]">{user?.name} · {roleLabels[role] || role}</span>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <NotificationCenter tenantSlug={tenant?.slug} timeZone={tenant?.timezone} placement="mobile" />
          <button type="button" aria-label="Guia interativo" title="Guia interativo" onClick={() => window.dispatchEvent(new Event("folhaagenda:open-tour"))} className="grid h-9 w-9 place-items-center rounded-xl text-brand-ink transition hover:bg-brand-soft sm:h-11 sm:w-11">
            <BookOpen className="h-5 w-5" />
          </button>
          <Link href={helpHref} aria-label="Ajuda para usar o painel" title="Ajuda para usar o painel" className="grid h-9 w-9 place-items-center rounded-xl text-brand-ink transition hover:bg-brand-soft sm:h-11 sm:w-11">
            <CircleHelp className="h-5 w-5" />
          </Link>
          <button type="button" onClick={handleLogout} aria-label="Encerrar sessão" title="Encerrar sessão" className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-red-50 hover:text-danger sm:h-11 sm:w-11"><LogOut className="h-5 w-5" /></button>
        </div>
      </header>

      {/* Mobile drawer overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-ink/30 backdrop-blur-sm"
            aria-label="Fechar menu"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="absolute right-0 top-0 h-full w-[min(100%,320px)] bg-white shadow-2xl border-l border-line flex flex-col animate-in slide-in-from-right">
            <div className="flex items-center justify-between p-4 border-b border-line">
              <span className="font-bold text-ink">Menu</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-6 py-2">{unitSelector}</div>
            <Link
              href="/painel/estabelecimentos"
              className="block px-6 py-3 text-sm font-semibold text-brand-ink"
            >
              Todos os estabelecimentos
            </Link>
            <nav aria-label="Menu do painel" className="flex-1 overflow-y-auto p-3 space-y-3">
              {navCategories.map((category) => <section key={category} aria-label={category}>
              <div className="px-3 pb-1.5 pt-2 text-[10px] font-bold tracking-[0.14em] text-disabled">{category}</div>
              <div className="space-y-1">{allowedNavItems.filter((item) => item.category === category).map((item) => {
                const active = item.exact
                  ? pathname === item.href
                  : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  item.upcoming ? <Link
                    key={item.href}
                    href={item.href}
                    aria-label={`${item.name} — em breve`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${active ? "bg-brand-soft text-brand-ink" : "text-muted hover:bg-slate-50 hover:text-ink"}`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="flex-1">{item.name}</span>
                    <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand-ink">Em breve</span>
                  </Link> : <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium ${
                      active
                        ? "bg-brand-soft text-brand-ink"
                        : "text-muted hover:bg-slate-50"
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {item.name}
                  </Link>
                );
              })}</div>
              </section>)}
            </nav>
            <div className="p-3 border-t border-line space-y-2">
              {tenant?.slug && (
                <Link
                  href={`/${tenant.slug}`}
                  target="_blank"
                  className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5 text-xs font-semibold text-ink"
                >
                  <span>Ver página pública</span>
                  <ExternalLink className="h-3.5 w-3.5 text-muted shrink-0" />
                </Link>
              )}
              <Link href="/painel/conta" onClick={() => setMobileMenuOpen(false)} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3 py-3 text-sm font-semibold text-ink"><LockKeyhole className="h-5 w-5 shrink-0" />Conta e segurança</Link>
            </div>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="panel-content flex-1 min-w-0">
        <div data-panel-header className="panel-topbar hidden min-h-[76px] items-center justify-between gap-4 border-b border-line bg-white px-7 lg:flex">
          <div className="flex min-w-0 items-center gap-3">
            {tenantLogoUrl && !logoFailed ? <img src={tenantLogoUrl} alt={tenant?.name || "Logo do estabelecimento"} onError={() => setLogoFailed(true)} className="h-11 w-11 shrink-0 rounded-full border border-line object-contain" /> : <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand-ink">{(tenant?.name || "E").slice(0, 1).toUpperCase()}</div>}
            <div className="min-w-0"><div className="max-w-[360px] truncate text-base font-bold tracking-tight text-ink">{tenant?.name || "Estabelecimento"}</div><div className="text-xs text-muted">{user?.name} · {roleLabels[role] || role}</div></div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <NotificationCenter tenantSlug={tenant?.slug} timeZone={tenant?.timezone} placement="desktop" />
            <button type="button" onClick={() => window.dispatchEvent(new Event("folhaagenda:open-tour"))} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-brand-ink hover:bg-brand-soft"><BookOpen className="h-4 w-4" />Guia interativo</button>
            <Link href={helpHref} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-brand-ink hover:bg-brand-soft"><CircleHelp className="h-4 w-4" />Ajuda</Link>
            <button type="button" onClick={handleLogout} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-red-50 hover:text-danger"><LogOut className="h-4 w-4" />Sair</button>
          </div>
        </div>
        <main className="mx-auto max-w-screen-2xl px-3 sm:px-4 md:px-7 lg:px-8 py-4 sm:py-6 lg:py-8 pb-24 lg:pb-10">
          {tenant?.is_demo && (
            <div className="mb-4 rounded-xl border border-warning/30 bg-warning-soft px-3 sm:px-4 py-3 text-xs sm:text-sm text-warning-dark flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center justify-between gap-2">
              <span className="min-w-0 break-words">
                <strong>Versão de demonstração</strong>
                {tenant.demo_expires_at
                  ? ` · expira em ${new Date(tenant.demo_expires_at).toLocaleString("pt-BR")}`
                  : " · válida por até 1 hora"}
                {tenant.slug ? ` · /${tenant.slug}` : ""}
              </span>
              <span className="text-[11px] opacity-70 shrink-0">
                Os dados desta demonstração serão apagados automaticamente
              </span>
            </div>
          )}
          <BillingBanner access={access} />
          <div key={pathname.split("/")[2]}>{children}</div>
        </main>
      </div>

      <PanelTour userId={user?.userId || user?.id} tenantSlug={tenant?.slug} role={role} enabled={access?.allowed !== false} />

      {/* Mobile bottom navigation */}
      <nav className="fixed bottom-0 inset-x-0 z-20 border-t border-line bg-white/95 backdrop-blur-md lg:hidden safe-bottom">
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1 py-1">
          {bottomItems.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold transition ${
                  active ? "text-brand-ink" : "text-muted"
                }`}
              >
                <span
                  className={`grid h-8 w-8 place-items-center rounded-xl ${
                    active ? "bg-brand-soft" : ""
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                {item.short || item.name}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menu completo"
            aria-expanded={mobileMenuOpen}
            className="flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold text-muted"
          >
            <span className="grid h-8 w-8 place-items-center rounded-xl">
              <Menu className="h-5 w-5" strokeWidth={1.8} />
            </span>
            Mais
          </button>
        </div>
      </nav>
    </div>
  );
}
