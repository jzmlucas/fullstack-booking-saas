"use client";
import { CLUB_CATEGORIES, CLUB_CATEGORY_LABELS, type ClubCategory } from "@/lib/club-categories";


import ClubDigitalCard from "@/components/features/clubs/digital-card";
import { Footer } from "@/components/layout/site-footer";
import { ArrowRight, Check, CreditCard, Search, Store, UserRound, Heart, ShieldCheck, MapPin, LocateFixed, CalendarDays, CircleHelp } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type Benefit = { id: string; benefit_type: string; credits: number | null; discount_basis_points: number | null; service_name: string; remaining: number };
type PlanBenefit = { name: string; credits: number | null; type: string; discountBasisPoints: number | null };
type Plan = { id: string; slug: string; name: string; description: string | null; price_cents: number; cycle_months: number; max_members: number | null; benefits: PlanBenefit[] };
type Subscription = { id: string; plan_id: string; plan_name: string; plan_description: string | null; status: string; created_at: string; period_start: string | null; period_end: string | null; next_payment_date: string | null; last_payment_at: string | null; price_cents: number; cycle_months: number; credit_balance: number; cancel_at_period_end: boolean; billing_type: "PIX" | "BOLETO" | "CREDIT_CARD"; payment_provider: "asaas" | "mercadopago"; pending_plan_name: string | null; pending_price_cents: number | null; pending_cycle_months: number | null; benefits: Benefit[] };
type ProfileSubscription = { id: string; establishment: string; slug: string; plan_name: string; status: string; price_cents: number; period_end: string | null };
type ClubAppointment = { id: string; start_at: string; end_at: string; service_name: string; status: string; professional_name: string; club_credit_used: boolean };
type Establishment = { slug: string; name: string; category: ClubCategory; categories?: ClubCategory[]; plan_count: number; starting_price_cents: number; payments_enabled: boolean; address_street?: string | null; address_number?: string | null; address_neighborhood?: string | null; address_city?: string | null; address_state?: string | null; address_latitude?: number | null; address_longitude?: number | null };
type Coordinates = { latitude: number; longitude: number };
const distanceKm = (from: Coordinates, to: Coordinates) => { const rad = (v: number) => v * Math.PI / 180; const dLat = rad(to.latitude - from.latitude), dLon = rad(to.longitude - from.longitude); const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.latitude)) * Math.cos(rad(to.latitude)) * Math.sin(dLon / 2) ** 2; return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); };
const formatDistance = (km: number) => km < 1 ? `${Math.round(km * 1000)} m` : `${km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;

const categoryArtwork: Record<string, string> = {
  barbearia: "/icons/corporate/estabelecimento-barbearia.webp",
  manicure: "/icons/corporate/estabelecimento-manicure.webp",
  cabeleireiro: "/icons/corporate/estabelecimento-salao.webp",
  estetica: "/icons/corporate/estabelecimento-natural.webp",
  clinica: "/icons/corporate/estabelecimento-clinica.webp",
  spa: "/icons/corporate/estabelecimento-spa.webp",
  outros: "/icons/corporate/estabelecimento-outros.webp",
};

const money = (cents: number) => (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (value: string | null) => value ? new Date(value.length === 10 ? value + "T12:00:00" : value).toLocaleDateString("pt-BR") : "A definir";
const period = (months: number) => months === 1 ? "por mês" : months === 12 ? "por ano" : `a cada ${months} meses`;
const statusText: Record<string, string> = { pending: "Aguardando pagamento", active: "Ativa", grace: "Em carência", suspended: "Suspensa", cancel_at_period_end: "Ativa até o fim do período", canceled: "Cancelada", expired: "Encerrada" };
const fieldClass = "mt-2 h-13 min-h-12 w-full rounded-xl border border-line bg-white px-4 text-base text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10";
const primaryClass = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-extrabold text-white shadow-brand transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const outlineClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-bold text-ink transition hover:border-brand/50 hover:bg-brand-soft";

function ClubHeader({ establishment, authenticated, accountOnly, onLogout }: { establishment: string; authenticated: boolean; accountOnly: boolean; onLogout: () => void }) {
  return <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/95 shadow-sm backdrop-blur-xl">
    <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
      <Link href="/clubes/portal" className="inline-flex items-center gap-2.5" aria-label="FolhaAgenda, portal de clubes">
        <img src="/brand/leaf-logo.svg" alt="" className="h-9 w-9" />
        <span className="text-lg font-extrabold tracking-tight text-ink">Folha<span className="text-brand">Agenda</span></span>
      </Link>
      <nav aria-label="Navegação do clube" className="flex w-full flex-wrap items-center justify-center gap-1 sm:w-auto sm:flex-nowrap sm:gap-2">
        <Link href="/clubes/portal#explorar" className={`rounded-full px-3 py-2 text-xs font-bold transition hover:bg-brand-soft sm:text-sm ${!accountOnly ? "text-brand-ink" : "text-ink"}`}>Encontrar clubes</Link>
        <Link href="/clubes/minha-conta#assinaturas" className={`rounded-full px-2 py-2 text-[11px] font-bold transition hover:bg-brand-soft sm:px-3 sm:text-sm ${accountOnly ? "text-brand-ink" : "text-ink"}`}>Minhas assinaturas</Link>
        {establishment && <Link href={`/${encodeURIComponent(establishment)}`} className="inline-flex min-h-10 items-center rounded-full bg-brand-soft px-3 py-2 text-xs font-bold text-brand-ink transition hover:bg-brand/15 sm:text-sm"><CalendarDays className="mr-1.5 h-4 w-4"/>Agendar horário</Link>}
        {authenticated ? <button type="button" onClick={onLogout} className="rounded-full bg-brand-soft px-4 py-2 text-xs font-extrabold text-brand-ink transition hover:bg-brand/15 sm:text-sm">Sair</button>
          : <a href={accountOnly ? "/clubes/portal#acesso" : "#acesso"} className="rounded-full bg-brand px-4 py-2 text-xs font-extrabold text-white shadow-brand transition hover:bg-brand-dark sm:text-sm">Entrar na conta</a>}
      </nav>
    </div>
  </header>;
}

function Benefits({ items, active }: { items: Benefit[]; active: boolean }) {
  if (!items.length) return <p className="text-sm text-muted">Os benefícios deste plano ainda não foram detalhados.</p>;
  return <div className="space-y-2">{items.map(item => <div key={item.id} className="flex items-start justify-between gap-3 rounded-xl bg-brand-soft/70 p-3 text-sm">
    <span className="flex gap-2 text-ink"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" />{item.benefit_type === "credits" ? `${item.credits} crédito(s) para ${item.service_name}` : item.benefit_type === "discount" ? `${Number(item.discount_basis_points || 0) / 100}% de desconto em ${item.service_name}` : item.benefit_type === "unlimited" ? `Uso ilimitado · ${item.service_name}` : item.service_name}</span>
    {item.benefit_type === "credits" && <strong className="whitespace-nowrap text-brand-ink">{active ? `${Math.max(0, Number(item.remaining))} restante(s)` : "Após pagamento"}</strong>}
  </div>)}</div>;
}

function PlanCard({ plan, selected, subscribed, authenticated, paymentsEnabled, onChoose }: { plan: Plan; selected: boolean; subscribed: boolean; authenticated: boolean; paymentsEnabled: boolean; onChoose: () => void }) {
  return <article className={`flex h-full flex-col rounded-3xl border bg-white p-5 shadow-sm transition sm:p-6 ${selected ? "border-brand ring-2 ring-brand/10" : "border-line hover:border-brand/40 hover:shadow-md"}`}>
    <div className="flex items-start justify-between gap-3"><div><h3 className="text-xl font-extrabold text-ink">{plan.name}</h3><p className="mt-1 text-2xl font-black text-brand-ink">{money(plan.price_cents)} <span className="text-sm font-medium text-muted">{period(plan.cycle_months)}</span></p></div><span className="rounded-xl bg-brand-soft p-2.5 text-brand-ink"><CreditCard className="h-5 w-5" /></span></div>
    {plan.description && <p className="mt-4 text-sm leading-6 text-muted">{plan.description}</p>}
    {plan.max_members && <p className="mt-2 text-sm text-muted">Até {plan.max_members} {plan.max_members === 1 ? "pessoa" : "pessoas"}</p>}
    {!!plan.benefits?.length && <ul className="mt-5 flex-1 space-y-2.5 border-t border-line pt-4 text-sm">{plan.benefits.map((benefit, index) => <li key={index} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" /><span>{benefit.type === "credits" ? `${benefit.credits} crédito(s) · ${benefit.name}` : benefit.type === "discount" ? `${Number(benefit.discountBasisPoints || 0) / 100}% de desconto · ${benefit.name}` : benefit.type === "unlimited" ? `Uso ilimitado · ${benefit.name}` : benefit.name}</span></li>)}</ul>}
    {!paymentsEnabled && <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-950">Assinaturas online indisponíveis: o estabelecimento ainda não configurou os pagamentos.</p>}
    <button type="button" disabled={subscribed || !paymentsEnabled} onClick={onChoose} className={`${primaryClass} mt-3 w-full`}>{subscribed ? "Você já participa" : !paymentsEnabled ? "Pagamento não configurado" : authenticated ? "Escolher este plano" : "Quero participar"}{paymentsEnabled && !subscribed && <ArrowRight className="h-4 w-4" />}</button>
  </article>;
}

export default function ClubPortalExperience({ initialSlug, initialPlanSlug, accountOnly = false }: { initialSlug: string; initialPlanSlug: string; accountOnly?: boolean }) {
  const initialized = useRef(false);
  const formRef = useRef<HTMLElement>(null);
  const [planSlug, setPlanSlug] = useState(initialPlanSlug);
  const [establishment, setEstablishment] = useState("");
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [profileSubscriptions, setProfileSubscriptions] = useState<ProfileSubscription[]>([]);
  const [accountName, setAccountName] = useState("");
  const [accountWhatsapp, setAccountWhatsapp] = useState("");
  const [accountCpfMasked, setAccountCpfMasked] = useState("");
  const [consentMessages, setConsentMessages] = useState(false);
  const [appointments, setAppointments] = useState<ClubAppointment[]>([]);
  const [profileEditing, setProfileEditing] = useState(false);
  const [rescheduleId, setRescheduleId] = useState("");
  const [rescheduleValue, setRescheduleValue] = useState("");
  const [planChangeTargets, setPlanChangeTargets] = useState<Record<string, string>>({});
  const [paymentTargets, setPaymentTargets] = useState<Record<string, string>>({});
  const [accountType, setAccountType] = useState<"customer" | "legacy" | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"join" | "enter">("enter");
  const [name, setName] = useState("");
  const [cpf, setCpf] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCpf, setRecoveryCpf] = useState("");
  const [currentClubPassword, setCurrentClubPassword] = useState("");
  const [newClubPassword, setNewClubPassword] = useState("");
  const [confirmClubPassword, setConfirmClubPassword] = useState("");
  const [legacyEmail, setLegacyEmail] = useState("");
  const [message, setMessage] = useState("");
  const [paymentUrl, setPaymentUrl] = useState("");
  const [pixCode, setPixCode] = useState("");
  const [billingType, setBillingType] = useState<"PIX" | "BOLETO" | "CREDIT_CARD">("PIX");
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [search, setSearch] = useState("");
  const [establishments, setEstablishments] = useState<Establishment[]>([]);
  const [searching, setSearching] = useState(true);
  const [searchError, setSearchError] = useState("");
  const [category, setCategory] = useState("");
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [currentLocation, setCurrentLocation] = useState<Coordinates | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [establishmentAddress, setEstablishmentAddress] = useState<{ street?: string; number?: string; complement?: string; neighborhood?: string; city?: string; state?: string; latitude?: number | null; longitude?: number | null } | null>(null);
  const displayedEstablishments = currentLocation ? [...establishments].sort((a, b) => {
    const distanceA = a.address_latitude == null || a.address_longitude == null ? Number.POSITIVE_INFINITY : distanceKm(currentLocation, { latitude: Number(a.address_latitude), longitude: Number(a.address_longitude) });
    const distanceB = b.address_latitude == null || b.address_longitude == null ? Number.POSITIVE_INFINITY : distanceKm(currentLocation, { latitude: Number(b.address_latitude), longitude: Number(b.address_longitude) });
    return distanceA - distanceB;
  }) : establishments;
  const selectedPlan = plans.find(plan => plan.slug === planSlug);
  const subscribedPlanIds = new Set(subscriptions.filter(sub => ["pending", "active", "grace", "suspended", "cancel_at_period_end"].includes(sub.status)).map(sub => sub.plan_id));

  const loadAccount = useCallback(async () => {
    const url = initialSlug ? `/api/clubes/portal/me?slug=${encodeURIComponent(initialSlug)}` : "/api/clubes/portal/conta/me";
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar sua conta.");
    const data = await response.json();
    setAuthenticated(data.authenticated === true);
    setAccountName(data.name || "");
    setAccountWhatsapp(data.whatsapp || "");
    setAccountCpfMasked(data.cpfMasked || "");
    setConsentMessages(data.consentMessages === true);
    setMustChangePassword(data.mustChangePassword === true);
    setAccountType(data.authenticated ? initialSlug ? data.accountType || "legacy" : "customer" : null);
    if (initialSlug) {
      setSubscriptions(data.subscriptions || []);
      if (data.establishment) setEstablishment(data.establishment);
      if (data.authenticated && !data.mustChangePassword) {
        const appointmentsResponse = await fetch(`/api/clubes/portal/agendamentos?slug=${encodeURIComponent(initialSlug)}`, { cache: "no-store" });
        const appointmentsData = appointmentsResponse.ok ? await appointmentsResponse.json() : { appointments: [] };
        setAppointments(appointmentsData.appointments || []);
      } else setAppointments([]);
    } else setProfileSubscriptions(data.subscriptions || []);
  }, [initialSlug]);

  async function manageSubscription(subscriptionId: string, action: Record<string, unknown>, success: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/clubes/portal/assinaturas/${encodeURIComponent(subscriptionId)}?slug=${encodeURIComponent(initialSlug)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar a assinatura.");
      setMessage(success); await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível atualizar a assinatura."); }
    finally { setBusy(false); }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/clubes/portal/conta/perfil${initialSlug ? `?slug=${encodeURIComponent(initialSlug)}` : ""}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: String(form.get("profileName") || ""), whatsapp: String(form.get("profileWhatsapp") || ""), consentMessages }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar seu perfil.");
      setAccountName(data.name); setAccountWhatsapp(data.whatsapp); setProfileEditing(false); setMessage("Seus dados foram atualizados."); await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível salvar seu perfil."); }
    finally { setBusy(false); }
  }

  async function manageAppointment(appointment: ClubAppointment, action: "cancel" | "reschedule") {
    if (action === "cancel" && !window.confirm("Cancelar este agendamento? O crédito será devolvido conforme as regras do clube.")) return;
    if (action === "reschedule" && !rescheduleValue) { setMessage("Escolha uma nova data e horário."); return; }
    setBusy(true); setMessage("");
    try {
      const payload = action === "cancel" ? { action, appointmentId: appointment.id } : { action, appointmentId: appointment.id, startAt: new Date(rescheduleValue).toISOString() };
      const response = await fetch(`/api/clubes/portal/agendamentos?slug=${encodeURIComponent(initialSlug)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o agendamento.");
      setMessage(action === "cancel" ? "Agendamento cancelado." : "Agendamento remarcado."); setRescheduleId("");
      const refresh = await fetch(`/api/clubes/portal/agendamentos?slug=${encodeURIComponent(initialSlug)}`, { cache: "no-store" });
      if (refresh.ok) setAppointments((await refresh.json()).appointments || []);
      await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível atualizar o agendamento."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const url = new URL(window.location.href);
    const oldSlug = url.searchParams.get("estabelecimento") || url.searchParams.get("slug");
    if (!initialSlug && oldSlug && /^[a-z0-9-]{1,100}$/.test(oldSlug)) {
      window.location.replace(`/${encodeURIComponent(oldSlug)}/clubes${url.search}`);
      return;
    }
    const chosen = url.searchParams.get("plano");
    if (chosen) setPlanSlug(chosen);
    const token = url.searchParams.get("token");
    if (token) { url.searchParams.delete("token"); window.history.replaceState({}, "", url.pathname + url.search + url.hash); }
    void (async () => {
      try {
        if (token) {
          const response = await fetch("/api/clubes/portal/entrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
          setMessage(response.ok ? "Acesso confirmado. Você já pode escolher seu clube." : "O link expirou. Solicite outro acesso abaixo.");
        }
        await loadAccount();
      } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível carregar sua conta."); }
      finally { setLoading(false); }
    })();
  }, [initialSlug, loadAccount]);

  useEffect(() => {
    if (!initialSlug) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/clubes/portal/catalogo?slug=${encodeURIComponent(initialSlug)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Não foi possível carregar os planos.");
        const data = await response.json();
        setPlans(data.plans || []);
        setEstablishment(data.establishment || "");
        setPaymentsEnabled(data.paymentsEnabled === true);
        setEstablishmentAddress(data.address || null);
      } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("Não foi possível carregar os planos deste estabelecimento."); }
    })();
    return () => controller.abort();
  }, [initialSlug]);

  const requestCustomerLocation = () => {
    if (!navigator.geolocation) { setLocationMessage("Seu navegador não oferece localização."); return; }
    setLocationMessage("Solicitando sua localização…");
    navigator.geolocation.getCurrentPosition(({ coords }) => { setCurrentLocation({ latitude: coords.latitude, longitude: coords.longitude }); setLocationMessage("Distâncias aproximadas calculadas a partir da sua localização."); }, (error) => setLocationMessage(error.code === error.PERMISSION_DENIED ? "A localização foi negada. Você pode permitir o acesso nas configurações do navegador." : "Não conseguimos obter sua localização. Tente novamente."), { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  };

  useEffect(() => {
    if (accountOnly && !authenticated && !loading) {
      window.location.replace("/clubes/portal#acesso");
    }
  }, [accountOnly, authenticated, loading]);

  useEffect(() => {
    if (initialSlug) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true); setSearchError("");
      try {
        const params = new URLSearchParams({ q: search.trim(), category, page: String(catalogPage) });
        const response = await fetch(`/api/clubes/portal/estabelecimentos?${params}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Não foi possível buscar clubes. Tente novamente.");
        const data = await response.json();
        setEstablishments(data.establishments || []);
        setCatalogTotal(data.total || 0);
      } catch (error) {
        if (!controller.signal.aborted) { setSearchError(error instanceof Error ? error.message : "Erro ao buscar clubes."); setEstablishments([]); }
      } finally { if (!controller.signal.aborted) setSearching(false); }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [initialSlug, search, category, catalogPage, catalogRetry]);

  useEffect(() => {
    if (!loading && authenticated && initialSlug && selectedPlan && !subscriptions.some(sub => sub.plan_id === selectedPlan.id && ["pending", "active", "grace", "suspended", "cancel_at_period_end"].includes(sub.status))) {
      const timer = window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
      return () => window.clearTimeout(timer);
    }
  }, [loading, authenticated, initialSlug, selectedPlan?.id, subscriptions]);

  function choosePlan(plan: Plan) {
    if (!paymentsEnabled) {
      setMessage("Este clube está visível, mas ainda não aceita assinaturas ou pagamentos online.");
      return;
    }
    setPlanSlug(plan.slug);
    setMessage(
      authenticated
        ? "Plano selecionado. Confira os dados para continuar."
        : "Você pode explorar os clubes sem entrar. Para assinar, entre na sua conta ou crie uma conta gratuita."
    );
    window.history.replaceState({}, "", `/${encodeURIComponent(initialSlug)}/clubes?plano=${encodeURIComponent(plan.slug)}`);
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  async function access(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const endpoint = mode === "join" ? "cadastrar" : "entrar";
      const payload = mode === "join" ? { name, cpf, whatsapp, password, legalAccepted, termsVersion: "2026.10.1", privacyVersion: "2026.10.1" } : { cpf, password };
      const response = await fetch(`/api/clubes/portal/conta/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível acessar sua conta.");
      setPassword("");
      setMustChangePassword(data.mustChangePassword === true);
      setMessage(mode === "join" ? "Cadastro concluído. Escolha seu clube para continuar." : data.mustChangePassword ? "A senha temporária foi confirmada. Escolha uma nova senha para continuar." : "Bem-vindo de volta!");
      await loadAccount();
      if (initialSlug && planSlug) window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erro de conexão. Tente novamente."); }
    finally { setBusy(false); }
  }

  async function recoverClubPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/clubes/portal/conta/recuperar-senha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf: recoveryCpf }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível solicitar a recuperação.");
      setRecoveryCpf("");
      setMessage(data.message || "Se os dados corresponderem a uma conta, enviaremos uma senha temporária ao WhatsApp cadastrado.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erro de conexão. Tente novamente."); }
    finally { setBusy(false); }
  }

  async function changeClubPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    if (newClubPassword !== confirmClubPassword) { setMessage("A confirmação não corresponde à nova senha."); setBusy(false); return; }
    try {
      const response = await fetch("/api/clubes/portal/conta/senha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: currentClubPassword, newPassword: newClubPassword }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível alterar sua senha.");
      setCurrentClubPassword(""); setNewClubPassword(""); setConfirmClubPassword(""); setMustChangePassword(false);
      setMessage("Senha alterada. Você já pode usar sua conta normalmente.");
      await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Erro de conexão. Tente novamente."); }
    finally { setBusy(false); }
  }

  const recoveryForm = mode === "enter" ? <details className="mt-4 border-t border-line pt-4"><summary className="cursor-pointer text-sm font-semibold text-brand-ink">Esqueci minha senha</summary><form onSubmit={recoverClubPassword} className="mt-3 space-y-3"><p className="text-xs leading-5 text-muted">Informe o CPF da sua conta. Enviaremos uma senha temporária ao WhatsApp cadastrado nela.</p><label className="block text-sm font-bold">CPF<input required inputMode="numeric" autoComplete="off" minLength={11} maxLength={18} value={recoveryCpf} onChange={event => setRecoveryCpf(event.target.value)} placeholder="000.000.000-00" className={fieldClass} /></label><button disabled={busy} className={`${outlineClass} w-full`}>{busy ? "Enviando…" : "Enviar senha temporária pelo WhatsApp"}</button></form></details> : null;
  const passwordChangeFields = <form onSubmit={changeClubPassword} className="mt-4 grid max-w-xl gap-3">
      <label className="text-sm font-bold">{mustChangePassword ? "Senha temporária" : "Senha atual"}<input required type="password" autoComplete="current-password" value={currentClubPassword} onChange={event => setCurrentClubPassword(event.target.value)} className={fieldClass} /></label>
      <label className="text-sm font-bold">Nova senha<input required type="password" autoComplete="new-password" minLength={12} value={newClubPassword} onChange={event => setNewClubPassword(event.target.value)} placeholder="12 caracteres, com maiúscula, minúscula, número e símbolo" className={fieldClass} /></label>
      <label className="text-sm font-bold">Confirme a nova senha<input required type="password" autoComplete="new-password" minLength={12} value={confirmClubPassword} onChange={event => setConfirmClubPassword(event.target.value)} className={fieldClass} /></label>
      <button disabled={busy} className={primaryClass}>{busy ? "Salvando…" : "Salvar nova senha"}</button>
    </form>;
  const passwordChangePanel = accountType === "customer" ? mustChangePassword ? <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
    <h2 className="font-extrabold">Crie sua nova senha para continuar</h2>
    <p className="mt-1 text-sm leading-6 text-amber-950">A senha temporária valeu apenas para este acesso. Defina agora uma senha pessoal para liberar sua conta.</p>
    {passwordChangeFields}
  </section> : <details className="rounded-2xl border border-line bg-white p-5">
    <summary className="cursor-pointer font-extrabold">Alterar minha senha</summary>
    <p className="mt-2 text-xs text-muted">Use sua senha atual e escolha uma nova senha.</p>
    {passwordChangeFields}
  </details> : null;

  async function legacyAccess(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/clubes/portal/solicitar-acesso", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: initialSlug, email: legacyEmail, planSlug }) });
      const data = await response.json();
      setMessage(data.message || data.error || "Não foi possível enviar o link.");
    } catch { setMessage("Erro de conexão. Tente novamente."); }
    finally { setBusy(false); }
  }

  async function subscribe(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedPlan) return;
    if (!authenticated) {
      setMessage("Entre na sua conta ou crie uma conta para assinar este clube.");
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (!paymentsEnabled) {
      setMessage("Este clube está visível, mas ainda não aceita assinaturas ou pagamentos online.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const payload = { planId: selectedPlan.id, billingType, termsAccepted, checkoutKey: crypto.randomUUID().replaceAll("-", "") + Date.now(), ...(accountType === "legacy" ? { cpfCnpj: cpf } : {}) };
      const response = await fetch("/api/clubes/portal/assinar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível iniciar a assinatura.");
      setMessage(data.message || "Assinatura solicitada.");
      setPaymentUrl(data.checkout?.paymentUrl || data.checkout?.ticketUrl || "");
      setPixCode(data.checkout?.qrCode || "");
      setPlanSlug("");
      window.history.replaceState({}, "", `/${encodeURIComponent(initialSlug)}/clubes`);
      await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Veja suas assinaturas antes de tentar novamente."); }
    finally { setBusy(false); }
  }

  async function showPayment(subscriptionId: string) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/clubes/portal/pagamento?assinatura=${encodeURIComponent(subscriptionId)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Cobrança ainda indisponível.");
      setPaymentUrl(data.paymentUrl || "");
      setMessage(data.paymentConfirmed ? "Pagamento confirmado. Seu clube está atualizado." : "Sua página de pagamento está pronta.");
      await loadAccount();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível consultar a cobrança."); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/clubes/portal/sair", { method: "POST" });
      setAuthenticated(false); setAccountType(null); setAccountName(""); setAccountWhatsapp(""); setAccountCpfMasked(""); setSubscriptions([]); setProfileSubscriptions([]); setPaymentUrl(""); setPixCode(""); setMessage("Você saiu da sua conta.");
    } finally { setBusy(false); }
  }

  return <div className="club-portal min-h-screen bg-[var(--surface-ground)] text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
    <ClubHeader establishment={initialSlug} authenticated={authenticated} accountOnly={accountOnly} onLogout={() => void logout()} />
    <main>
      {!accountOnly && authenticated && initialSlug && !mustChangePassword ? <section className="relative overflow-hidden border-b border-line bg-brand-soft px-4 py-8 sm:px-8 sm:py-10"><div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"><div><h1 className="text-3xl font-black tracking-tight sm:text-4xl">Olá, {accountName.split(" ")[0] || "cliente"}.</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Aqui você acompanha sua assinatura, confere créditos e escolhe quando usar seus benefícios.</p></div><div className="flex flex-wrap gap-2"><a href="#minhas-assinaturas" className={primaryClass}>Ver minha assinatura <ArrowRight className="h-4 w-4"/></a><a href="#planos" className={outlineClass}>Conhecer planos</a></div></div></section> : !accountOnly && <section className="club-hero relative overflow-hidden bg-brand-soft px-4 py-10 sm:px-8 sm:py-14 lg:py-[4.5rem]">
        <div className={`mx-auto grid max-w-7xl gap-8 lg:items-center lg:gap-14 ${initialSlug ? "lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)]"}`}>
          <div className="relative z-10">
            <h1 className="max-w-2xl text-[clamp(2.8rem,5.5vw,5rem)] font-black leading-[.99] tracking-[-.055em] text-ink">{initialSlug ? <>Benefícios que combinam com <span className="text-brand">sua rotina.</span></> : authenticated ? `Bem-vindo, ${accountName.split(" ")[0]}` : <>Benefícios locais,<br className="hidden sm:block"/><span className="text-brand"> do seu jeito.</span></>}</h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">{initialSlug ? `Conheça os planos de ${establishment || "este estabelecimento"}, compare os benefícios e escolha o que funciona para você.` : "Assine clubes de negócios da sua cidade e aproveite vantagens exclusivas em cafés, beleza, bem-estar e muito mais."}</p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              {initialSlug ? <a href="#planos" className={primaryClass}>Ver planos disponíveis <ArrowRight className="h-4 w-4" /></a> : <a href="#explorar" className={primaryClass}>Explorar clubes <ArrowRight className="h-4 w-4" /></a>}
              {!authenticated && <a href="#acesso" className="text-sm font-bold text-brand-ink underline decoration-brand/30 underline-offset-4 transition hover:decoration-brand">Já tem uma conta? Entrar</a>}
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-muted">
              {[{ title: "Planos com regras claras", icon: ShieldCheck }, { title: "Negócios locais", icon: MapPin }, { title: "Benefícios no seu dia a dia", icon: Heart }].map(({title,icon:Icon}) => <span key={title} className="inline-flex items-center gap-2"><Icon className="h-4 w-4 text-brand-ink" />{title}</span>)}
            </div>
          </div>
          {!initialSlug && <div className="relative mx-auto w-full max-w-[540px] lg:max-w-none"><Image src="/illustrations/clubes/hero-mulher.webp" alt="Cliente aproveitando os benefícios de seus clubes pelo celular" width={900} height={820} priority className="relative z-10 mx-auto max-h-[440px] w-full object-contain drop-shadow-[0_24px_32px_rgba(0,109,87,0.12)]" /><div className="absolute inset-x-[10%] bottom-[8%] top-[10%] rounded-[48%] bg-[radial-gradient(ellipse_at_center,rgba(101,221,192,.23),rgba(101,221,192,0)_68%)]" /></div>}
          {initialSlug && !loading && !authenticated && <section id="acesso" ref={formRef} className="club-login relative z-20 scroll-mt-24 rounded-[24px] border border-line bg-white p-5 shadow-[0_20px_60px_rgba(18,72,58,.08)] sm:p-7">
            <div className="grid grid-cols-2 border-b border-slate-100 text-sm font-bold">
              <button type="button" aria-pressed={mode === "enter"} onClick={() => setMode("enter")} className={`min-h-12 border-b-2 ${mode === "enter" ? "border-brand text-brand-ink" : "border-transparent text-ink"}`}>Entrar</button>
              <button type="button" aria-pressed={mode === "join"} onClick={() => setMode("join")} className={`min-h-12 border-b-2 ${mode === "join" ? "border-brand text-brand-ink" : "border-transparent text-ink"}`}>Criar conta</button>
            </div>
            <h2 className="mt-5 text-xl font-extrabold text-ink">{mode === "enter" ? "Entrar na minha conta" : "Criar minha conta"}</h2>
            <p className="mt-1 text-xs leading-5 text-muted">Acesse seus clubes, agendamentos e benefícios.</p>
            <form onSubmit={access} className="mt-5 space-y-4">
              {mode === "join" && <label className="block text-xs font-bold">Nome completo<input required minLength={2} autoComplete="name" value={name} onChange={event => setName(event.target.value)} className={fieldClass} /></label>}
              <label className="block text-xs font-bold">CPF<input required inputMode="numeric" autoComplete="off" value={cpf} onChange={event => setCpf(event.target.value)} placeholder="000.000.000-00" className={fieldClass} /></label>
              {mode === "join" && <label className="block text-xs font-bold">WhatsApp com DDD<input required type="tel" autoComplete="tel" value={whatsapp} onChange={event => setWhatsapp(event.target.value)} placeholder="(11) 99999-9999" className={fieldClass} /></label>}
              <label className="block text-xs font-bold">Senha<input required type="password" autoComplete={mode === "join" ? "new-password" : "current-password"} minLength={mode === "join" ? 10 : undefined} value={password} onChange={event => setPassword(event.target.value)} placeholder={mode === "join" ? "Pelo menos 10 caracteres" : "Digite sua senha"} className={fieldClass} /></label>
              <button disabled={busy} className={`${primaryClass} w-full`}>{busy ? "Aguarde…" : mode === "join" ? "Criar minha conta" : "Entrar e continuar"}<ArrowRight className="h-4 w-4" /></button>
            </form>
            {recoveryForm}
            {initialSlug && <details className="mt-5 border-t border-line pt-4"><summary className="cursor-pointer text-xs font-semibold text-brand-ink">Já recebo acesso por e-mail</summary><form onSubmit={legacyAccess} className="mt-4 space-y-3"><label className="block text-xs font-bold">E-mail cadastrado<input required type="email" autoComplete="email" value={legacyEmail} onChange={event => setLegacyEmail(event.target.value)} className={fieldClass} /></label><button disabled={busy} className={`${outlineClass} w-full`}>Enviar link de acesso</button></form></details>}
            <p className="mt-5 flex items-center justify-center gap-2 border-t border-slate-100 pt-4 text-[11px] text-muted"><ShieldCheck className="h-4 w-4"/> Seus dados são protegidos e tratados com privacidade.</p>
          </section>}
          {!loading && authenticated && initialSlug && !mustChangePassword && <aside className="rounded-[24px] border border-line bg-white p-6 shadow-[0_20px_60px_rgba(18,72,58,.08)] sm:p-7"><h2 className="text-2xl font-extrabold tracking-tight">Seu próximo benefício está perto.</h2><p className="mt-2 text-sm leading-6 text-muted">Escolha um plano abaixo e acompanhe seus créditos e atendimentos na sua conta.</p><a href="#planos" className={`${primaryClass} mt-5 w-full`}>Explorar planos <ArrowRight className="h-4 w-4" /></a><div className="mt-4 flex items-center gap-2 text-xs text-muted"><ShieldCheck className="h-4 w-4 text-brand-ink" /> Pagamentos confirmados liberam seus benefícios.</div></aside>}
        </div>
      </section>}
      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-8 sm:py-12">
        {message && <p role="status" className="rounded-2xl border border-brand/20 bg-brand-soft p-4 text-sm font-semibold text-brand-ink">{message}</p>}
        {paymentUrl && <a href={paymentUrl} target="_blank" rel="noopener noreferrer" className={`${primaryClass} w-full sm:w-auto`}>Abrir página de pagamento <ArrowRight className="h-4 w-4" /></a>}
        {pixCode && <section className="rounded-2xl border border-brand/20 bg-brand-soft p-4 text-sm"><p className="font-extrabold text-brand-ink">Pix copia e cola</p><textarea readOnly value={pixCode} className="mt-2 min-h-24 w-full rounded-xl border border-line bg-white p-3 text-xs" aria-label="Código Pix copia e cola" /><button type="button" className={`${outlineClass} mt-2`} onClick={() => void navigator.clipboard?.writeText(pixCode)}>Copiar código Pix</button></section>}
        {loading && <p role="status" className="rounded-2xl border border-line bg-white p-6 text-sm">Carregando seus clubes…</p>}
        {!loading && authenticated && passwordChangePanel}

        {!loading && !initialSlug && authenticated && !mustChangePassword && <>
            <section className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-7"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="rounded-2xl bg-brand-soft p-3 text-brand-ink"><UserRound className="h-6 w-6" /></span><div><h2 className="text-xl font-extrabold">Minha conta</h2><p className="text-sm text-muted">{accountName}</p></div></div>{["customer", "legacy"].includes(accountType || "") && <button type="button" className={outlineClass} onClick={() => setProfileEditing(value => !value)}>{profileEditing ? "Fechar edição" : "Editar meus dados"}</button>}</div><p className="mt-4 text-sm text-muted">CPF {accountCpfMasked} · WhatsApp {accountWhatsapp.replace(/^\+55(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3")}</p>{profileEditing && ["customer", "legacy"].includes(accountType || "") && <form onSubmit={saveProfile} className="mt-5 grid max-w-xl gap-4 border-t border-line pt-5"><label className="text-sm font-bold">Nome completo<input name="profileName" required minLength={2} maxLength={160} defaultValue={accountName} className={fieldClass}/></label><label className="text-sm font-bold">WhatsApp com DDD<input name="profileWhatsapp" required type="tel" defaultValue={accountWhatsapp.replace(/^\+55/, "")} className={fieldClass}/></label><label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={consentMessages} onChange={event => setConsentMessages(event.target.checked)} className="mt-1 h-4 w-4 accent-brand"/><span>Quero receber confirmações e lembretes dos estabelecimentos vinculados a esta conta pelo WhatsApp. Posso mudar essa preferência nesta conta.</span></label><button disabled={busy} className={primaryClass}>{busy ? "Salvando…" : "Salvar meus dados"}</button></form>}<p className="mt-3 text-sm text-muted">Encontre um estabelecimento pelo nome e escolha o clube que combina com você.</p></section>
          <section id="assinaturas" className="scroll-mt-24"><h2 className="text-2xl font-extrabold">Minhas assinaturas</h2>{profileSubscriptions.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{profileSubscriptions.map(sub => <Link key={sub.id} href={`/${encodeURIComponent(sub.slug)}/clubes`} className="rounded-2xl border border-line bg-white p-5 shadow-sm transition hover:border-brand/50"><span className="text-sm font-semibold text-muted">{sub.establishment}</span><h3 className="mt-1 text-lg font-extrabold">{sub.plan_name}</h3><p className="mt-2 text-sm text-muted">{statusText[sub.status] || "Situação indisponível"} · {money(sub.price_cents)}</p><p className="mt-1 text-sm text-muted">Fim do período: {date(sub.period_end)}</p></Link>)}</div> : <p className="mt-4 rounded-2xl border border-line p-5 text-sm text-muted">Você ainda não possui assinaturas. Use a busca para conhecer os clubes.</p>}</section>
        </>}

        {!loading && initialSlug && !mustChangePassword && <>
          {authenticated && ["customer", "legacy"].includes(accountType || "") && <section className="rounded-2xl border border-line bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-bold">{accountName}</p><p className="text-xs text-muted">WhatsApp {accountWhatsapp.replace(/^\+55(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3")}</p></div><button type="button" className={outlineClass} onClick={() => setProfileEditing(value => !value)}>{profileEditing ? "Fechar edição" : "Editar meus dados"}</button></div>{profileEditing && <form onSubmit={saveProfile} className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2"><label className="text-sm font-bold">Nome<input name="profileName" required minLength={2} maxLength={160} defaultValue={accountName} className={fieldClass}/></label><label className="text-sm font-bold">WhatsApp com DDD<input name="profileWhatsapp" required type="tel" defaultValue={accountWhatsapp.replace(/^\+55/, "")} className={fieldClass}/></label><label className="flex items-start gap-3 text-sm sm:col-span-2"><input type="checkbox" checked={consentMessages} onChange={event => setConsentMessages(event.target.checked)} className="mt-1 h-4 w-4 accent-brand"/><span>Quero receber confirmações e lembretes dos estabelecimentos vinculados a esta conta pelo WhatsApp. Posso mudar essa preferência nesta conta.</span></label><button disabled={busy} className={`${primaryClass} sm:col-span-2`}>{busy ? "Salvando…" : "Salvar meus dados"}</button></form>}</section>}
          {authenticated && <nav aria-label="Atalhos da sua conta" className="grid gap-3 sm:grid-cols-3"><a href="#minhas-assinaturas" className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand/50"><span className="rounded-xl bg-brand-soft p-2 text-brand-ink"><CreditCard className="h-5 w-5"/></span><span><strong className="block text-sm">Minha assinatura</strong><span className="text-xs text-muted">Situação e créditos</span></span></a><Link href={`/${encodeURIComponent(initialSlug)}`} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand/50"><span className="rounded-xl bg-brand-soft p-2 text-brand-ink"><CalendarDays className="h-5 w-5"/></span><span><strong className="block text-sm">Agendar atendimento</strong><span className="text-xs text-muted">Use seus benefícios disponíveis</span></span></Link><a href="#ajuda-clube" className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 hover:border-brand/50"><span className="rounded-xl bg-brand-soft p-2 text-brand-ink"><CircleHelp className="h-5 w-5"/></span><span><strong className="block text-sm">Como funciona</strong><span className="text-xs text-muted">Entenda seus próximos passos</span></span></a></nav>}
          {authenticated && <section id="minhas-assinaturas" className="scroll-mt-24"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-extrabold">Minhas assinaturas</h2><p className="mt-1 text-sm text-muted">Acompanhe seus pagamentos, benefícios e créditos em um só lugar.</p></div><Link href="/clubes/minha-conta#assinaturas" className={outlineClass}>Ver todas as assinaturas</Link></div>
            {subscriptions.length ? <div className="mt-4 grid gap-4 lg:grid-cols-2">{subscriptions.map(sub => <article key={sub.id} className="space-y-5 rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-6"><div><span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-bold text-brand-ink">{statusText[sub.status] || "Situação indisponível"}</span><h3 className="mt-3 text-2xl font-extrabold">{sub.plan_name}</h3>{sub.plan_description && <p className="mt-1 text-sm text-muted">{sub.plan_description}</p>}</div><div className="grid grid-cols-2 gap-3"><div className="rounded-2xl bg-brand p-4 text-white"><p className="text-xs">Créditos restantes</p><p className="mt-1 text-3xl font-black">{Math.max(0, Number(sub.credit_balance) || 0)}</p></div><div className="rounded-2xl bg-brand-soft p-4"><p className="text-xs text-brand-ink">Valor do plano</p><p className="mt-1 text-xl font-black">{money(sub.price_cents)}</p><p className="text-xs">{period(sub.cycle_months)}</p></div></div><dl className="grid grid-cols-2 gap-4 text-sm"><div><dt className="text-muted">Adesão</dt><dd className="font-bold">{date(sub.created_at)}</dd></div><div><dt className="text-muted">Início</dt><dd className="font-bold">{date(sub.period_start)}</dd></div><div><dt className="text-muted">Fim do período</dt><dd className="font-bold">{date(sub.period_end)}</dd></div><div><dt className="text-muted">Próximo pagamento</dt><dd className="font-bold">{date(sub.next_payment_date)}</dd></div><div><dt className="text-muted">Último pagamento</dt><dd className="font-bold">{date(sub.last_payment_at)}</dd></div><div><dt className="text-muted">Forma de pagamento</dt><dd className="font-bold">{sub.billing_type === "CREDIT_CARD" ? "Cartão de crédito" : sub.billing_type === "BOLETO" ? "Boleto" : "Pix"}</dd></div></dl><div><h4 className="mb-2 font-bold">Seus benefícios</h4><Benefits items={sub.benefits || []} active={["active", "cancel_at_period_end"].includes(sub.status)} /></div>{sub.cancel_at_period_end && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">O acesso continua até o fim do período.</p>}{sub.status === "pending" && <button type="button" disabled={busy} onClick={() => void showPayment(sub.id)} className={`${primaryClass} w-full`}>Ver pagamento</button>}{["active", "cancel_at_period_end"].includes(sub.status) && Number(sub.credit_balance) > 0 && <Link href={`/${encodeURIComponent(initialSlug)}`} className={`${primaryClass} w-full`}>Agendar usando meus créditos <ArrowRight className="h-4 w-4" /></Link>}<ClubDigitalCard subscriptionId={sub.id} status={sub.status} />{["active", "grace", "cancel_at_period_end"].includes(sub.status) && <details className="rounded-2xl border border-line bg-slate-50 p-4"><summary className="cursor-pointer font-bold">Gerenciar esta assinatura</summary><div className="mt-4 space-y-5">{sub.pending_plan_name && <div className="rounded-xl bg-amber-50 p-3"><p className="text-sm text-amber-950">Troca agendada: <strong>{sub.pending_plan_name}</strong> por {money(Number(sub.pending_price_cents || 0))} {period(Number(sub.pending_cycle_months || 1))}. O plano atual segue ativo até a próxima cobrança.</p><button type="button" disabled={busy} className="mt-2 text-sm font-bold text-brand-ink underline" onClick={() => void manageSubscription(sub.id, { action: "undo-plan-change" }, "Troca de plano desfeita.")}>Desfazer troca</button></div>}{!sub.cancel_at_period_end && !sub.pending_plan_name && <><div><label className="text-sm font-bold">Trocar plano<select value={planChangeTargets[sub.id] || ""} onChange={event => setPlanChangeTargets(old => ({ ...old, [sub.id]: event.target.value }))} className={fieldClass}><option value="">Manter {sub.plan_name}</option>{plans.filter(plan => plan.id !== sub.plan_id).map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {money(plan.price_cents)} {period(plan.cycle_months)}</option>)}</select></label>{planChangeTargets[sub.id] && (() => { const target = plans.find(plan => plan.id === planChangeTargets[sub.id]); return target ? <p className="mt-2 text-sm text-muted">Troca de <strong>{money(sub.price_cents)} {period(sub.cycle_months)}</strong> para <strong>{money(target.price_cents)} {period(target.cycle_months)}</strong>. O novo valor será usado nas próximas cobranças após a confirmação.</p> : null; })()}<button type="button" disabled={busy || !planChangeTargets[sub.id]} className={`${outlineClass} mt-3`} onClick={() => { const target = plans.find(plan => plan.id === planChangeTargets[sub.id]); if (target && window.confirm(`Trocar para ${target.name} por ${money(target.price_cents)} ${period(target.cycle_months)}? O novo valor será usado nas próximas cobranças.`)) void manageSubscription(sub.id, { action: "change-plan", planId: target.id }, "Troca agendada para a próxima cobrança."); }}>Confirmar troca de plano</button></div><div className="border-t border-line pt-4"><label className="text-sm font-bold">Forma de pagamento<select value={paymentTargets[sub.id] || sub.billing_type || "PIX"} onChange={event => setPaymentTargets(old => ({ ...old, [sub.id]: event.target.value }))} className={fieldClass}><option value="PIX">Pix</option><option value="BOLETO">Boleto</option>{sub.billing_type === "CREDIT_CARD" && <option value="CREDIT_CARD">Cartão de crédito (atual)</option>}</select></label>{sub.payment_provider === "asaas" ? <button type="button" disabled={busy || (paymentTargets[sub.id] || sub.billing_type) === sub.billing_type || (paymentTargets[sub.id] || sub.billing_type) === "CREDIT_CARD"} className={`${outlineClass} mt-3`} onClick={() => void manageSubscription(sub.id, { action: "change-payment", billingType: paymentTargets[sub.id] || sub.billing_type }, "Forma de pagamento atualizada.")}>Salvar forma de pagamento</button> : <p className="mt-2 text-xs text-muted">A troca de cartão é feita pelo Mercado Pago; a troca de cartão ainda não está disponível nesta página.</p>}</div></>}{sub.cancel_at_period_end ? <div className="border-t border-line pt-4"><p className="text-sm text-muted">Seu acesso permanece até {date(sub.period_end)}.</p><button type="button" disabled={busy} className={primaryClass} onClick={() => void manageSubscription(sub.id, { action: "reactivate" }, "Cancelamento desfeito. Sua assinatura segue ativa.")}>Reativar assinatura</button></div> : <div className="border-t border-line pt-4"><button type="button" disabled={busy} className="text-sm font-bold text-red-800 underline" onClick={() => { if (window.confirm(`Interromper as próximas cobranças? O acesso continua até ${date(sub.period_end)}. Cobranças que já foram geradas ainda podem ser devidas.`)) void manageSubscription(sub.id, { action: "cancel" }, "Cancelamento agendado. Seu acesso continua até o fim do período."); }}>Cancelar assinatura</button></div>}</div></details>}</article>)}</div> : <p className="mt-4 rounded-2xl border border-line p-5 text-sm text-muted">Você ainda não tem uma assinatura aqui. Escolha um plano abaixo.</p>}
          </section>}
          {authenticated && <section id="agendamentos" className="scroll-mt-24"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-extrabold">Agendamentos com seu clube</h2><p className="mt-1 text-sm text-muted">Você pode remarcar ou cancelar atendimentos confirmados que usaram créditos.</p></div><Link href={`/${encodeURIComponent(initialSlug)}`} className={outlineClass}>Novo agendamento</Link></div>{appointments.length ? <div className="mt-4 grid gap-3">{appointments.map(appointment => <article key={appointment.id} className="rounded-2xl border border-line bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-extrabold">{appointment.service_name}</h3><p className="mt-1 text-sm text-muted">{new Date(appointment.start_at).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "short" })} · {appointment.professional_name}</p><p className="mt-1 text-xs text-muted">{appointment.status === "confirmed" ? "Confirmado" : appointment.status === "cancelled" ? "Cancelado" : appointment.status === "completed" ? "Concluído" : appointment.status === "no_show" ? "Falta registrada" : "Situação indisponível"}</p></div>{appointment.status === "confirmed" && <div className="flex flex-wrap gap-2"><button type="button" className={outlineClass} disabled={busy} onClick={() => { setRescheduleId(rescheduleId === appointment.id ? "" : appointment.id); setRescheduleValue(""); }}>Remarcar</button><button type="button" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-red-200 px-4 py-2 text-sm font-bold text-red-800 hover:bg-red-50" disabled={busy} onClick={() => void manageAppointment(appointment, "cancel")}>Cancelar</button></div>}</div>{rescheduleId === appointment.id && <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4"><label className="text-sm font-bold">Novo dia e horário<input type="datetime-local" value={rescheduleValue} onChange={event => setRescheduleValue(event.target.value)} min={new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0,16)} className={fieldClass}/></label><button type="button" disabled={busy || !rescheduleValue} className={primaryClass} onClick={() => void manageAppointment(appointment, "reschedule")}>Confirmar novo horário</button><p className="basis-full text-xs text-muted">O horário será confirmado se ainda estiver disponível e dentro das regras do estabelecimento.</p></div>}</article>)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-line p-5 text-sm text-muted">Não encontramos agendamentos com créditos do clube nesta conta. Seus próximos atendimentos aparecerão aqui.</div>}</section>}
          {establishmentAddress?.street && <section aria-label="Endereço do estabelecimento" className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><span className="rounded-2xl bg-brand-soft p-3 text-brand-ink"><MapPin className="h-5 w-5" /></span><div className="min-w-0 flex-1"><h2 className="font-extrabold">Onde estamos</h2><p className="mt-1 text-sm leading-6 text-muted">{[establishmentAddress.street, establishmentAddress.number, establishmentAddress.complement, establishmentAddress.neighborhood, [establishmentAddress.city, establishmentAddress.state].filter(Boolean).join(" - ")].filter(Boolean).join(", ")}</p>{establishmentAddress.latitude != null && establishmentAddress.longitude != null && <div className="mt-3 flex flex-wrap items-center gap-3"><a className="text-sm font-bold text-brand-ink underline" href={`https://www.google.com/maps/dir/?api=1&destination=${establishmentAddress.latitude},${establishmentAddress.longitude}`} target="_blank" rel="noreferrer">Como chegar</a>{currentLocation && <span className="text-sm font-semibold text-muted">Aproximadamente {formatDistance(distanceKm(currentLocation, { latitude: Number(establishmentAddress.latitude), longitude: Number(establishmentAddress.longitude) }))} de você</span>}</div>}</div>{establishmentAddress.latitude != null && establishmentAddress.longitude != null && <button type="button" onClick={requestCustomerLocation} aria-label="Calcular distância" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-brand-ink" title="Calcular distância"><LocateFixed className="h-5 w-5" /></button>}</div>{locationMessage && <p role="status" className="mt-3 text-xs text-muted">{locationMessage}</p>}</section>}
          <section id="planos" className="scroll-mt-24"><h2 className="text-2xl font-extrabold">Planos disponíveis</h2>{plans.length > 0 && !paymentsEnabled && <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><strong>Cobrança não configurada.</strong> Os clubes estão visíveis para consulta, mas ainda não é possível iniciar uma assinatura ou fazer pagamentos online.</p>}{plans.length ? <div className="mt-5 grid items-stretch gap-4 lg:grid-cols-2">{plans.map(plan => <PlanCard key={plan.id} plan={plan} selected={plan.slug === planSlug} subscribed={authenticated && subscribedPlanIds.has(plan.id)} authenticated={authenticated} paymentsEnabled={paymentsEnabled} onChoose={() => choosePlan(plan)} />)}</div> : <div className="mt-4 rounded-3xl border border-dashed border-brand/30 bg-brand-soft/30 p-6"><div className="mx-auto max-w-lg text-center"><h3 className="text-lg font-extrabold text-ink">Ainda não há clubes publicados</h3><p className="mt-2 text-sm leading-6 text-muted">O estabelecimento precisa configurar os benefícios e publicar o plano para ele ficar disponível aos clientes.</p></div></div>}</section>
          {authenticated && <section id="ajuda-clube" className="scroll-mt-24 rounded-2xl border border-brand/20 bg-brand-soft/40 p-5"><h2 className="font-extrabold">Como usar seu clube</h2><ol className="mt-3 grid gap-3 text-sm text-ink sm:grid-cols-3"><li><strong>1. Confira seus créditos.</strong><span className="mt-1 block text-muted">Cada benefício mostra o saldo disponível e as regras de uso.</span></li><li><strong>2. Agende um serviço.</strong><span className="mt-1 block text-muted">Escolha um horário e identifique sua assinatura no agendamento.</span></li><li><strong>3. Apresente sua carteirinha.</strong><span className="mt-1 block text-muted">O estabelecimento confirma o benefício no atendimento.</span></li></ol></section>}
        </>}

        {!accountOnly && !initialSlug && <section id="explorar" aria-labelledby="search-title" className="scroll-mt-24 mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 id="search-title" className="text-3xl font-black tracking-tight sm:text-4xl">Descubra clubes perto de você</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Negócios locais, benefícios de verdade e planos para diferentes rotinas.</p></div><p className="shrink-0 text-sm font-semibold text-muted">{searching ? "Buscando…" : `${catalogTotal} ${catalogTotal === 1 ? "clube disponível" : "clubes disponíveis"}`}</p></div>
          <div className="mt-7 flex flex-col gap-3 rounded-2xl border border-line bg-white p-2 shadow-[0_8px_30px_rgba(20,70,58,.06)] sm:flex-row sm:items-center">
            <label className="sr-only" htmlFor="club-search">Buscar estabelecimento ou clube</label>
            <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" /><input id="club-search" type="search" value={search} onChange={event => { setSearch(event.target.value); setCatalogPage(1); }} placeholder="Busque por nome, bairro ou tipo de negócio…" className="h-12 w-full rounded-xl bg-transparent pl-12 pr-4 text-base text-ink outline-none placeholder:text-muted/70 focus:ring-2 focus:ring-brand/20" /></div>
            <button type="button" onClick={requestCustomerLocation} className="inline-flex min-h-12 items-center justify-center gap-2 border-t border-line px-4 text-sm font-semibold text-ink transition hover:text-brand-ink sm:border-l sm:border-t-0"><LocateFixed className="h-4 w-4 text-brand-ink" />{currentLocation ? "Atualizar localização" : "Usar minha localização"}</button>
          </div>
          {locationMessage && <p role="status" className="mt-2 text-xs text-muted">{locationMessage}</p>}
          <div className="mt-5 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="Filtrar clubes por categoria">
            <button type="button" onClick={() => { setCategory(""); setCatalogPage(1); }} className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-bold transition ${!category ? "border-brand/15 bg-brand-soft text-brand-ink" : "border-line bg-white text-ink hover:border-brand/30"}`} aria-pressed={!category}>Todas</button>
            {CLUB_CATEGORIES.map(item => <button key={item} type="button" onClick={() => { setCategory(item); setCatalogPage(1); }} className={`min-h-10 shrink-0 rounded-full border px-4 text-sm font-bold transition ${category === item ? "border-brand/15 bg-brand-soft text-brand-ink" : "border-line bg-white text-ink hover:border-brand/30"}`} aria-pressed={category === item}>{CLUB_CATEGORY_LABELS[item]}</button>)}
          </div>
          {searching && <div role="status" aria-label="Buscando clubes" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0,1,2].map(i => <div key={i} className="h-64 animate-pulse rounded-3xl bg-slate-100" />)}</div>}
          {!searching && searchError && <div role="alert" className="mt-6 flex flex-col items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">{searchError}<button type="button" onClick={() => setCatalogRetry(value => value + 1)} className={outlineClass}>Tentar novamente</button></div>}
          {!searching && !searchError && <><div className="mt-7 grid items-stretch gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{establishments.length ? displayedEstablishments.map(item => <Link key={item.slug} href={`/${encodeURIComponent(item.slug)}/clubes`} className="group flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-white transition duration-300 hover:-translate-y-1 hover:border-brand/30 hover:shadow-[0_18px_44px_rgba(20,70,58,.10)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><div className="relative flex h-52 items-center justify-center overflow-hidden bg-[#f1f8f5]"><Image src={categoryArtwork[item.category] || "/illustrations/clubes/planos.svg"} alt="" width={320} height={240} className="h-full w-full object-contain p-5 transition-transform duration-500 group-hover:scale-105" /><span className="absolute bottom-3 left-3 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold text-brand-ink shadow-sm">{CLUB_CATEGORY_LABELS[item.category] || "Outros"}</span>{!category && (item.categories?.length || 0) > 1 && <span className="absolute right-3 top-3 rounded-full bg-ink/75 px-2.5 py-1 text-[10px] font-bold text-white">+{(item.categories?.length || 1) - 1}</span>}</div><div className="flex flex-1 flex-col p-5"><strong className="text-lg font-extrabold leading-snug text-ink">{item.name}</strong>{(item.address_city || item.address_street) && <span className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted"><MapPin className="h-3.5 w-3.5 shrink-0 text-brand-ink" />{[item.address_neighborhood, [item.address_city, item.address_state].filter(Boolean).join(" - ")].filter(Boolean).join(", ")}</span>}{currentLocation && item.address_latitude != null && item.address_longitude != null && <span className="mt-1 text-xs font-bold text-brand-ink">A aproximadamente {formatDistance(distanceKm(currentLocation, { latitude: Number(item.address_latitude), longitude: Number(item.address_longitude) }))} de você</span>}<span className="mt-2 text-sm text-muted">{item.plan_count} {item.plan_count === 1 ? "plano publicado" : "planos publicados"}</span><div className="mt-auto flex items-end justify-between gap-2 border-t border-line pt-4 mt-5"><span><span className="block text-xs text-muted">Planos a partir de</span><span className="text-lg font-extrabold text-brand-ink">{money(item.starting_price_cents)}<span className="ml-1 text-xs font-medium text-muted">/ mês</span></span></span><span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-full border border-line text-brand-ink transition group-hover:border-brand group-hover:bg-brand group-hover:text-white"><ArrowRight className="h-4 w-4" /></span></div>{!item.payments_enabled && <span className="mt-3 text-xs font-semibold text-amber-800">Visível · assinatura online indisponível</span>}</div></Link>) : <div className="rounded-3xl border border-dashed border-brand/30 bg-brand-soft/30 p-8 sm:col-span-2 lg:col-span-3"><div className="mx-auto max-w-lg text-center"><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-white text-brand-ink shadow-sm"><Store className="h-6 w-6" /></span><h3 className="mt-4 text-lg font-extrabold text-ink">{search || category ? "Nenhum clube encontrado" : "Ainda não há clubes publicados"}</h3><p className="mt-2 text-sm leading-6 text-muted">{search || category ? "Tente outro nome ou categoria, ou limpe os filtros. A busca mostra apenas clubes publicados; rascunhos ficam visíveis somente no painel do estabelecimento." : "Os clubes aparecem aqui depois que o estabelecimento configura os benefícios e publica o plano. Rascunhos não são exibidos na busca pública."}</p>{(search || category) && <button type="button" onClick={() => { setSearch(""); setCategory(""); setCatalogPage(1); }} className={`${outlineClass} mt-4`}>Limpar busca e filtros</button>}</div></div>}</div>
          {catalogTotal > 12 && <nav aria-label="Paginação de clubes" className="mt-5 flex items-center justify-between gap-3"><button type="button" disabled={catalogPage === 1} onClick={() => setCatalogPage(page => page - 1)} className={outlineClass}>Anterior</button><span className="text-sm text-muted">Página {catalogPage} de {Math.ceil(catalogTotal / 12)}</span><button type="button" disabled={catalogPage * 12 >= catalogTotal} onClick={() => setCatalogPage(page => page + 1)} className={outlineClass}>Próxima</button></nav>}</>}
        </section>}
        {!accountOnly && !initialSlug && !loading && !authenticated && <section id="acesso" ref={formRef} className="scroll-mt-24 mx-auto mb-12 max-w-2xl rounded-3xl border border-line bg-[#E8F8F3] p-6 sm:p-8">
          <div className="mb-5 text-center"><h2 className="text-2xl font-extrabold text-ink">Acompanhe seus clubes em um só lugar</h2><p className="mt-2 text-sm leading-6 text-muted">Entre para consultar assinaturas, créditos e benefícios.</p></div>
          <div className="grid grid-cols-2 border-b border-line text-sm font-bold"><button type="button" aria-pressed={mode === "enter"} onClick={() => setMode("enter")} className={`min-h-12 border-b-2 ${mode === "enter" ? "border-brand text-brand-ink" : "border-transparent text-ink"}`}>Entrar</button><button type="button" aria-pressed={mode === "join"} onClick={() => setMode("join")} className={`min-h-12 border-b-2 ${mode === "join" ? "border-brand text-brand-ink" : "border-transparent text-ink"}`}>Criar conta</button></div>
          <form onSubmit={access} className="mt-5 space-y-4">{mode === "join" && <label className="block text-sm font-bold">Nome completo<input required minLength={2} autoComplete="name" value={name} onChange={event => setName(event.target.value)} className={fieldClass} /></label>}<label className="block text-sm font-bold">CPF<input required inputMode="numeric" autoComplete="off" value={cpf} onChange={event => setCpf(event.target.value)} placeholder="000.000.000-00" className={fieldClass} /></label>{mode === "join" && <label className="block text-sm font-bold">WhatsApp com DDD<input required type="tel" autoComplete="tel" value={whatsapp} onChange={event => setWhatsapp(event.target.value)} placeholder="(11) 99999-9999" className={fieldClass} /></label>}<label className="block text-sm font-bold">Senha<input required type="password" autoComplete={mode === "join" ? "new-password" : "current-password"} minLength={mode === "join" ? 10 : undefined} value={password} onChange={event => setPassword(event.target.value)} placeholder={mode === "join" ? "Pelo menos 10 caracteres" : "Digite sua senha"} className={fieldClass} /></label>{mode === "join" && <label className="flex items-start gap-3 text-sm leading-6 text-ink"><input required type="checkbox" checked={legalAccepted} onChange={event => setLegalAccepted(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-brand" /><span>Li e aceito os <Link href="/legal?origem=clubes#termos" target="_blank" className="font-bold text-brand-ink underline">Termos de Uso</Link> e a <Link href="/legal?origem=clubes#privacidade" target="_blank" className="font-bold text-brand-ink underline">Política de Privacidade</Link>.</span></label>}<button disabled={busy || (mode === "join" && !legalAccepted)} className={`${primaryClass} w-full`}>{busy ? "Aguarde…" : mode === "join" ? "Criar minha conta" : "Entrar"}<ArrowRight className="h-4 w-4" /></button></form>
          {recoveryForm}
        </section>}
        {!loading && authenticated && !mustChangePassword && initialSlug && paymentsEnabled && selectedPlan && !subscribedPlanIds.has(selectedPlan.id) && <section id="contratar" ref={formRef} className="scroll-mt-24 rounded-3xl border border-brand bg-white p-5 shadow-lg shadow-brand/10 sm:p-8"><div className="mx-auto max-w-xl"><span className="rounded-full bg-brand-soft px-3 py-1.5 text-xs font-extrabold text-brand-ink">Quase lá</span><h2 className="mt-4 text-2xl font-extrabold">Participar de {selectedPlan.name}</h2><p className="mt-2 text-sm leading-6 text-muted">{money(selectedPlan.price_cents)} {period(selectedPlan.cycle_months)}. Seus benefícios começam após a confirmação do pagamento.</p><form onSubmit={subscribe} className="mt-6 space-y-4">{accountType === "legacy" && <label className="block text-sm font-bold">CPF ou CNPJ para cobrança<input required inputMode="numeric" value={cpf} onChange={event => setCpf(event.target.value)} className={fieldClass} /></label>}<label className="block text-sm font-bold">Forma de pagamento<select value={billingType} onChange={event => setBillingType(event.target.value as typeof billingType)} className={fieldClass}><option value="CREDIT_CARD">Cartão de crédito recorrente</option><option value="PIX">Pix</option><option value="BOLETO">Boleto</option></select></label><label className="flex items-start gap-3 text-sm text-ink"><input required type="checkbox" checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)} className="mt-1 h-5 w-5 accent-brand" /><span>Concordo com a contratação e com a cobrança recorrente deste clube.</span></label><button disabled={busy} className={`${primaryClass} w-full`}>{busy ? "Aguarde…" : "Confirmar assinatura"}<ArrowRight className="h-4 w-4" /></button></form></div></section>}
        <p className="text-center text-xs text-muted">O QR Code da carteirinha é pessoal, temporário e deve ser gerado dentro da sua conta.</p>
      </div>
    </main>
    <Footer variant="club" />
  </div>;
}
