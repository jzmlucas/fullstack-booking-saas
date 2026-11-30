"use client";

import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import { COOKIE_CONSENT_EVENT, hasFunctionalStorageConsent } from "@/lib/cookie-consent";
import { Bell, CalendarDays, CheckCheck, ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type PanelNotification = {
  id: string;
  createdAt: string;
  readAt: string | null;
  startAt: string;
  customerName: string;
  serviceName: string;
  professionalName: string;
};

type StoredNotificationState = { readIds: string[]; processedIds: string[]; lastCheck: string };

const POLL_INTERVAL_MS = 15_000;
const MAX_STORED_IDS = 100;
const sessionStates = new Map<string, StoredNotificationState>();

function readStoredState(key: string): StoredNotificationState | null {
  if (!hasFunctionalStorageConsent()) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredNotificationState>;
    return {
      readIds: Array.isArray(parsed.readIds) ? parsed.readIds.filter((id): id is string => typeof id === "string").slice(-MAX_STORED_IDS) : [],
      processedIds: Array.isArray(parsed.processedIds) ? parsed.processedIds.filter((id): id is string => typeof id === "string").slice(-MAX_STORED_IDS) : [],
      lastCheck: typeof parsed.lastCheck === "string" && Number.isFinite(new Date(parsed.lastCheck).getTime()) ? parsed.lastCheck : new Date(Date.now() - POLL_INTERVAL_MS).toISOString(),
    };
  } catch {
    return null;
  }
}

