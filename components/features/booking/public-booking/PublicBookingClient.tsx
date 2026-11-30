"use client";

import { HoldTimerModal } from "@/components/features/booking/hold-timer-modal";
import { ClubBenefitSelector, type ClubBenefitChoice } from "@/components/features/booking/club-benefit-selector";
import { ProfessionalSelector } from "@/components/features/booking/professional-selector";
import { SlotPicker } from "@/components/features/booking/slot-picker";
import { TurnstileChallenge } from "@/components/features/auth/turnstile-challenge";
import { Modal } from "@/components/ui/modal";
import { hexToRgb, readableTextOnColor, THEME_PRESETS } from "@/lib/themes";
import { Professional, Service, TimeSlot } from "@/lib/types";
import { formatBRL, formatPhone } from "@/lib/utils";
import { bookingCalendarIcs, bookingCalendarLinks, publicAddressDetails } from "@/lib/public-booking-calendar";
import { businessStatusToday, normalizeServiceSearch, readApiResponse, SERVICES_PER_PAGE, whatsappUrlFor } from "./utils";
import { usePublicBookingData } from "./usePublicBookingData";
import { AlertCircle, CalendarCheck, Check, MessageCircle, Phone, Shield, MapPin, Clock, ChevronLeft, ChevronRight, ChevronDown, CircleCheck, ArrowRight, Search, Info } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export default function PublicBookingClient({ slug }: { slug: string }) {
  const router = useRouter();

  const [expandedGalleryIndex, setExpandedGalleryIndex] = useState<number | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const galleryTrackRef = useRef<HTMLDivElement>(null);

  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [selectedProfId, setSelectedProfId] = useState<string>("any");
  const [bookingStep, setBookingStep] = useState<0 | 1 | 2>(0);
  const {
    loading,
    catalogError,
    catalogErrorCode,
    blockedTenant,
    tenant,
    publicSettings,
    services,
    selectedCategory,
    setSelectedCategory,
    serviceSearch,
    setServiceSearch,
    visibleServiceCount,
    setVisibleServiceCount,
    expandedServiceId,
    setExpandedServiceId,
    professionals,
    businessHours,
    gallery,
    selectedDate,
    setSelectedDate,
    slotsLoading,
    slotsError,
    setSlotsError,
    nextLoading,
    availableSlots,
    findNextAvailable,
    markTenantUnavailable,
    reloadCatalog,
  } = usePublicBookingData({
    slug,
    selectedService,
    selectedProfessionalId: selectedProfId,
    resetSelectedService: setSelectedService,
  });

  const [activeHold, setActiveHold] = useState<any>(null);
  const [pendingSlot, setPendingSlot] = useState<TimeSlot | null>(null);
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number>(300);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reservingSlot, setReservingSlot] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  // A chave de idempotência precisa sobreviver a retries de rede/Cloudflare.
  // Gerá-la no submit com Date.now() fazia um mesmo clique poder virar duas operações distintas.
  const [bookingIdempotencyKey, setBookingIdempotencyKey] = useState("");

  const changeService = (service: Service) => {
    setSelectedService(service);
    setSelectedProfId("any");
    setPendingSlot(null);
    setClubBenefit(null);
    setBookingStep(1);
  };

  const changeProfessional = (professionalId: string, advance = false) => {
    setSelectedProfId(professionalId);
    setPendingSlot(null);
    setClubBenefit(null);
    if (advance) setBookingStep(2);
  };

  useEffect(() => {
    const sectionId = ["booking-service-section", "booking-professional-section", "booking-slot-section"][bookingStep];
    const section = document.getElementById(sectionId);
    if (!section) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    section.scrollIntoView({ behavior, block: "start" });
    (section.querySelector<HTMLElement>("h2") || section).focus({ preventScroll: true });
  }, [bookingStep]);

  const [clubBenefit, setClubBenefit] = useState<ClubBenefitChoice | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [consentMessages, setConsentMessages] = useState(true);
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [reminderOffsetMinutes, setReminderOffsetMinutes] = useState<30 | 60 | 120 | 1440>(60);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/clubes/portal/conta/me", { cache: "no-store", signal: controller.signal })
      .then(async (response) => response.ok ? response.json() : null)
      .then((account) => {
        if (!account?.authenticated || controller.signal.aborted) return;
        setCustomerName((current) => current || String(account.name || "").slice(0, 120));
        setCustomerPhone((current) => current || String(account.whatsapp || ""));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const [completedBooking, setCompletedBooking] = useState<any>(null);
  useEffect(() => {
    if (!activeHold) return;

    const timer = setInterval(() => {
      setHoldSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setActiveHold(null);
          setBookingIdempotencyKey("");
      setClubBenefit(null);
          setIsModalOpen(false);
          setErrorMessage("O prazo para preencher os dados terminou. Escolha outro horário para reservar novamente.");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [activeHold]);

  const handleSlotClick = (slot: TimeSlot) => {
    // O primeiro clique é apenas uma seleção. Nenhum hold é criado aqui.
    // Se já existe um hold ativo, o modal de hold bloqueia a interação com os horários.
    if (activeHold || reservingSlot) return;
    setErrorMessage("");
    setPendingSlot(slot);
  };

  const handleConfirmSlot = async () => {
    const slot = pendingSlot;
    if (!selectedService) return;
    if (!slot) return;
    setErrorMessage("");
    setReservingSlot(true);

    try {
      const res = await fetch(`/api/public/${slug}/hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professionalId: slot.professionalId,
          serviceId: selectedService.id,
          startAt: slot.startAt,
          serviceVersion: selectedService.version,
          turnstileToken: turnstileToken || undefined,
        }),
      });

      const data = await readApiResponse<any>(res);
      if (res.status === 402) {
        markTenantUnavailable(data.tenant || tenant, data.error || "Esta agenda está temporariamente indisponível.");
        return;
      }
      if (!res.ok) {
        if (data.code === "CAPTCHA_REQUIRED" && data.turnstileSiteKey) {
          setTurnstileSiteKey(data.turnstileSiteKey);
        }
        setErrorMessage(data.error || "Não foi possível segurar este horário.");
        return;
      }

      setTurnstileToken("");
      setTurnstileSiteKey(null);
      setPendingSlot(null);

      setActiveHold({
        ...data.appointment,
        slotTime: slot.time,
        professionalName: slot.professionalName,
      });
      setHoldSecondsLeft(300);
      setBookingIdempotencyKey(`book-${data.holdId}`);
      setIsModalOpen(true);
    } catch (err: any) {
      setErrorMessage(err.message || "Erro ao segurar horário.");
    } finally {
      setReservingSlot(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold) return;
    try {
      const res = await fetch(`/api/public/${slug}/hold`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ holdId: activeHold.id }),
      });
      const data = await readApiResponse<any>(res);
      if (!res.ok) throw new Error(data.error || "Não foi possível liberar o horário.");
      setIsModalOpen(false);
      setActiveHold(null);
      setBookingIdempotencyKey("");
      setErrorMessage("Horário liberado. Você pode escolher outro sem esperar.");
    } catch (err: any) {
      setErrorMessage(err.message || "Não foi possível liberar o horário. Ele será liberado automaticamente ao expirar.");
    }
  };

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
  }, []);

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHold) return;

    setConfirming(true);
    setErrorMessage("");

    try {
      const idempotencyKey = bookingIdempotencyKey || `book-${activeHold.id}`;
      const res = await fetch(`/api/public/${slug}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdId: activeHold.id,
          customerName,
          customerPhone,
          customerEmail,
          consentMessages,
          reminderEnabled,
          reminderOffsetMinutes,
          idempotencyKey,
          ...(clubBenefit ? { clubBenefit: { subscriptionId: clubBenefit.subscriptionId, benefitId: clubBenefit.benefitId } } : {}),
        }),
      });

      const data = await readApiResponse<any>(res);
      if (res.status === 402) {
        markTenantUnavailable(data.tenant || tenant, data.error || "Esta agenda está temporariamente indisponível.");
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || "Erro ao confirmar agendamento.");
      }

      setCompletedBooking(data.appointment);
      setIsModalOpen(false);
      setActiveHold(null);
      setBookingIdempotencyKey("");
    } catch (err: any) {
      setErrorMessage(err.message);
    } finally {
      setConfirming(false);
    }
  };

  const selectedTheme = THEME_PRESETS.find((item) => item.id === tenant?.theme_preset) || THEME_PRESETS[0];
  const primaryColor = tenant?.primary_color || (tenant?.theme_preset && tenant.theme_preset !== "default-green" ? selectedTheme.primaryColor : "#0DB88D");
  const primaryHover = tenant?.theme_preset && tenant.theme_preset !== "default-green" ? selectedTheme.hoverColor : "#087F66";
  const primaryText = readableTextOnColor(primaryColor);
  const primaryRgb = hexToRgb(primaryColor) || "16, 182, 143";
  const publicThemeStyle = {
    ["--brand" as any]: primaryColor,
    ["--brand-dark" as any]: primaryHover,
    ["--brand-ink" as any]: tenant?.theme_preset && tenant.theme_preset !== "default-green" ? selectedTheme.textColor : "#087F66",
    ["--brand-soft" as any]: `rgba(${primaryRgb}, 0.12)`,
    ["--primary-color" as any]: primaryColor,
    ["--primary-hover" as any]: primaryHover,
    ["--primary-text" as any]: primaryText,
    ["--primary-rgb" as any]: primaryRgb,
    ["--shadow-brand" as any]: `0 6px 16px rgba(${primaryRgb}, 0.18)`,
    ["--shadow-brand-lg" as any]: `0 14px 30px rgba(${primaryRgb}, 0.22)`,
  } as React.CSSProperties;
  const categories = ["Todos", ...Array.from(new Set(services.map((service) => (service as Service & { category?: string }).category?.trim()).filter((category): category is string => Boolean(category))))];
  const normalizedSearch = normalizeServiceSearch(serviceSearch);
  const filteredServices = services.filter((service) => {
    if (selectedCategory !== "Todos" && (service as Service & { category?: string }).category?.trim() !== selectedCategory) return false;
    return !normalizedSearch || normalizeServiceSearch(`${service.name} ${service.description || ""}`).includes(normalizedSearch);
  });
  const visibleServices = filteredServices.slice(0, visibleServiceCount);
  const address = tenant ? publicAddressDetails(tenant.address) : null;
  const todayStatus = tenant ? businessStatusToday(businessHours, tenant.timezone || "America/Sao_Paulo") : null;

  if (loading) {
    return (
      <div role="status" aria-label="Carregando agenda" className="min-h-screen bg-canvas flex items-center justify-center">
        <div
          className="animate-spin rounded-full h-8 w-8 border-t-2"
          style={{ borderColor: primaryColor }}
        />
      </div>
    );
  }

  if (catalogError || !tenant) {
    if (catalogErrorCode === "402") {
      const phone = blockedTenant?.contactPhone || "";
      const whatsappUrl = whatsappUrlFor(phone);
      return (
        <div className="min-h-screen bg-white text-ink">
          <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-5 py-8 sm:px-8 lg:px-10">
            <header><Link href={`/${encodeURIComponent(slug)}`} className="inline-flex items-center gap-2.5" aria-label="Voltar para a agenda do estabelecimento"><img src="/brand/leaf-logo.svg" alt="" aria-hidden="true" className="h-9 w-9 object-contain" /><span className="text-[19px] font-extrabold tracking-tight">Folha<span className="text-brand">Agenda</span></span></Link></header>
            <section className="flex flex-1 flex-col items-center justify-center py-8 text-center">
              <div className="w-full max-w-3xl"><img src="/images/folhaagenda-402.png" alt="Ilustração de uma conta com problema de pagamento" width={1536} height={1024} className="mx-auto h-auto w-full object-contain" /></div>
              <div className="-mt-4 max-w-xl sm:-mt-10">
                <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand">Agenda indisponível</p>
                <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-ink">Esta agenda está temporariamente indisponível.</h1>
                <p className="mt-4 text-sm leading-6 text-muted">O estabelecimento precisa regularizar o plano antes de aceitar novos agendamentos.</p>
                {blockedTenant?.establishmentName && <p className="mt-2 text-sm font-bold text-ink">{blockedTenant.establishmentName}</p>}
                {phone && <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><a href={`tel:${phone}`} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-bold text-ink hover:bg-slate-50"><Phone className="h-4 w-4" /> Ligar</a>{whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-white hover:bg-brand-dark"><MessageCircle className="h-4 w-4" /> Falar pelo WhatsApp</a>}</div>}
              </div>
            </section>
          </div>
        </div>
      );
    }
    return (
      <div className="grid min-h-screen place-items-center bg-canvas p-5">
        <div className="w-full max-w-md rounded-2xl border border-line bg-white p-7 text-center shadow-sm">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-red-50 text-red-600"><AlertCircle className="h-6 w-6" /></div>
          <h1 className="mt-4 text-lg font-bold text-ink">Não foi possível carregar a agenda</h1>
          <p className="mt-2 text-sm leading-6 text-muted">O catálogo do estabelecimento não pôde ser carregado agora. Tente novamente em alguns instantes.</p>
          <button type="button" onClick={() => void reloadCatalog()} className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-ink px-5 text-sm font-semibold text-white transition hover:opacity-90">Tentar novamente</button>
        </div>
      </div>
    );
  }

  if (tenant && publicSettings && publicSettings.online_booking_enabled === false) {
    const phone = tenant?.contactPhone || "";
    const whatsappUrl = whatsappUrlFor(phone);
    return (
      <div className="min-h-screen bg-canvas grid place-items-center p-5">
        <div className="w-full max-w-lg rounded-3xl border border-line bg-white p-8 text-center shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand-ink"><CalendarCheck className="h-7 w-7" /></div>
          <h1 className="mt-5 text-2xl font-extrabold text-ink">Agendamento online desativado</h1>
          <p className="mt-3 text-sm leading-6 text-muted">Este estabelecimento não está aceitando novos agendamentos pela internet no momento.</p>
          {tenant?.name && <p className="mt-3 font-bold text-ink">{tenant.name}</p>}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            {phone && <a href={`tel:${phone}`} className="flex-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line text-sm font-semibold text-ink"><Phone className="h-4 w-4" /> Ligar</a>}
            {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="flex-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
          </div>
          <Link href={`/${encodeURIComponent(slug)}/meus-agendamentos`} className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line text-sm font-semibold text-brand-ink">Ver meus agendamentos</Link>
        </div>
      </div>
    );
  }

  if (completedBooking) {
    const timeZone = tenant?.timezone || "America/Sao_Paulo";
    const start = new Date(completedBooking.start_at);
    const end = new Date(completedBooking.end_at);
    const formattedDate = start.toLocaleDateString("pt-BR", { timeZone, weekday: "long", day: "2-digit", month: "long", year: "numeric" });
    const formattedStart = start.toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });
    const formattedEnd = end.toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });
    const address = publicAddressDetails(tenant?.address);
    const hasAddress = Boolean(tenant?.address && [tenant.address.street, tenant.address.city, tenant.address.latitude].some((value) => value !== null && value !== undefined && value !== ""));
    const calendarEvent = {
      id: completedBooking.id,
      service: completedBooking.service_name,
      establishment: tenant?.name || "Estabelecimento",
      professional: completedBooking.professional_name,
      startAt: completedBooking.start_at,
      endAt: completedBooking.end_at,
      address: hasAddress ? address.label : undefined,
      reminderOffsetMinutes: completedBooking.reminder_enabled ? completedBooking.reminder_offset_minutes : null,
    };
    const calendarLinks = bookingCalendarLinks(calendarEvent);
    const reviewUrl = publicSettings?.google_review_prompt_enabled === true && typeof publicSettings.google_review_url === "string"
      ? publicSettings.google_review_url : null;

    return (
      <div
        className="grid min-h-screen place-items-center bg-canvas p-5"
        style={publicThemeStyle}
      >
        <main className="w-full max-w-lg rounded-2xl border border-line bg-white p-4 text-center shadow-xl sm:rounded-3xl sm:p-7 md:p-10">
          <span
            className="mx-auto grid h-16 w-16 place-items-center rounded-full text-ink"
            style={{ backgroundColor: primaryColor, color: primaryText }}
          >
            <Check className="h-8 w-8" strokeWidth={2.5} />
          </span>
          <h1 className="mt-6 text-2xl font-bold text-ink">Agendamento confirmado!</h1>
          <div className="mt-2 text-sm text-muted">Seu horário foi reservado com sucesso.</div>

          <section aria-label="Informações do agendamento" className="mt-6 rounded-2xl bg-canvas p-4 text-left sm:p-5">
            <div className="flex flex-col gap-2 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="text-sm font-bold text-ink">
                  {completedBooking.service_name}
                </div>
                <div className="mt-1 text-xs text-muted">
                  com {completedBooking.professional_name || "Profissional"}
                </div>
              </div>
              <span className="text-sm font-bold text-ink">
                {formatBRL(completedBooking.price_cents)}
              </span>
            </div>
            <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <span className="block text-xs text-muted">Data</span>
                <span className="mt-1 block font-semibold capitalize text-ink">
                  {formattedDate}
                </span>
              </div>
              <div>
                <span className="block text-xs text-muted">Horário</span>
                <span className="mt-1 block font-semibold text-ink">{formattedStart} às {formattedEnd}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs text-muted">Estabelecimento</span>
                <span className="mt-1 block font-semibold text-ink">
                  {tenant?.name || "—"}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs text-muted">Endereço</span>
                <span className="mt-1 block break-words font-semibold text-ink">{address.label}</span>
                {address.mapUrl && <a href={address.mapUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold text-brand-ink underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><MapPin aria-hidden="true" className="h-4 w-4" />Como chegar</a>}
              </div>
            </div>
          </section>

          <div className="mt-5 flex items-center justify-center gap-2 text-xs text-muted">
            <CalendarCheck className="h-4 w-4" />
            WhatsApp informado: {formatPhone(completedBooking.customer_phone)}
          </div>

          <p className="mt-6 text-xs text-muted">
            Consulte os detalhes deste horário ou volte à agenda para ver outras opções.
          </p>

          {calendarLinks && (
            <div className="mt-6 text-left">
              <details className="group rounded-xl border border-line bg-white">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><span>Adicionar ao calendário</span><ChevronRight aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-90" /></summary>
                <div className="grid gap-1 border-t border-line p-2">
                  <a href={calendarLinks.google} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Google Agenda</a>
                  <a href={calendarLinks.outlook} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Outlook</a>
                  <button type="button" className="flex min-h-11 items-center rounded-lg px-3 text-left text-sm font-medium text-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand" onClick={() => {
                    const ics = bookingCalendarIcs(calendarEvent);
                    if (!ics) return;
                    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "agendamento-folhaagenda.ics";
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                  }}>Apple Agenda (.ics)</button>
                </div>
              </details>
              <p className="mt-2 text-xs leading-5 text-muted">Se o horário mudar ou for cancelado, atualize também o evento salvo no seu calendário.</p>
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <Link
              href={`/${slug}/meu-agendamento/${completedBooking.cancel_token}`}
              className="flex-1 inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white text-sm font-semibold text-ink transition hover:border-brand/30 hover:bg-brand-soft"
            >
              Ver detalhes e opções
            </Link>
            <button
              type="button"
              onClick={() => {
                setCompletedBooking(null);
                router.replace(`/${slug}`);
              }}
              className="flex-1 inline-flex min-h-11 items-center justify-center rounded-xl text-sm font-semibold text-ink shadow-brand transition hover:opacity-90"
              style={{ backgroundColor: primaryColor, color: primaryText }}
            >
              Voltar ao estabelecimento
            </button>
          </div>
          {reviewUrl && (
            <div className="mt-6 border-t border-line pt-5">
              <a
                href={reviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-brand px-4 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                <MapPin aria-hidden="true" className="h-4 w-4" />
                Nos avalie no Google
              </a>
            </div>
          )}
        </main>
      </div>
    );
  }

  return (
    <div
      className="public-booking min-h-screen bg-canvas"
      style={publicThemeStyle}
    >
      <div className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur sm:static sm:bg-white">
        <div className="mx-auto flex h-14 sm:h-20 max-w-6xl items-center justify-between px-4 sm:px-5">
          <div className="flex items-center gap-3">
            <img
              src="/brand/leaf-logo.svg"
              alt=""
              aria-hidden="true"
              className="h-8 w-8 shrink-0 object-contain sm:h-10 sm:w-10"
            />
            <span className="text-sm font-bold tracking-tight text-ink sm:text-base">Agendar horário</span>
          </div>
          <button type="button" onClick={() => setInfoOpen(true)} aria-label="Informações do estabelecimento" className="grid h-11 w-11 place-items-center rounded-xl text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:hidden"><Info className="h-5 w-5" /></button>
          <div className="hidden items-center gap-2 text-xs text-muted sm:flex">
            <Shield className="h-3.5 w-3.5" />
            Agendamento online seguro
          </div>
        </div>
      </div>

      <Modal isOpen={infoOpen} onClose={() => setInfoOpen(false)} maxWidth="md" title={tenant.name}>
        <div className="space-y-5 pb-3 text-sm text-ink">
          {tenant.description && <p className="leading-6 text-muted">{tenant.description}</p>}
          {address?.label && <div><h2 className="font-bold">Endereço</h2><p className="mt-1 leading-6 text-muted">{address.label}</p>{address.mapUrl && <a href={address.mapUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold text-brand-ink underline underline-offset-2"><MapPin aria-hidden="true" className="h-4 w-4" />Como chegar</a>}</div>}
          {gallery.length > 0 && <section aria-label="Fotos do estabelecimento"><h2 className="mb-2 font-bold">Fotos</h2><div className="flex gap-2 overflow-x-auto pb-2">{gallery.map((photo: any, index: number) => <img key={photo.id} src={photo.url} alt={`Foto ${index + 1} de ${tenant.name}`} width="128" height="112" loading="lazy" className="h-28 w-32 shrink-0 rounded-xl object-cover" />)}</div></section>}
          {businessHours.length > 0 && <section><h2 className="mb-2 font-bold">Horário de funcionamento</h2><ul className="space-y-1 text-xs">{businessHours.map((hours: any) => <li key={hours.day_of_week} className="flex justify-between gap-3 py-1"><span>{["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][hours.day_of_week]}</span><span className="font-semibold">{hours.is_open ? `${String(hours.open_time).slice(0, 5)}–${String(hours.close_time).slice(0, 5)}` : "Fechado"}</span></li>)}</ul></section>}
          <div className="flex flex-col gap-2 border-t border-line pt-3 font-semibold text-brand-ink"><Link href={`/${encodeURIComponent(slug)}/clubes`} className="inline-flex min-h-11 items-center">Conhecer os clubes</Link><Link href="/clubes/minha-conta#assinaturas" className="inline-flex min-h-11 items-center">Minhas assinaturas</Link></div>
        </div>
      </Modal>

      <main className="mx-auto min-w-0 max-w-[1440px] px-3 py-2 pb-32 sm:px-5 sm:py-7 sm:pb-28 md:px-7 lg:pb-10">
        <section className="mb-2 flex min-h-16 items-center gap-3 rounded-2xl bg-white px-3 py-2 shadow-sm sm:hidden">
          {tenant?.cover_url || tenant?.logo_url ? <img src={tenant.cover_url || tenant.logo_url} alt="" width="48" height="48" className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-soft text-sm font-bold text-brand-ink">{tenant.name.slice(0, 2).toUpperCase()}</span>}
          <div className="min-w-0 flex-1"><h1 className="truncate text-sm font-bold text-ink" title={tenant.name}>{tenant.name}</h1>{todayStatus && <p className="mt-0.5 truncate text-[11px] font-semibold text-brand-ink">{todayStatus}</p>}<p className="mt-0.5 truncate text-[11px] text-muted" title={address?.label || undefined}>{address?.label || tenant.description || "Agendamento online"}</p></div>
          {whatsappUrlFor(tenant?.contactPhone) && <a href={whatsappUrlFor(tenant.contactPhone)!} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${tenant.name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-brand/30 text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><MessageCircle className="h-5 w-5" /></a>}
        </section>
        <section className="relative mb-3 hidden overflow-hidden rounded-3xl border border-line bg-white shadow-sm sm:mb-5 sm:block">
          <div className="relative min-h-44 bg-brand-soft sm:h-52 lg:h-56">
            {tenant?.cover_url && <img src={tenant.cover_url} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-white via-white/95 to-white/15 sm:bg-gradient-to-r sm:from-white sm:via-white/95 sm:to-white/20" />
            <div className="relative flex min-h-44 items-end p-4 sm:h-full sm:p-6 lg:items-center lg:px-8">
              <div className="flex min-w-0 max-w-xl items-end gap-2.5 sm:gap-3 lg:items-center">
          {tenant?.logo_url ? (
            <img
              src={tenant.logo_url}
              alt={tenant.name}
              className="h-12 w-12 sm:h-20 sm:w-20 rounded-xl sm:rounded-2xl object-contain border border-line bg-white shadow-sm shrink-0"
            />
          ) : (
            <div
              className="grid h-12 w-12 sm:h-20 sm:w-20 place-items-center rounded-xl sm:rounded-2xl text-sm sm:text-lg font-black text-ink shadow-brand shrink-0"
              style={{ backgroundColor: primaryColor, color: primaryText }}
            >
              {tenant?.name?.slice(0, 2).toUpperCase() || "HM"}
            </div>
          )}
          <div>
            <h1 className="line-clamp-2 text-lg font-bold tracking-tight text-ink sm:text-2xl">{tenant?.name || "Estabelecimento"}</h1>
            <div className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted sm:mt-1 sm:text-sm sm:leading-normal">
              {tenant?.description || "Agendamento online"}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-4 text-muted sm:mt-2 sm:gap-x-3 sm:gap-y-1 sm:text-xs sm:leading-normal">
              {tenant?.address?.street && <a className="inline-flex min-h-8 items-center gap-1 hover:text-brand-ink" href={tenant.address.latitude != null && tenant.address.longitude != null ? `https://www.google.com/maps/dir/?api=1&destination=${tenant.address.latitude},${tenant.address.longitude}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([tenant.address.street, tenant.address.number, tenant.address.neighborhood, tenant.address.city, tenant.address.state].filter(Boolean).join(", "))}`} target="_blank" rel="noreferrer"><MapPin className="h-3.5 w-3.5 shrink-0" />{[tenant.address.street, tenant.address.number, tenant.address.complement, tenant.address.neighborhood, [tenant.address.city, tenant.address.state].filter(Boolean).join(" - ")].filter(Boolean).join(", ")}</a>}
              {businessHours.find((hours: any) => hours.day_of_week === new Date().getDay() && hours.is_open) && <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" />Hoje · {String(businessHours.find((hours: any) => hours.day_of_week === new Date().getDay())?.open_time || "").slice(0,5)}–{String(businessHours.find((hours: any) => hours.day_of_week === new Date().getDay())?.close_time || "").slice(0,5)}</span>}
              {whatsappUrlFor(tenant?.contactPhone) && <a href={whatsappUrlFor(tenant.contactPhone)!} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-emerald-700 px-2 font-semibold text-emerald-800 sm:min-h-9 sm:px-3"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>}
            </div>
          </div>
              </div>
            </div>
          </div>
        </section>

        <div className="mb-3 hidden flex-wrap items-center gap-x-4 gap-y-1 sm:mb-6 sm:flex sm:gap-2">
          <Link href={`/${encodeURIComponent(slug)}/clubes`} className="inline-flex min-h-9 items-center py-1 text-xs font-semibold text-brand-ink underline decoration-brand/40 underline-offset-4 hover:bg-brand-soft sm:min-h-11 sm:rounded-xl sm:border sm:px-4 sm:py-2 sm:text-sm sm:no-underline">
            Conhecer os clubes deste estabelecimento
          </Link>
          <Link href="/clubes/minha-conta#assinaturas" className="inline-flex min-h-9 items-center py-1 text-xs font-semibold text-ink underline decoration-line underline-offset-4 hover:bg-slate-50 sm:min-h-11 sm:rounded-xl sm:border sm:bg-white sm:px-4 sm:py-2 sm:text-sm sm:no-underline">
            Acessar minhas assinaturas
          </Link>
        </div>
        {(gallery.length > 0 || businessHours.length > 0) && <div className="mb-3 hidden rounded-2xl border border-line bg-white px-3 sm:mb-5 sm:block sm:px-4">
          <h2 className="py-3 text-sm font-bold text-ink">Conheça o estabelecimento</h2>
          <section className="grid min-w-0 gap-3 pb-3 sm:gap-4 sm:pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
          {gallery.length > 0 && <div className="relative min-w-0" aria-label="Fotos do estabelecimento">
            <div ref={galleryTrackRef} className="flex gap-3 overflow-x-auto scroll-smooth pb-2 snap-x snap-mandatory" tabIndex={0} aria-label="Carrossel de fotos. Deslize para o lado ou use os botões de navegação.">
              {gallery.map((image: any, index: number) => <button key={image.id} type="button" onClick={() => setExpandedGalleryIndex(index)} aria-label={`Ampliar foto ${index + 1} de ${gallery.length}`} className="h-28 w-32 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-2xl border border-line bg-slate-100 snap-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
                <img src={image.url} alt={`Foto ${index + 1} de ${tenant?.name}`} loading={index === 0 ? "eager" : "lazy"} onError={() => console.error("Falha ao carregar foto pública do estabelecimento", { imageId: image.id, status: "image-request-failed" })} className="h-full w-full object-cover" width="176" height="176" />
              </button>)}
            </div>
            {gallery.length > 1 && <div className="mt-2 flex items-center justify-between gap-3">
              <button type="button" aria-label="Mostrar fotos anteriores" onClick={() => galleryTrackRef.current?.scrollBy({ left: -220, behavior: "smooth" })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-white text-ink shadow-sm hover:bg-slate-50"><ChevronLeft className="h-5 w-5" /></button>
              <span className="text-xs text-muted">Deslize para ver as fotos · Toque para ampliar</span>
              <button type="button" aria-label="Mostrar próximas fotos" onClick={() => galleryTrackRef.current?.scrollBy({ left: 220, behavior: "smooth" })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-white text-ink shadow-sm hover:bg-slate-50"><ChevronRight className="h-5 w-5" /></button>
            </div>}
          </div>}
          {businessHours.length === 7 && <details className="rounded-xl border border-line bg-canvas px-3 py-1 sm:rounded-2xl sm:p-4">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><Clock className="h-4 w-4 text-brand-ink" />Horário de funcionamento<ChevronDown aria-hidden="true" className="ml-auto h-4 w-4 sm:hidden" /></summary>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 pb-2 text-xs sm:grid-cols-1 sm:pb-0">
              {businessHours.map((hours: any) => <li key={hours.day_of_week} className="flex justify-between gap-2 py-1"><span>{["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][hours.day_of_week]}</span><span className="text-right font-semibold">{hours.is_open ? `${String(hours.open_time).slice(0,5)}–${String(hours.close_time).slice(0,5)}` : "Fechado"}</span></li>)}
            </ul>
          </details>}
          </section>
        </div>}

        <Modal isOpen={expandedGalleryIndex !== null && gallery.length > 0} onClose={() => setExpandedGalleryIndex(null)} maxWidth="xl" title={`Fotos de ${tenant?.name || "estabelecimento"}`}>
          {expandedGalleryIndex !== null && gallery[expandedGalleryIndex] && <div className="space-y-3">
            <div className="flex items-center justify-center gap-2">
              {gallery.length > 1 && <button type="button" aria-label="Foto anterior" onClick={() => setExpandedGalleryIndex((expandedGalleryIndex - 1 + gallery.length) % gallery.length)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-ink hover:bg-slate-50"><ChevronLeft className="h-5 w-5" /></button>}
              <img src={gallery[expandedGalleryIndex].url} alt={`Foto ${expandedGalleryIndex + 1} de ${tenant?.name}`} className="max-h-[68vh] min-w-0 max-w-full rounded-xl object-contain" />
              {gallery.length > 1 && <button type="button" aria-label="Próxima foto" onClick={() => setExpandedGalleryIndex((expandedGalleryIndex + 1) % gallery.length)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line text-ink hover:bg-slate-50"><ChevronRight className="h-5 w-5" /></button>}
            </div>
            <p className="text-center text-xs text-muted">{expandedGalleryIndex + 1} de {gallery.length}</p>
          </div>}
        </Modal>

        <nav aria-label="Etapas do agendamento" className="mb-2 rounded-2xl bg-white px-3 py-2 sm:mb-5 sm:border sm:border-line sm:px-5 sm:py-3">
          <div className="flex items-center gap-3 sm:hidden"><span className="whitespace-nowrap text-xs font-semibold text-ink">Etapa {activeHold ? 4 : bookingStep + 1} de 4 · {(["Serviço", "Profissional", "Data e hora", "Confirmar"] as const)[activeHold ? 3 : bookingStep]}</span><div aria-hidden="true" className="flex flex-1 gap-1">{[0, 1, 2, 3].map((index) => <span key={index} className={`h-1.5 flex-1 rounded-full ${index <= (activeHold ? 3 : bookingStep) ? "bg-brand" : "bg-slate-200"}`} />)}</div></div>
          <ol className="hidden grid-cols-4 gap-1 text-center text-xs font-semibold sm:grid">
            {(["Serviço", "Profissional", "Data e hora", "Confirmar"] as const).map((label, index) => {
              const current = activeHold ? 3 : bookingStep;
              return <li key={label} aria-current={current === index ? "step" : undefined} className={`relative flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 ${index <= current ? "text-brand-ink" : "text-muted"}`}><span className={`grid h-7 w-7 place-items-center rounded-full text-xs ${index <= current ? "bg-brand text-[var(--primary-text)]" : "bg-slate-100 text-muted"}`}>{index < current ? <Check className="h-3.5 w-3.5" /> : index + 1}</span>{label}</li>;
            })}
          </ol>
        </nav>

        {errorMessage && (
          <div role="alert" className="mb-6 flex items-center gap-2 rounded-xl border border-danger/20 bg-red-50 p-4 text-sm text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMessage}
          </div>
        )}

        {turnstileSiteKey && (
          <div className="mb-6 rounded-xl border border-line bg-white p-4">
            <p className="mb-3 text-sm font-medium text-ink">Confirme que você é uma pessoa e escolha o horário novamente.</p>
            <TurnstileChallenge
              siteKey={turnstileSiteKey}
              action="booking_hold"
              onToken={handleTurnstileToken}
              onError={() => setTurnstileToken("")}
              onExpired={() => setTurnstileToken("")}
            />
          </div>
        )}

        <div className="grid min-w-0 gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4 sm:space-y-6">
            <div id="booking-service-section" tabIndex={-1} className="scroll-mt-36 rounded-2xl bg-white p-3 shadow-sm sm:scroll-mt-6 sm:border sm:border-line sm:p-5 md:p-6">
              {bookingStep > 0 && selectedService ? <div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3">{selectedService.image_url && <img src={selectedService.image_url} alt="" className="h-12 w-12 rounded-xl object-cover" />}<div className="min-w-0"><p className="text-xs font-semibold text-muted">Serviço escolhido</p><p className="truncate text-sm font-bold text-ink">{selectedService.name} <span className="font-normal text-muted">· {selectedService.duration_minutes} min</span></p></div></div><button type="button" onClick={() => setBookingStep(0)} className="min-h-10 shrink-0 rounded-lg px-3 text-sm font-bold text-brand-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Alterar</button></div> : <section className="space-y-4">
              <div className="space-y-4">
                <div><h2 tabIndex={-1} className="text-base font-bold tracking-tight text-ink sm:text-xl">Escolha seu serviço</h2><p className="mt-1 hidden text-sm text-muted sm:block">Veja as fotos, duração e valor antes de escolher.</p></div>
                {services.length > 5 && <>
                  <label htmlFor="booking-service-search" className="sr-only">Buscar serviços</label>
                  <div className="relative">
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                    <input id="booking-service-search" type="search" value={serviceSearch} onChange={(event) => { setServiceSearch(event.target.value); setVisibleServiceCount(SERVICES_PER_PAGE); setExpandedServiceId(null); }} placeholder="Buscar serviço" className="min-h-11 w-full rounded-xl border border-line bg-white py-2 pl-10 pr-3 text-sm text-ink placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand" />
                  </div>
                </>}
                {categories.length > 2 && <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Filtrar serviços por categoria">
                  {categories.map((category) => <button key={category} type="button" onClick={() => { setSelectedCategory(category); setVisibleServiceCount(SERVICES_PER_PAGE); setExpandedServiceId(null); }} aria-pressed={selectedCategory === category} className={`min-h-11 shrink-0 rounded-xl px-4 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${selectedCategory === category ? "bg-brand text-white" : "border border-line bg-canvas text-ink hover:border-brand/50"}`}>{category}</button>)}
                </div>}
                {services.length === 0 ? <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">Nenhum serviço disponível para agendamento no momento.</p> : <>
                  <p className="hidden text-xs text-muted sm:block" role="status" aria-live="polite">{filteredServices.length === 0 ? "Nenhum serviço encontrado." : `Mostrando ${visibleServices.length} de ${filteredServices.length} ${filteredServices.length === 1 ? "serviço" : "serviços"}.`}</p>
                  {filteredServices.length === 0 ? <p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">Tente buscar por outro nome ou escolha outra categoria.</p> : <ul aria-label="Serviços disponíveis" className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 xl:grid-cols-3">
                    {visibleServices.map((service) => {
                      const selected = selectedService?.id === service.id;
                      const expanded = expandedServiceId === service.id;
                      return <li key={service.id} className={`min-w-0 overflow-hidden rounded-xl border transition ${selected ? "border-brand bg-brand-soft" : "border-line bg-white hover:border-brand/40"}`}>
                        <div className="relative flex min-w-0 items-stretch sm:block">
                          <button id={`booking-service-option-${service.id}`} type="button" aria-pressed={selected} onClick={() => changeService(service)} className="relative flex min-h-[76px] min-w-0 flex-1 items-center gap-2.5 p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:block sm:w-full sm:p-3">
                            {service.image_url ? <img src={service.image_url} alt="" width="48" height="48" className="h-12 w-12 shrink-0 rounded-xl bg-canvas object-cover sm:mb-2 sm:h-32 sm:w-full" loading="lazy" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-soft text-[10px] text-brand-ink sm:mb-2 sm:h-32 sm:w-full sm:text-xs">Serviço</span>}
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 text-sm font-bold leading-4 text-ink sm:block sm:truncate">{service.name}</span>
                              {service.description && <span className="mt-1 hidden text-xs leading-4 text-muted sm:line-clamp-2 sm:min-h-8">{service.description}</span>}
                              <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted sm:mt-2"><span className="inline-flex items-center gap-1"><Clock aria-hidden="true" className="h-3.5 w-3.5" />{service.duration_minutes} min</span><span aria-hidden="true">·</span><span className="font-semibold text-ink">{service.public_price_cents == null ? "Consultar" : formatBRL(service.public_price_cents)}</span></span>
                            </span>
                            <span aria-hidden="true" className="absolute right-3 top-3 hidden h-5 w-5 place-items-center rounded-full border border-white bg-white/90 text-emerald-700 shadow-sm sm:grid">{selected && <CircleCheck className="h-5 w-5 fill-emerald-700 text-white" />}</span>
                          </button>
                          {service.description && <button type="button" aria-expanded={expanded} aria-controls={`booking-service-details-${service.id}`} aria-label={`${expanded ? "Ocultar" : "Ver"} detalhes de ${service.name}`} onClick={() => setExpandedServiceId(expanded ? null : service.id)} className="flex min-h-11 w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 border-l border-line text-[11px] font-semibold text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand sm:hidden">Detalhes<ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} /></button>}
                        </div>
                        {service.description && <div id={`booking-service-details-${service.id}`} hidden={!expanded} className="border-t border-line px-3 py-2 text-xs leading-5 text-muted sm:hidden">{service.description}</div>}
                      </li>;
                    })}
                  </ul>}
                  {visibleServices.length < filteredServices.length && <button type="button" onClick={() => { const nextService = filteredServices[visibleServiceCount]; setVisibleServiceCount((count) => count + SERVICES_PER_PAGE); if (nextService) requestAnimationFrame(() => document.getElementById(`booking-service-option-${nextService.id}`)?.focus()); }} className="min-h-11 w-full rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-brand-ink hover:border-brand/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Mostrar mais serviços</button>}
                </>}
              </div></section>}
            </div>

            {bookingStep >= 1 && selectedService && <div id="booking-professional-section" tabIndex={-1} className="min-w-0 rounded-2xl border border-line bg-white p-3.5 sm:p-5 md:p-6">
              {bookingStep > 1 ? <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold text-muted">Profissional</p><p className="text-sm font-bold text-ink">{professionals.find((professional) => professional.id === selectedProfId)?.name || "Qualquer profissional disponível"}</p></div><button type="button" onClick={() => setBookingStep(1)} className="min-h-10 rounded-lg px-3 text-sm font-bold text-brand-ink hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Alterar</button></div> : <><div className="mb-4 flex items-center gap-2"><span className="hidden h-7 w-7 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-ink sm:grid">2</span><h2 tabIndex={-1} className="text-lg font-bold text-ink">Escolha o profissional</h2></div>
              <ProfessionalSelector
                professionals={professionals.filter((professional) => !professional.service_ids || professional.service_ids.includes(selectedService.id))}
                selectedProfId={selectedProfId}
                onSelectProfessional={(professionalId) => changeProfessional(professionalId, true)}
                onNavigateProfessional={(professionalId) => changeProfessional(professionalId)}
              />
              </>}
            </div>}

            {bookingStep >= 2 && <div id="booking-slot-section" tabIndex={-1} className="min-w-0 rounded-2xl border border-line bg-white p-3.5 sm:p-5 md:p-6">
              <SlotPicker
                slots={availableSlots}
                loading={slotsLoading}
                error={slotsError}
                selectedDate={selectedDate}
                onDateChange={(date) => { setPendingSlot(null); setSelectedDate(date); }}
                onSlotClick={handleSlotClick}
                selectedSlot={pendingSlot}
                onFindNext={() => { void findNextAvailable(); }}
                nextLoading={nextLoading}
                timeZone={tenant?.timezone || "America/Sao_Paulo"}
              />
            </div>}
          </div>

          {pendingSlot && selectedService && <div id="booking-benefit-section" className="min-w-0 scroll-mt-4 lg:col-start-1">
            <ClubBenefitSelector
              serviceId={selectedService.id}
              slug={slug}
              selected={clubBenefit}
              onChange={setClubBenefit}
            />
            <p className="mt-3 text-xs text-muted">O horário fica reservado por 5 minutos depois que você tocar em reservar.</p>
            <button type="button" onClick={handleConfirmSlot} disabled={reservingSlot} className="mt-3 hidden min-h-12 w-full items-center justify-center rounded-xl bg-brand px-4 text-sm font-bold text-[var(--primary-text)] disabled:opacity-60 lg:inline-flex">{reservingSlot ? "Reservando..." : `Reservar ${pendingSlot.time}`}</button>
          </div>}

          <aside className="hidden min-w-0 lg:block">
            <div className="sticky top-6 rounded-2xl border border-line bg-white p-5 shadow-sm">
              <div className="text-lg font-bold text-ink">Seu agendamento</div>
              {selectedService?.image_url && <img src={selectedService.image_url} alt="" className="mt-4 h-24 w-full rounded-xl object-cover" />}
              <div className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-muted">Serviço</span>
                  <span className="font-semibold text-ink text-right">
                    {selectedService?.name || "—"}
                  </span>
                </div>
                {selectedService && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted">Duração</span>
                    <span className="font-semibold text-ink">
                      {selectedService.duration_minutes} min
                    </span>
                  </div>
                )}
                {selectedService && (
                  <div className="flex justify-between gap-2 border-t border-line pt-3">
                    <span className="text-muted">{clubBenefit ? "Benefício escolhido" : "Valor"}</span>
                    <span className="font-bold text-ink">
                      {clubBenefit ? "1 crédito do clube" : selectedService.public_price_cents == null ? "Consultar" : formatBRL(selectedService.public_price_cents)}
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-5 rounded-xl bg-brand-soft p-3 text-xs leading-relaxed text-brand-ink">
                <span className="font-bold">Reserva temporária de 5 minutos:</span> após confirmar a
                seleção, o horário fica reservado enquanto você preenche seus dados.
              </div>
              <div className="mt-5 flex gap-2"><button type="button" onClick={() => setBookingStep((step) => Math.max(0, step - 1) as 0 | 1 | 2)} disabled={bookingStep === 0} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line px-3 text-sm font-semibold text-ink disabled:opacity-40">Voltar</button><button type="button" onClick={() => { if (bookingStep < 2) setBookingStep((step) => Math.min(2, step + 1) as 0 | 1 | 2); else document.getElementById("booking-slot-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} disabled={!selectedService} className="inline-flex min-h-11 flex-[2] items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-[var(--primary-text)] disabled:cursor-not-allowed disabled:opacity-50">{bookingStep === 0 ? "Escolher profissional" : bookingStep === 1 ? "Ver horários" : "Ir aos horários"} <ArrowRight className="h-4 w-4" /></button></div>
            </div>
          </aside>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold text-ink">{pendingSlot ? `${pendingSlot.time} · ${pendingSlot.professionalName}` : selectedService?.name || "Escolha um serviço"}</p><p className="text-[11px] text-muted">{selectedService ? `${selectedService.duration_minutes} min · ${selectedService.public_price_cents == null ? "Consultar" : formatBRL(selectedService.public_price_cents)}` : ""}</p></div>
            <button type="button" onClick={() => { if (pendingSlot) { void handleConfirmSlot(); } else if (bookingStep < 2) setBookingStep((step) => Math.min(2, step + 1) as 0 | 1 | 2); else document.getElementById("booking-slot-section")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} disabled={!selectedService || reservingSlot} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-[var(--primary-text)] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600">{reservingSlot ? "Reservando..." : pendingSlot ? "Reservar horário" : bookingStep === 0 ? "Continuar" : bookingStep === 1 ? "Ver horários" : "Horários"} <ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
      </main>

      <HoldTimerModal
        isOpen={isModalOpen}
        onClose={() => { void handleReleaseHold(); }}
        activeHold={activeHold}
        secondsLeft={holdSecondsLeft}
        customerName={customerName}
        customerPhone={customerPhone}
        customerEmail={customerEmail}
        usingClubCredit={clubBenefit !== null}
        reminderEnabled={reminderEnabled}
        reminderOffsetMinutes={reminderOffsetMinutes}
        confirming={confirming}
        onNameChange={setCustomerName}
        onPhoneChange={setCustomerPhone}
        onEmailChange={setCustomerEmail}
        onReminderEnabledChange={(value) => { setReminderEnabled(value); setConsentMessages(value); }}
        onReminderOffsetChange={setReminderOffsetMinutes}
        onConfirm={handleConfirmBooking}
        showPrice={publicSettings?.show_prices_publicly !== false}
        collectCustomerEmail={publicSettings?.collect_customer_email === true}
        requireCustomerEmail={publicSettings?.require_customer_email === true}
      />
    </div>
  );
}