export function NotificationCenter({ tenantSlug, timeZone, placement }: { tenantSlug?: string; timeZone?: string; placement: "mobile" | "desktop" }) {
  const panelFetch = usePanelFetch();
  const panelPath = usePanelPath();
  const [recent, setRecent] = useState<PanelNotification[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [toast, setToast] = useState<{ id: string; title: string; description: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [activePlacement, setActivePlacement] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const processedRef = useRef(new Set<string>());
  const readIdsRef = useRef(new Set<string>());
  const toastTimerRef = useRef<number | null>(null);
  const tourOpenRef = useRef(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const key = `folhaagenda:panel-notifications:v1:${tenantSlug || "current"}`;

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setActivePlacement(placement === "desktop" ? media.matches : !media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [placement]);

  useEffect(() => {
    const onTourStateChange = (event: Event) => {
      const isOpen = (event as CustomEvent<{ open?: boolean }>).detail?.open === true;
      tourOpenRef.current = isOpen;
      setTourOpen(isOpen);
      if (isOpen) {
        setOpen(false);
        setToast(null);
        if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      }
    };
    window.addEventListener("folhaagenda:tour-state", onTourStateChange);
    return () => window.removeEventListener("folhaagenda:tour-state", onTourStateChange);
  }, []);

  const persist = useCallback((next: StoredNotificationState) => {
    sessionStates.set(key, next);
    if (!hasFunctionalStorageConsent()) return;
    try { window.localStorage.setItem(key, JSON.stringify({ ...next, readIds: next.readIds.slice(-MAX_STORED_IDS), processedIds: next.processedIds.slice(-MAX_STORED_IDS) })); }
    catch { /* Notifications remain usable in memory when storage is unavailable. */ }
  }, [key]);

  useEffect(() => {
    if (!tenantSlug || !activePlacement) return;
    const stored = sessionStates.get(key) || readStoredState(key);
    readIdsRef.current = new Set(stored?.readIds || []);
    const processed = new Set(stored?.processedIds || []);
    processedRef.current = processed;
    setRecent([]);
    setReadIds([...readIdsRef.current]);
    setOpen(false);
    setToast(null);
    cursorRef.current = stored?.lastCheck || new Date(Date.now() - POLL_INTERVAL_MS).toISOString();
    let active = true;
    let firstRequest = true;
    let didBaseline = Boolean(stored);
    let inFlight = false;

    const refresh = async () => {
      if (!active || inFlight || document.visibilityState !== "visible") return;
      inFlight = true;
      const previousCursor = cursorRef.current || new Date(Date.now() - POLL_INTERVAL_MS).toISOString();
      try {
        const params = new URLSearchParams({ since: previousCursor });
        const response = await panelFetch(`/api/painel/notifications?${params.toString()}`, { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar as notificações.");
        if (!active) return;

        const latest = Array.isArray(data.recent) ? data.recent as PanelNotification[] : [];
        const incoming = Array.isArray(data.new) ? data.new as PanelNotification[] : [];
        const newItems = incoming.filter((item) => !processedRef.current.has(item.id));
        for (const item of incoming) processedRef.current.add(item.id);
        setRecent(latest);
        if (!didBaseline) {
          const freshIds = new Set(newItems.map((item) => item.id));
          readIdsRef.current = new Set(latest.filter((item) => !freshIds.has(item.id)).map((item) => item.id));
          const baselineIds = [...readIdsRef.current];
          if (baselineIds.length) {
            void panelFetch("/api/painel/notifications", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ ids: baselineIds }),
            });
          }
          didBaseline = true;
        }
        for (const item of latest) if (item.readAt) readIdsRef.current.add(item.id);
        const nextReadIds = [...readIdsRef.current];
        setReadIds(nextReadIds);

        if (newItems.length && !tourOpenRef.current) {
          const header = headerRef.current;
          const headerVisible = Boolean(header && header.getBoundingClientRect().bottom > 0 && header.getBoundingClientRect().top < window.innerHeight);
          if (!headerVisible) {
            const newest = newItems[newItems.length - 1];
            setToast({
              id: newest.id,
              title: newItems.length === 1 ? "Novo agendamento" : `${newItems.length} novos agendamentos`,
              description: newItems.length === 1 ? `${newest.customerName} · ${newest.serviceName}` : `Mais recente: ${newest.customerName} · ${newest.serviceName}`,
            });
            if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = window.setTimeout(() => setToast(null), 7000);
          }
        }

        // Overlap polling windows to avoid losing events created as a request is in flight.
        const nextCursor = new Date(Date.now() - POLL_INTERVAL_MS).toISOString();
        cursorRef.current = nextCursor;
        persist({ readIds: nextReadIds, processedIds: [...processedRef.current], lastCheck: nextCursor });
        setHasError(false);
        if (firstRequest) setLoading(false);
        firstRequest = false;
      } catch {
        if (active) { setHasError(true); setLoading(false); }
      } finally {
        inFlight = false;
      }
    };

    setLoading(true);
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, POLL_INTERVAL_MS);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refresh(); };
    const onConsentChange = () => {
      const current = readStoredState(key);
      if (current) {
        for (const id of current.readIds) readIdsRef.current.add(id);
        for (const id of current.processedIds) processedRef.current.add(id);
        cursorRef.current = current.lastCheck;
        setReadIds([...readIdsRef.current]);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener(COOKIE_CONSENT_EVENT, onConsentChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener(COOKIE_CONSENT_EVENT, onConsentChange);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [activePlacement, key, panelFetch, persist, tenantSlug]);

  const unreadCount = recent.filter((item) => !item.readAt && !readIds.includes(item.id)).length;
  const markNotificationsRead = async (ids: string[]) => {
    if (!ids.length) return;
    const next = [...new Set([...readIds, ...ids])];
    readIdsRef.current = new Set(next);
    setReadIds(next);
    const readAt = new Date().toISOString();
    const idSet = new Set(ids);
    setRecent((current) => current.map((item) => idSet.has(item.id) ? { ...item, readAt: item.readAt || readAt } : item));
    persist({ readIds: next, processedIds: [...processedRef.current], lastCheck: cursorRef.current || new Date().toISOString() });
    try {
      const response = await panelFetch("/api/painel/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error("Não foi possível marcar as notificações como lidas.");
    } catch {
      setHasError(true);
    }
  };
  const markAllRead = () => markNotificationsRead(recent.map((item) => item.id));

  useEffect(() => {
    headerRef.current = buttonRef.current?.closest<HTMLElement>("[data-panel-header]") || null;
  }, [activePlacement]);

  if (!tenantSlug || !activePlacement || tourOpen) return null;

  return <>
    <div className="relative">
      <button ref={buttonRef} type="button" aria-label={unreadCount ? `Notificações, ${unreadCount} não lidas` : "Notificações"} aria-expanded={open} aria-controls="panel-notification-list" onClick={() => setOpen((current) => !current)} className="relative grid h-9 w-9 place-items-center rounded-xl text-brand-ink transition hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:h-11 sm:w-11">
        <Bell className="h-5 w-5" strokeWidth={1.8} />
        {unreadCount > 0 && <span aria-hidden="true" className="absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[9px] font-bold leading-4 text-white">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
    </div>

    {open && <>
      <button aria-label="Fechar notificações" tabIndex={-1} onClick={() => setOpen(false)} className="fixed inset-0 z-[49] cursor-default bg-transparent" />
      <section id="panel-notification-list" aria-label="Notificações recentes" className="fixed right-2 top-14 z-[50] flex max-h-[min(70vh,520px)] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-xl lg:right-6 lg:top-[76px]">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <div><h2 className="text-sm font-bold text-ink">Notificações</h2><p className="mt-0.5 text-[11px] text-muted">Novos agendamentos dos últimos 7 dias</p></div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && <button type="button" onClick={markAllRead} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-brand-ink hover:bg-brand-soft"><CheckCheck className="h-4 w-4" />Marcar lidas</button>}
            <button type="button" onClick={() => setOpen(false)} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-slate-50"><X className="h-4 w-4" /></button>
          </div>
        </header>
        <div className="overflow-y-auto">
          {loading && recent.length === 0 ? <div className="px-4 py-10 text-center text-sm text-muted">Carregando notificações…</div> : recent.length === 0 ? <div className="px-4 py-10 text-center"><CalendarDays className="mx-auto h-7 w-7 text-disabled" /><p className="mt-3 text-sm font-semibold text-ink">Tudo em dia</p><p className="mt-1 text-xs text-muted">Novos agendamentos aparecerão aqui.</p></div> : <ul className="divide-y divide-line/70">{recent.map((item) => {
            const unread = !item.readAt && !readIds.includes(item.id);
            return <li key={item.id}><Link href={panelPath("/painel/agenda")} onClick={() => { void markNotificationsRead([item.id]); setOpen(false); }} className={`block px-4 py-3 transition hover:bg-canvas ${unread ? "bg-brand-soft/50" : ""}`}>
              <div className="flex items-start gap-3"><span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${unread ? "bg-brand-soft text-brand-ink" : "bg-slate-50 text-muted"}`}><CalendarDays className="h-4 w-4" /></span><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-ink">Novo agendamento</span><time className="shrink-0 text-[10px] text-muted">{new Date(item.createdAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone })}</time></span><span className="mt-1 block truncate text-xs font-semibold text-ink">{item.customerName} · {item.serviceName}</span><span className="mt-0.5 block truncate text-[11px] text-muted">{item.professionalName} · marcado para {new Date(item.startAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone })}</span></span>{unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" />}</div>
            </Link></li>;
          })}</ul>}
        </div>
        {hasError && <p role="status" className="border-t border-line px-4 py-2 text-[11px] text-amber-800">Não foi possível atualizar as notificações. Tentaremos novamente.</p>}
        {recent.length > 0 && <Link href={panelPath("/painel/agenda")} onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center gap-1 border-t border-line text-xs font-bold text-brand-ink hover:bg-brand-soft">Abrir agenda <ChevronRight className="h-4 w-4" /></Link>}
      </section>
    </>}

    {toast && <div role="status" aria-live="polite" className="fixed right-3 top-16 z-[60] flex w-[min(360px,calc(100vw-24px))] items-start gap-3 rounded-2xl border border-brand/20 bg-white p-4 shadow-xl lg:right-6 lg:top-[88px]">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink"><CalendarDays className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-ink">{toast.title}</span><span className="mt-1 block truncate text-xs text-muted">{toast.description}</span><Link href={panelPath("/painel/agenda")} onClick={() => setToast(null)} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-brand-ink">Ver agenda <ChevronRight className="h-3.5 w-3.5" /></Link></span>
      <button type="button" aria-label="Dispensar notificação" onClick={() => setToast(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-slate-50"><X className="h-4 w-4" /></button>
    </div>}
  </>;
}
