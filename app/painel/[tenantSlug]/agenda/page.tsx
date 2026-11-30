"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { useEffect, useState, useCallback, useRef } from "react";
import {
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  UserCheck,
  Plus,
  RefreshCw,
  AlertCircle,
  GripVertical,
  Ban,
  Pencil,
} from "lucide-react";
import { formatBRL, formatPhone } from "@/lib/utils";
import { Appointment, AvailabilityRule, Professional, Service, TenantBusinessHour } from "@/lib/types";
import { timeToMinutes } from "@/lib/schedule";
import { Modal } from "@/components/ui/modal";

const SERVICE_COLORS = [
  { edge: "#0284c7", soft: "#e0f2fe", text: "#075985" },
  { edge: "#059669", soft: "#d1fae5", text: "#065f46" },
  { edge: "#d97706", soft: "#fef3c7", text: "#92400e" },
  { edge: "#e11d48", soft: "#ffe4e6", text: "#9f1239" },
  { edge: "#7c3aed", soft: "#ede9fe", text: "#5b21b6" },
  { edge: "#0f766e", soft: "#ccfbf1", text: "#115e59" },
];
const PROFESSIONAL_COLORS = ["#047857", "#0369a1", "#b45309", "#be123c", "#6d28d9", "#0f766e"];

function stableColorIndex(value: string, length: number) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) | 0;
  return Math.abs(hash) % length;
}

function scheduleForDay(professional: Professional, weekday: number, businessHours: TenantBusinessHour[], rules: AvailabilityRule[]) {
  const house = businessHours.find((hours) => hours.day_of_week === weekday);
  if (!house?.is_open) return { isWorking: false as const };
  if (!professional.has_custom_schedule) {
    return {
      isWorking: true as const,
      start: timeToMinutes(house.open_time),
      end: timeToMinutes(house.close_time),
      breakStart: timeToMinutes(house.break_start_time),
      breakEnd: timeToMinutes(house.break_end_time),
    };
  }
  const rule = rules.find((item) => item.professional_id === professional.id && item.day_of_week === weekday);
  if (!rule || rule.is_working === false) return { isWorking: false as const };
  const houseStart = timeToMinutes(house.open_time);
  const houseEnd = timeToMinutes(house.close_time);
  const customStart = timeToMinutes(rule.start_time);
  const customEnd = timeToMinutes(rule.end_time);
  if (houseStart === null || houseEnd === null || customStart === null || customEnd === null) return { isWorking: false as const };
  return {
    isWorking: true as const,
    start: Math.max(houseStart, customStart),
    end: Math.min(houseEnd, customEnd),
    breakStart: timeToMinutes(rule.break_start_time),
    breakEnd: timeToMinutes(rule.break_end_time),
  };
}

function toISODateInTimezone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function parseTimeOnDate(dateStr: string, hour: number, minute: number, timeZone: string) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute);
  let result = targetUtc;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(result));
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
    const observedUtc = Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"));
    result += targetUtc - observedUtc;
  }
  return new Date(result).toISOString();
}

function getMinutesFromMidnight(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return value("hour") * 60 + value("minute");
}

function formatTimeInTimezone(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });
}

function formatHour(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export default function PainelAgendaPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [availabilityRules, setAvailabilityRules] = useState<AvailabilityRule[]>([]);
  const [businessHours, setBusinessHours] = useState<TenantBusinessHour[]>([]);
  const [slotStepMinutes, setSlotStepMinutes] = useState<15 | 30>(30);
  const [selectedDate, setSelectedDate] = useState(() => toISODateInTimezone(new Date(), "America/Sao_Paulo"));
  const [tenantTimezone, setTenantTimezone] = useState("America/Sao_Paulo");
  const dateTouchedRef = useRef(false);
  const [selectedProfId, setSelectedProfId] = useState<string>("all");
  const [selectedServiceId, setSelectedServiceId] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [showMobileGrid, setShowMobileGrid] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const activeDragIdRef = useRef<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ professionalId: string; minutes: number; valid: boolean } | null>(null);
  const appointmentActionRef = useRef<HTMLButtonElement | null>(null);
  const [trashDragOver, setTrashDragOver] = useState(false);
  const [pendingCancel, setPendingCancel] = useState<any | null>(null);
  const [pendingStatus, setPendingStatus] = useState<{ appointment: any; status: "completed" | "no_show" } | null>(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [cancelSaving, setCancelSaving] = useState(false);
  const [reschedule, setReschedule] = useState<{ app: any; date: string; time: string; professionalId: string } | null>(null);
  const [rescheduleBusy, setRescheduleBusy] = useState(false);
  const [rescheduleError, setRescheduleError] = useState("");
  const [pendingDragReschedule, setPendingDragReschedule] = useState<{ appointment: any; professionalId: string; startAt: string } | null>(null);
  const [dragRescheduleSaving, setDragRescheduleSaving] = useState(false);
  const [dragRescheduleError, setDragRescheduleError] = useState("");
  const calendarScrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrollFrameRef = useRef<number | null>(null);
  const agendaRequestRef = useRef(0);
  const lastDragPointerRef = useRef({ x: 0, y: 0 });

  // Manual booking modal
  const [manualOpen, setManualOpen] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("novo") === "1") {
      setManualOpen(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const [manualForm, setManualForm] = useState({
    professionalId: "",
    serviceId: "",
    time: "",
    customerName: "",
    customerPhone: "",
  });
  const [manualSlots, setManualSlots] = useState<any[]>([]);
  const [manualSlotsLoading, setManualSlotsLoading] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const manualIdempotencyKeyRef = useRef(crypto.randomUUID());
  const [customerSuggestions, setCustomerSuggestions] = useState<any[]>([]);
  const [customerSearchBusy, setCustomerSearchBusy] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<any[]>([]);
  const [rescheduleSlotsLoading, setRescheduleSlotsLoading] = useState(false);

  const loadAgenda = useCallback(async () => {
    const timeoutMs = 12000;
    const requestId = ++agendaRequestRef.current;

    async function fetchJson<T>(url: string, label: string): Promise<T> {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await panelFetch(url, {
          cache: "no-store",
          credentials: "include",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        const data = await response.json().catch(() => ({}));

        if (response.status === 401) {
          window.location.assign(panelPath("/painel/login"));
          throw new Error("Sua sessão expirou. Faça login novamente.");
        }
        if (!response.ok) {
          throw new Error(data?.error || `Não foi possível carregar ${label.toLowerCase()}. Tente novamente.`);
        }
        return data as T;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          throw new Error(`${label}: a requisição demorou mais de ${timeoutMs / 1000}s.`);
        }
        throw error;
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    try {
      setLoading(true);
      setLoadError(null);

      const results = await Promise.allSettled([
        fetchJson<{ appointments?: any[]; pagination?: { hasMore?: boolean }; timezone?: string; slotStepMinutes?: 15 | 30 }>(
          `/api/painel/appointments?date=${encodeURIComponent(selectedDate)}&professionalId=${encodeURIComponent(selectedProfId)}&serviceId=${encodeURIComponent(selectedServiceId)}&status=${encodeURIComponent(selectedStatus)}&query=${encodeURIComponent(searchQuery)}&limit=100`,
          "Agendamentos"
        ),
        fetchJson<{ professionals?: Professional[]; rules?: AvailabilityRule[]; tenantBusinessHours?: TenantBusinessHour[] }>("/api/painel/professionals", "Profissionais"),
        fetchJson<{ services?: Service[] }>("/api/painel/services", "Serviços"),
      ]);

      if (requestId !== agendaRequestRef.current) return;

      const [appointmentsResult, professionalsResult, servicesResult] = results;
      const errors: string[] = [];

      if (appointmentsResult.status === "fulfilled") {
        setAppointments(appointmentsResult.value.appointments || []);
        setHasMore(Boolean(appointmentsResult.value.pagination?.hasMore));
        if (appointmentsResult.value.slotStepMinutes === 15 || appointmentsResult.value.slotStepMinutes === 30) setSlotStepMinutes(appointmentsResult.value.slotStepMinutes);
        if (appointmentsResult.value.timezone) {
          setTenantTimezone(appointmentsResult.value.timezone);
          if (!dateTouchedRef.current) setSelectedDate(toISODateInTimezone(new Date(), appointmentsResult.value.timezone));
        }
      } else {
        errors.push(appointmentsResult.reason instanceof Error ? appointmentsResult.reason.message : "Agendamentos: erro desconhecido.");
      }

      let nextProfessionals = professionals;
      let nextServices = services;

      if (professionalsResult.status === "fulfilled") {
        nextProfessionals = professionalsResult.value.professionals || [];
        setProfessionals(nextProfessionals);
        setAvailabilityRules(professionalsResult.value.rules || []);
        setBusinessHours(professionalsResult.value.tenantBusinessHours || []);
      } else {
        errors.push(professionalsResult.reason instanceof Error ? professionalsResult.reason.message : "Profissionais: erro desconhecido.");
      }

      if (servicesResult.status === "fulfilled") {
        nextServices = servicesResult.value.services || [];
        setServices(nextServices);
      } else {
        errors.push(servicesResult.reason instanceof Error ? servicesResult.reason.message : "Serviços: erro desconhecido.");
      }

      if (nextProfessionals.length > 0) {
        setManualForm((prev) => ({
          ...prev,
          professionalId: prev.professionalId || nextProfessionals[0].id,
          serviceId: prev.serviceId || nextServices[0]?.id || "",
        }));
      }

      if (errors.length > 0) {
        const text = errors.join(" ");
        setLoadError(text);
        setMessage({ type: "error", text });
      }
    } catch (err) {
      if (requestId !== agendaRequestRef.current) return;
      console.error("[agenda] falha ao carregar dados", err);
      const text = err instanceof Error ? err.message : "Não foi possível carregar a agenda.";
      setLoadError(text);
      setMessage({ type: "error", text });
    } finally {
      if (requestId === agendaRequestRef.current) setLoading(false);
    }
  }, [selectedDate, selectedProfId, selectedServiceId, selectedStatus, searchQuery]);

  useEffect(() => {
    void loadAgenda();
  }, [loadAgenda]);

  const refreshAppointments = useCallback(async () => {
    try {
      const params = new URLSearchParams({ date: selectedDate, professionalId: selectedProfId, serviceId: selectedServiceId, status: selectedStatus, query: searchQuery, limit: "100" });
      const response = await panelFetch(`/api/painel/appointments?${params}`, { cache: "no-store", headers: { Accept: "application/json" } });
      if (response.status === 401) { window.location.assign(panelPath("/painel/login")); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar os agendamentos.");
      setAppointments(data.appointments || []);
      setHasMore(Boolean(data.pagination?.hasMore));
      if (data.slotStepMinutes === 15 || data.slotStepMinutes === 30) setSlotStepMinutes(data.slotStepMinutes);
      if (data.timezone) setTenantTimezone(data.timezone);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Falha ao atualizar a agenda.");
    }
  }, [selectedDate, selectedProfId, selectedServiceId, selectedStatus, searchQuery, panelPath, panelFetch]);

  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refreshAppointments(); }, 30000);
    return () => window.clearInterval(timer);
  }, [refreshAppointments]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(searchText.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    if (!manualOpen || selectedCustomerId || manualForm.customerName.trim().length < 2) { setCustomerSuggestions([]); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCustomerSearchBusy(true);
      try {
        const params = new URLSearchParams({ q: manualForm.customerName.trim(), limit: "10" });
        const response = await panelFetch(`/api/painel/customers?${params}`, { cache: "no-store", headers: { Accept: "application/json" } });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Falha ao buscar clientes.");
        if (!cancelled) setCustomerSuggestions(data.customers || []);
      } catch { if (!cancelled) setCustomerSuggestions([]); }
      finally { if (!cancelled) setCustomerSearchBusy(false); }
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [manualOpen, manualForm.customerName, selectedCustomerId]);

  const loadMoreAppointments = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ date: selectedDate, professionalId: selectedProfId, serviceId: selectedServiceId, status: selectedStatus, query: searchQuery, limit: "100", offset: String(appointments.length) });
      const response = await panelFetch(`/api/painel/appointments?${params}`, { cache: "no-store", headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar mais agendamentos.");
      setAppointments((current) => [...current, ...(data.appointments || [])]);
      setHasMore(Boolean(data.pagination?.hasMore));
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao carregar mais agendamentos." });
    } finally { setLoadingMore(false); }
  };

  useEffect(() => {
    if (!manualOpen || !manualForm.professionalId || !manualForm.serviceId || !selectedDate) {
      setManualSlots([]);
      return;
    }

    let cancelled = false;
    async function loadManualSlots() {
      try {
        setManualSlotsLoading(true);
        const params = new URLSearchParams({
          date: selectedDate,
          professionalId: manualForm.professionalId,
          serviceId: manualForm.serviceId,
        });
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 12000);
        let res: Response;
        try {
          res = await panelFetch(`/api/painel/available-slots?${params.toString()}`, {
            cache: "no-store",
            credentials: "include",
            signal: controller.signal,
            headers: { Accept: "application/json" },
          });
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            throw new Error("Horários disponíveis: a requisição demorou mais de 12s.");
          }
          throw error;
        } finally {
          window.clearTimeout(timeoutId);
        }
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 401) {
          window.location.assign(panelPath("/painel/login"));
          throw new Error("Sua sessão expirou. Faça login novamente.");
        }
        if (!res.ok) throw new Error(data.error || "Não foi possível carregar os horários.");
        const slots = data.slots || [];
        setManualSlots(slots);
        setManualForm((prev) => ({
          ...prev,
          time: slots.some((slot: any) => slot.time === prev.time) ? prev.time : (slots[0]?.time || ""),
        }));
      } catch (err: any) {
        if (!cancelled) {
          setManualSlots([]);
          setMessage({ type: "error", text: err.message || "Erro ao carregar horários disponíveis." });
        }
      } finally {
        if (!cancelled) setManualSlotsLoading(false);
      }
    }
    loadManualSlots();
    return () => { cancelled = true; };
  }, [manualOpen, manualForm.professionalId, manualForm.serviceId, selectedDate]);

  useEffect(() => {
    if (!reschedule || !reschedule.professionalId || !reschedule.date) { setRescheduleSlots([]); return; }
    let cancelled = false;
    const load = async () => {
      setRescheduleSlotsLoading(true);
      try {
        const params = new URLSearchParams({ date: reschedule.date, professionalId: reschedule.professionalId, serviceId: reschedule.app.service_id });
        const response = await panelFetch(`/api/painel/available-slots?${params}`, { cache: "no-store", headers: { Accept: "application/json" } });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Não foi possível verificar os horários.");
        if (!cancelled) {
          const choices = data.slots || [];
          setRescheduleSlots(choices);
          setReschedule((current) => current && ({ ...current, time: choices.some((slot: any) => slot.time === current.time) ? current.time : (choices[0]?.time || "") }));
        }
      } catch (error) {
        if (!cancelled) { setRescheduleSlots([]); setRescheduleError(error instanceof Error ? error.message : "Falha ao consultar horários."); }
      } finally { if (!cancelled) setRescheduleSlotsLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [reschedule?.date, reschedule?.professionalId, reschedule?.app?.service_id]);

  const handleUpdateStatus = async (id: string, status: "completed" | "no_show" | "cancelled") => {
    setStatusSaving(true);
    try {
      const res = await panelFetch("/api/painel/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro");
      setMessage({
        type: "success",
        text:
          status === "cancelled"
            ? "Agendamento cancelado"
            : status === "completed"
            ? "Atendimento concluído"
            : "Marcado como falta",
      });
      await loadAgenda();
      return true;
    } catch (err: any) {
      setMessage({ type: "error", text: err.message });
      return false;
    } finally {
      setStatusSaving(false);
    }
  };

  const handleReschedule = async (
    id: string,
    startAt: string,
    professionalId?: string
  ) => {
    try {
      const res = await panelFetch("/api/painel/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, startAt, professionalId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro ao reagendar");
      setMessage({ type: "success", text: "Agendamento reagendado com sucesso" });
      loadAgenda();
      return true;
    } catch (err: any) {
      setMessage({ type: "error", text: err.message });
      if (reschedule) setRescheduleError(err.message || "Não foi possível reagendar.");
      if (pendingDragReschedule) setDragRescheduleError(err.message || "Não foi possível reagendar. Confira o horário e tente novamente.");
      loadAgenda(); // reverte visual
      return false;
    }
  };

  const openReschedule = (app: any) => {
    if (app?.status !== "confirmed") return;
    setRescheduleError("");
    setReschedule({
      app,
      date: toISODateInTimezone(new Date(app.start_at), tenantTimezone),
      time: formatTimeInTimezone(app.start_at, tenantTimezone),
      professionalId: app.professional_id || professionals[0]?.id || "",
    });
  };

  const handleOpenReschedule = (event: React.SyntheticEvent, app: any) => {
    event.preventDefault();
    event.stopPropagation();
    if (app?.status !== "confirmed") return;
    appointmentActionRef.current = event.currentTarget as HTMLButtonElement;
    openReschedule(app);
  };

  const submitReschedule = async () => {
    if (!reschedule || rescheduleBusy) return;
    const [hour, minute] = reschedule.time.split(":").map(Number);
    if (!reschedule.date || !Number.isInteger(hour) || !Number.isInteger(minute) || !reschedule.professionalId) return;
    setRescheduleBusy(true);
    try {
      const startAt = parseTimeOnDate(reschedule.date, hour, minute, tenantTimezone);
      if (await handleReschedule(reschedule.app.id, startAt, reschedule.professionalId)) {
        dateTouchedRef.current = true;
        setSelectedDate(reschedule.date);
        setReschedule(null);
      }
    } finally {
      setRescheduleBusy(false);
    }
  };

  const confirmDragReschedule = async () => {
    if (!pendingDragReschedule || dragRescheduleSaving) return;
    setDragRescheduleSaving(true);
    setDragRescheduleError("");
    try {
      if (await handleReschedule(pendingDragReschedule.appointment.id, pendingDragReschedule.startAt, pendingDragReschedule.professionalId)) {
        setPendingDragReschedule(null);
      }
    } finally {
      setDragRescheduleSaving(false);
    }
  };

  // ---- Drag and Drop handlers ----
  const onDragStart = (e: React.DragEvent, app: any) => {
    if (app.status !== "confirmed") {
      e.preventDefault();
      return;
    }
    lastDragPointerRef.current = { x: e.clientX, y: e.clientY };
    stopAutoScroll();
    e.dataTransfer.setData("text/plain", app.id);
    e.dataTransfer.effectAllowed = "move";
    activeDragIdRef.current = app.id;
    window.requestAnimationFrame(() => setDraggingId(app.id));
  };

  const stopAutoScroll = useCallback(() => {
    if (autoScrollFrameRef.current !== null) {
      cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
  }, []);

  const runAutoScroll = useCallback(() => {
    if (!activeDragIdRef.current) {
      stopAutoScroll();
      return;
    }

    const { x, y } = lastDragPointerRef.current;
    const edge = 90;
    const maxSpeed = 18;
    let pageDelta = 0;

    if (y < edge) {
      pageDelta = -Math.ceil(((edge - y) / edge) * maxSpeed);
    } else if (window.innerHeight - y < edge) {
      pageDelta = Math.ceil(((edge - (window.innerHeight - y)) / edge) * maxSpeed);
    }

    if (pageDelta !== 0) window.scrollBy({ top: pageDelta, behavior: "auto" });

    const container = calendarScrollRef.current;
    if (container) {
      const horizontalEdge = 70;
      let horizontalDelta = 0;
      const rect = container.getBoundingClientRect();
      if (x < rect.left + horizontalEdge) {
        horizontalDelta = -Math.ceil(((rect.left + horizontalEdge - x) / horizontalEdge) * 14);
      } else if (x > rect.right - horizontalEdge) {
        horizontalDelta = Math.ceil(((x - (rect.right - horizontalEdge)) / horizontalEdge) * 14);
      }
      if (horizontalDelta !== 0) container.scrollLeft += horizontalDelta;
    }

    autoScrollFrameRef.current = requestAnimationFrame(runAutoScroll);
  }, [stopAutoScroll]);

  useEffect(() => () => stopAutoScroll(), [stopAutoScroll]);

  const isValidDropTarget = (
    professionalId: string,
    minutes: number,
    schedule: ReturnType<typeof scheduleForDay>
  ) => {
    const appointmentId = activeDragIdRef.current;
    const moving = appointments.find((appointment) => appointment.id === appointmentId);
    if (!moving || moving.status !== "confirmed" || !schedule.isWorking || schedule.start == null || schedule.end == null) return false;

    const duration = Number(moving.duration_minutes) || 30;
    const endMinutes = minutes + duration;
    if (minutes < schedule.start || endMinutes > schedule.end) return false;
    if (schedule.breakStart != null && schedule.breakEnd != null && minutes < schedule.breakEnd && endMinutes > schedule.breakStart) return false;

    const movingDate = toISODateInTimezone(new Date(moving.start_at), tenantTimezone);
    if (movingDate === selectedDate && moving.professional_id === professionalId && getMinutesFromMidnight(moving.start_at, tenantTimezone) === minutes) return false;

    return !appointments.some((appointment) => {
      if (appointment.id === moving.id || appointment.professional_id !== professionalId || !["confirmed", "hold"].includes(appointment.status)) return false;
      if (toISODateInTimezone(new Date(appointment.start_at), tenantTimezone) !== selectedDate) return false;
      const otherStart = getMinutesFromMidnight(appointment.start_at, tenantTimezone);
      const otherEnd = otherStart + (Number(appointment.duration_minutes) || 30);
      return minutes < otherEnd && endMinutes > otherStart;
    });
  };

  const onDragOver = (e: React.DragEvent, professionalId: string, minutes: number, schedule: ReturnType<typeof scheduleForDay>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    lastDragPointerRef.current = { x: e.clientX, y: e.clientY };
    const valid = isValidDropTarget(professionalId, minutes, schedule);
    setDropTarget((current) => current?.professionalId === professionalId && current.minutes === minutes && current.valid === valid
      ? current
      : { professionalId, minutes, valid });
    if (autoScrollFrameRef.current === null) {
      autoScrollFrameRef.current = requestAnimationFrame(runAutoScroll);
    }
  };

  const onDrop = (e: React.DragEvent, professionalId: string, minutes: number, schedule: ReturnType<typeof scheduleForDay>) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || activeDragIdRef.current || draggingId;
    const validTarget = isValidDropTarget(professionalId, minutes, schedule);
    stopAutoScroll();
    activeDragIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
    if (!id) return;

    const app = appointments.find((a) => a.id === id);
    if (!app) return;

    if (!validTarget) {
      setMessage({ type: "error", text: "Esse horário não está disponível para o atendimento. Escolha outro espaço livre." });
      return;
    }

    const hour = Math.floor(minutes / 60);
    const min = minutes % 60;
    const startAt = parseTimeOnDate(selectedDate, hour, min, tenantTimezone);

    setDragRescheduleError("");
    setPendingDragReschedule({ appointment: app, professionalId, startAt });
  };

  const onDragEnd = () => {
    stopAutoScroll();
    activeDragIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
    setTrashDragOver(false);
  };

  const requestCancelAppointment = (app: any) => {
    if (!app || !["confirmed", "hold"].includes(app.status)) return;
    setPendingCancel(app);
  };

  const confirmCancelAppointment = async () => {
    if (!pendingCancel || cancelSaving) return;
    const id = pendingCancel.id;
    setCancelSaving(true);
    try {
      const res = await panelFetch("/api/painel/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: "cancelled" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Não foi possível excluir.");
      setMessage({ type: "success", text: "Agendamento cancelado. O histórico foi preservado." });
      setPendingCancel(null);
      await loadAgenda();
    } catch (err: any) {
      setMessage({ type: "error", text: err.message || "Não foi possível excluir o agendamento." });
    } finally {
      setCancelSaving(false);
    }
  };

  const onTrashDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setTrashDragOver(true);
  };

  const onTrashDragLeave = () => setTrashDragOver(false);

  const onTrashDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || activeDragIdRef.current || draggingId;
    stopAutoScroll();
    activeDragIdRef.current = null;
    setTrashDragOver(false);
    setDraggingId(null);
    setDropTarget(null);
    if (!id) return;
    const app = appointments.find((a) => a.id === id);
    if (!app) return;
    setPendingCancel(app);
  };

  // ---- Manual create ----
  const handleManualCreate = async () => {
    if (manualSaving) return;
    const { professionalId, serviceId, time, customerName, customerPhone } = manualForm;
    if (!professionalId || !serviceId || !time || !customerName || !customerPhone) {
      setMessage({ type: "error", text: "Preencha todos os campos" });
      return;
    }
    if (!manualSlots.some((slot) => slot.time === time)) {
      setMessage({ type: "error", text: "Selecione um horário disponível." });
      return;
    }
    const [h, m] = time.split(":").map(Number);
    const startAt = parseTimeOnDate(selectedDate, h, m, tenantTimezone);
    setManualSaving(true);
    try {
      const res = await panelFetch("/api/painel/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professionalId,
          serviceId,
          startAt,
          customerName,
          customerPhone,
          idempotencyKey: manualIdempotencyKeyRef.current,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro");
      setMessage({ type: "success", text: "Agendamento criado" });
      setManualOpen(false);
      manualIdempotencyKeyRef.current = crypto.randomUUID();
      loadAgenda();
    } catch (err: any) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setManualSaving(false);
    }
  };

  const visibleProfessionals =
    selectedProfId === "all"
      ? professionals.filter((p) => (p as any).is_active !== false)
      : professionals.filter((p) => p.id === selectedProfId);

  const weekday = new Date(`${selectedDate}T12:00:00Z`).getUTCDay();
  const selectedBusinessHours = businessHours.find((hours) => hours.day_of_week === weekday);
  const businessStart = selectedBusinessHours?.is_open ? timeToMinutes(selectedBusinessHours.open_time) : null;
  const businessEnd = selectedBusinessHours?.is_open ? timeToMinutes(selectedBusinessHours.close_time) : null;
  const slots: number[] = [];
  if (businessStart !== null && businessEnd !== null && businessStart < businessEnd) {
    for (let minute = businessStart; minute < businessEnd; minute += slotStepMinutes) slots.push(minute);
  }
  const rowHeight = slotStepMinutes === 15 ? 56 : 64;
  const scheduleByProfessional = new Map(visibleProfessionals.map((professional) => [
    professional.id,
    scheduleForDay(professional, weekday, businessHours, availabilityRules),
  ]));
  const professionalColorById = new Map(professionals.map((professional, index) => [
    professional.id,
    PROFESSIONAL_COLORS[index % PROFESSIONAL_COLORS.length],
  ]));
  const serviceColorById = new Map(services.map((service, index) => [
    service.id,
    SERVICE_COLORS[index % SERVICE_COLORS.length],
  ]));
  const serviceColorFor = (id?: string, name?: string) => serviceColorById.get(String(id || "")) || SERVICE_COLORS[stableColorIndex(String(id || name || "serviço"), SERVICE_COLORS.length)];
  const professionalColorFor = (id?: string, name?: string) => professionalColorById.get(String(id || "")) || PROFESSIONAL_COLORS[stableColorIndex(String(id || name || "profissional"), PROFESSIONAL_COLORS.length)];

  const statusColor: Record<string, string> = {
    confirmed: "bg-brand/20 border-brand/50 text-brand-ink",
    hold: "bg-warning-soft border-amber-500/50 text-warning-dark",
    completed: "bg-slate-600/40 border-slate-500 text-muted",
    no_show: "bg-red-50 border-rose-500/50 text-danger",
    cancelled: "bg-slate-50 border-line text-disabled line-through",
    expired: "bg-slate-100 border-slate-400/60 text-slate-500",
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-line bg-white p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-xl font-bold text-ink flex items-center gap-2">
            <CalendarIcon className="w-5 h-5 text-brand-ink" />
            Agenda
          </h1>
          <p className="hidden text-xs text-muted mt-0.5 md:block">
            Arraste os cards para reagendar · Solte no horário desejado
          </p>
          <p className="text-xs text-muted mt-0.5 md:hidden">Consulte os agendamentos abaixo e use Reagendar para alterar horários.</p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:w-auto lg:flex-wrap">
          <input
            type="date"
            aria-label="Data da agenda"
            value={selectedDate}
            onChange={(e) => { dateTouchedRef.current = true; setSelectedDate(e.target.value); }}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 lg:w-40"
          />
          <select
            aria-label="Filtrar por profissional"
            value={selectedProfId}
            onChange={(e) => setSelectedProfId(e.target.value)}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 lg:w-44"
          >
            <option value="all">Todos profissionais</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select aria-label="Filtrar por serviço" value={selectedServiceId} onChange={(e) => setSelectedServiceId(e.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 lg:w-44">
            <option value="all">Todos os serviços</option>
            {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select>
          <select aria-label="Filtrar por situação" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)} className="min-h-11 min-w-0 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 lg:w-40">
            <option value="all">Todas as situações</option>
            <option value="confirmed">Confirmados</option><option value="hold">Em espera</option><option value="completed">Concluídos</option><option value="no_show">Faltas</option><option value="cancelled">Cancelados</option><option value="expired">Expirados</option>
          </select>
          <input aria-label="Buscar cliente, WhatsApp ou serviço" placeholder="Buscar cliente ou serviço" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="col-span-2 min-h-11 min-w-0 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10 sm:col-span-1 lg:w-52" />
          <button
            type="button"
            onClick={() => void loadAgenda()}
            aria-label="Atualizar agenda"
            disabled={loading}
            className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-white text-muted transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60"
            title="Atualizar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={() => setManualOpen(true)}
            className="col-span-2 flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-dark sm:col-span-2 lg:col-span-1"
          >
            <Plus className="w-4 h-4" /> Novo
          </button>
        </div>
      </div>
      </div>

      {draggingId && (
        <div
          style={{ animation: "trashIn 380ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards" }}
          onDragOver={onTrashDragOver}
          onDragLeave={onTrashDragLeave}
          onDrop={onTrashDrop}
          className={`fixed left-1/2 -translate-x-1/2 bottom-28 z-[60] w-[min(92vw,420px)] shadow-xl rounded-2xl border-2 border-dashed p-4 flex items-center justify-center gap-3 transition-all duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
            trashDragOver
              ? "border-rose-500 bg-rose-50 text-rose-700 shadow-2xl shadow-rose-300/50 scale-[1.04]"
              : "border-rose-300 bg-rose-50 text-rose-600"
          }`}
        >
          <Ban className={`w-6 h-6 transition-transform duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${trashDragOver ? "scale-125 -rotate-6" : ""}`} />
          <div>
            <div className="text-sm font-bold">Solte aqui para cancelar</div>
            <div className="text-xs opacity-75">Você poderá confirmar antes de cancelar e liberar o horário.</div>
          </div>
        </div>
      )}

      {message && (
        <div
          role={message.type === "error" ? "alert" : "status"}
          className={`rounded-xl px-4 py-2.5 text-sm flex items-center gap-2 ${
            message.type === "success"
              ? "bg-brand/10 text-brand-ink border border-brand/30"
              : "bg-red-50 text-danger border border-red-200"
          }`}
        >
          {message.type === "success" ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <AlertCircle className="w-4 h-4" />
          )}
          {message.text}
          <button type="button" className="ml-auto min-h-11 rounded-lg px-2 text-xs underline" onClick={() => setMessage(null)}>
            fechar
          </button>
        </div>
      )}

      {visibleProfessionals.length > 0 && businessStart !== null && businessEnd !== null && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-line bg-white px-3 py-2.5 text-xs text-muted">
          <span className="font-semibold text-ink">Expediente do dia: {formatHour(businessStart)}–{formatHour(businessEnd)}</span>
          <span className="inline-flex items-center gap-1.5"><span className="flex gap-0.5"><i className="h-2.5 w-1 rounded-sm bg-sky-600" /><i className="h-2.5 w-1 rounded-sm bg-emerald-600" /><i className="h-2.5 w-1 rounded-sm bg-amber-600" /></span>Faixa colorida: serviço</span>
          <span className="inline-flex items-center gap-1.5"><span className="flex gap-0.5"><i className="h-2 w-2 rounded-full bg-emerald-700" /><i className="h-2 w-2 rounded-full bg-sky-700" /><i className="h-2 w-2 rounded-full bg-rose-700" /></span>Marcador: profissional</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-amber-300 bg-amber-100" />Almoço</span>
        </div>
      )}

      {visibleProfessionals.length > 0 && <button
        type="button"
        aria-expanded={showMobileGrid}
        aria-controls="agenda-grade-horarios"
        onClick={() => setShowMobileGrid((value) => !value)}
        className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-brand-ink md:hidden"
      >
        {showMobileGrid ? "Ocultar grade de horários" : "Ver grade de horários"}
      </button>}

      {/* Calendar grid */}
      {loading && appointments.length === 0 && professionals.length === 0 ? (
        <div role="status" className="rounded-2xl border border-line bg-white px-6 py-16 text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-brand mx-auto mb-4" />
          <p className="text-sm font-semibold text-ink">Carregando agenda...</p>
          <p className="mt-1 text-xs text-muted">Estamos buscando profissionais, serviços e agendamentos.</p>
        </div>
      ) : loadError && professionals.length === 0 ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-6 py-10 text-center">
          <AlertCircle className="mx-auto h-8 w-8 text-danger" />
          <h3 className="mt-3 text-sm font-bold text-ink">Não foi possível carregar a agenda</h3>
          <p className="mx-auto mt-2 max-w-xl text-xs text-danger">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadAgenda()}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-ink"
          >
            <RefreshCw className="h-4 w-4" /> Tentar novamente
          </button>
        </div>
      ) : visibleProfessionals.length === 0 ? (
        <div role="status" className="text-center py-16 text-disabled text-sm">
          Nenhum profissional encontrado. Cadastre em Profissionais.
        </div>
      ) : !selectedBusinessHours?.is_open || slots.length === 0 ? (
        <div role="status" className="rounded-2xl border border-line bg-white px-6 py-12 text-center">
          <Clock className="mx-auto h-7 w-7 text-muted" />
          <h3 className="mt-3 text-sm font-bold text-ink">Estabelecimento fechado neste dia</h3>
          <p className="mt-1 text-xs text-muted">A grade mostra somente os horários de funcionamento configurados para cada dia.</p>
        </div>
      ) : (
        <div
          id="agenda-grade-horarios"
          ref={calendarScrollRef}
          onDragOver={(e) => {
            if (!draggingId) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            lastDragPointerRef.current = { x: e.clientX, y: e.clientY };
          }}
          className={`${showMobileGrid ? "block" : "hidden"} overflow-x-auto rounded-2xl border border-line bg-canvas/50 -mx-1 sm:mx-0 hide-scrollbar touch-pan-x md:block`}
        >
          <div
            className="grid min-w-[560px] sm:min-w-[700px]"
            style={{
              gridTemplateColumns: `52px repeat(${visibleProfessionals.length}, minmax(200px, 1fr))`,
            }}
          >
            {/* Header row */}
            <div className="sticky top-0 z-10 bg-white border-b border-line p-2 text-xs text-disabled" />
            {visibleProfessionals.map((p) => {
              const professionalColor = professionalColorFor(p.id, p.name);
              return (
              <div
                key={p.id}
                className="sticky top-0 z-10 bg-white border-b border-l border-line p-3 text-center"
                style={{ borderBottomColor: professionalColor, borderBottomWidth: 3 }}
              >
                <div className="flex items-center justify-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: professionalColor }} />
                  <div className="text-sm font-semibold text-ink truncate">{p.name}</div>
                </div>
                <div className="text-[10px] text-disabled mt-0.5">
                  {appointments.filter(
                    (a) =>
                      a.professional_id === p.id &&
                      a.status !== "cancelled"
                  ).length}{" "}
                  agend.
                </div>
              </div>
              );
            })}

            {/* Time rows */}
            {slots.map((minutes) => (
              <div key={minutes} className="contents">
                <div className="border-b border-line/80 px-1 py-0 text-[10px] text-disabled flex items-start justify-end pt-1" style={{ height: rowHeight }}>
                  {(minutes - (businessStart ?? 0)) % 30 === 0 ? formatHour(minutes) : ""}
                </div>
                {visibleProfessionals.map((p) => {
                    const isDrop = dropTarget?.professionalId === p.id && dropTarget.minutes === minutes;
                  const schedule = scheduleByProfessional.get(p.id);
                  const isLunch = Boolean(schedule?.isWorking && schedule.breakStart !== null && schedule.breakEnd !== null && minutes < schedule.breakEnd && minutes + slotStepMinutes > schedule.breakStart);
                  const isWorkingTime = Boolean(schedule?.isWorking && schedule.start !== null && schedule.end !== null && minutes >= schedule.start && minutes < schedule.end && !isLunch);
                  // Find appointment that starts in this slot
                  const appsHere = appointments.filter((a) => {
                    if (a.professional_id !== p.id) return false;
                    if (a.status === "cancelled" && selectedStatus === "all") return false;
                    const startMin = getMinutesFromMidnight(a.start_at, tenantTimezone);
                      return startMin >= minutes && startMin < minutes + slotStepMinutes;
                  });

                  return (
                    <div
                      key={`${p.id}-${minutes}`}
                      className={`border-b border-l border-line/60 relative transition-colors ${
                        isDrop ? (dropTarget.valid ? "bg-brand/20 ring-2 ring-brand-dark/60" : "bg-rose-100 ring-2 ring-rose-500/70") : isLunch ? "bg-amber-100/80" : isWorkingTime ? "bg-white hover:bg-brand-soft/30" : "bg-slate-100/70"
                      }`}
                      style={{ height: rowHeight }}
                      onDragOver={(e) => onDragOver(e, p.id, minutes, schedule || { isWorking: false })}
                      onDrop={(e) => onDrop(e, p.id, minutes, schedule || { isWorking: false })}
                    >
                      {isLunch && schedule?.breakStart !== null && schedule?.breakStart !== undefined && schedule.breakStart >= minutes && schedule.breakStart < minutes + slotStepMinutes && (
                        <span className="pointer-events-none absolute left-1 top-0.5 z-[1] rounded bg-amber-200/90 px-1 py-0.5 text-[9px] font-bold text-amber-900">Almoço</span>
                      )}
                      {appsHere.map((app) => {
                        const duration = app.duration_minutes || 30;
                        const heightSlots = Math.max(1, Math.ceil(duration / slotStepMinutes));
                        const heightPx = Math.max(rowHeight - 4, heightSlots * rowHeight - 4);
                        const serviceColor = serviceColorFor(app.service_id, app.service_name);
                        const isConfirmed = app.status === "confirmed";
                        const isActive = isConfirmed || app.status === "hold";
                        const statusLabel = app.status === "completed" ? "Concluído" : app.status === "no_show" ? "Falta" : app.status === "cancelled" ? "Cancelado" : "Expirado";
                        return (
                          <div
                            key={app.id}
                            data-app-id={app.id}
                            className={`group absolute left-1 right-1 top-0.5 ${draggingId === app.id ? "z-40" : "z-10"} flex flex-col gap-0 overflow-hidden rounded-lg border border-l-4 border-y border-y-white/80 px-1 py-0.5 ${
                              statusColor[app.status] || statusColor.confirmed
                            } ${draggingId === app.id ? "ring-2 ring-brand-dark shadow-lg" : ""}`}
                            style={{ height: `${heightPx}px`, borderLeftColor: serviceColor.edge }}
                          >
                            <div className="flex min-h-0 min-w-0 items-center gap-1 leading-tight">
                              {isConfirmed && <button
                                type="button"
                                draggable
                                onDragStart={(event) => onDragStart(event, app)}
                                onDragEnd={onDragEnd}
                                aria-label={`Arrastar agendamento de ${app.customer_name || "cliente"} para outro horário`}
                                title="Arraste para reagendar; será solicitada confirmação"
                                className="grid h-4 w-4 shrink-0 cursor-grab place-items-center rounded text-ink/60 hover:bg-white/70 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                              ><GripVertical className="h-3.5 w-3.5" /></button>}
                              <span className="min-w-0 flex-1 truncate text-[10px] font-bold leading-tight" title={app.customer_name || "Cliente"}>{app.customer_name || "Cliente"}</span>
                              {!isActive && <span className="shrink-0 text-[8px] font-bold uppercase leading-none" title={statusLabel}>{statusLabel}</span>}
                            </div>
                            <div className="flex min-w-0 items-center justify-between gap-1 text-[9px] leading-tight">
                              <span className="min-w-0 truncate font-semibold" style={{ color: serviceColor.text }} title={app.service_name}>{app.service_name}</span>
                              <span className="inline-flex shrink-0 items-center gap-0.5 text-ink/75" title={`${formatHour(getMinutesFromMidnight(app.start_at, tenantTimezone))} · ${duration} minutos`}>
                                <Clock className="h-2.5 w-2.5" />{formatHour(getMinutesFromMidnight(app.start_at, tenantTimezone))} · {duration}m
                              </span>
                            </div>
                            {isConfirmed && (
                                <div className="mt-auto flex min-h-4 items-center justify-end gap-1" aria-label="Ações manuais do agendamento">
                                <button
                                  type="button"
                                  onClick={(event) => handleOpenReschedule(event, app)}
                                  aria-label={`Reagendar atendimento de ${app.customer_name || "cliente"}`}
                                  title="Reagendar"
                                  className="inline-flex h-4 min-w-0 flex-1 items-center justify-center gap-0.5 rounded bg-white/90 px-0.5 text-brand-dark transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                                ><Pencil className="h-2.5 w-2.5 shrink-0" /><span className="truncate text-[8px] font-semibold">Mudar</span></button>
                                <button
                                  type="button"
                                  onClick={() => setPendingStatus({ appointment: app, status: "completed" })}
                                  aria-label={`Concluir atendimento de ${app.customer_name || "cliente"}`}
                                  className="inline-flex h-4 min-w-0 flex-1 items-center justify-center gap-0.5 rounded bg-brand-dark px-0.5 text-white transition-colors hover:bg-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-dark"
                                  title="Concluir"
                                >
                                  <CheckCircle2 className="h-2.5 w-2.5 shrink-0" /><span className="truncate text-[8px] font-semibold">Concluir</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingStatus({ appointment: app, status: "no_show" })}
                                  aria-label={`Registrar falta de ${app.customer_name || "cliente"}`}
                                  className="inline-flex h-4 min-w-0 flex-1 items-center justify-center gap-0.5 rounded bg-amber-400 px-0.5 text-amber-950 transition-colors hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
                                  title="Registrar falta"
                                >
                                  <UserCheck className="h-2.5 w-2.5 shrink-0" /><span className="truncate text-[8px] font-semibold">Falta</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => requestCancelAppointment(app)}
                                  aria-label={`Cancelar agendamento de ${app.customer_name || "cliente"}`}
                                  className="inline-flex h-4 min-w-0 flex-1 items-center justify-center gap-0.5 rounded bg-rose-600 px-0.5 text-white transition-colors hover:bg-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700"
                                  title="Cancelar"
                                >
                                  <Ban className="h-2.5 w-2.5 shrink-0" /><span className="truncate text-[8px] font-semibold">Cancelar</span>
                                </button>
                              </div>
                            )}
                            {app.status === "hold" && (
                              <div className="mt-auto flex min-h-5 items-center justify-end">
                                <button type="button" onClick={() => requestCancelAppointment(app)} aria-label={`Cancelar agendamento de ${app.customer_name || "cliente"}`} title="Cancelar" className="grid h-5 w-6 place-items-center rounded bg-rose-50 text-rose-700 hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"><Ban className="h-3 w-3" /></button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* List fallback (mobile / overview) */}
      <div className="md:hidden space-y-2 mt-2">
        <h3 className="text-sm font-semibold text-muted">Lista do dia</h3>
        {appointments
          .filter((a) => selectedStatus !== "all" || a.status !== "cancelled")
          .map((app) => {
            const serviceColor = serviceColorFor(app.service_id, app.service_name);
            const professionalColor = professionalColorFor(app.professional_id, app.professional_name);
            return (
            <div
              key={app.id}
              className={`rounded-xl border border-l-4 p-3 ${statusColor[app.status] || statusColor.confirmed}`}
              style={{ borderLeftColor: serviceColor.edge }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-ink">{app.customer_name || "Cliente"}</div>
                  <div className="text-xs font-semibold" style={{ color: serviceColor.text }}>{app.service_name}</div>
                  <div className="text-[10px] mt-1 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatTimeInTimezone(app.start_at, tenantTimezone)}
                    {" · "}
                    <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: professionalColor }} />{app.professional_name}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  {app.status === "confirmed" && <button type="button" onClick={() => openReschedule(app)} aria-label={`Reagendar ${app.customer_name}`} title="Reagendar" className="grid h-11 w-11 place-items-center rounded-lg bg-white text-brand-ink shadow-sm transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"><Pencil className="h-4 w-4" /></button>}
                  {app.status === "confirmed" && <button
                    onClick={() => setPendingStatus({ appointment: app, status: "completed" })}
                    aria-label={`Concluir agendamento de ${app.customer_name}`}
                    type="button"
                    title="Concluir atendimento"
                    className="grid h-11 w-11 place-items-center rounded-lg bg-brand-soft text-brand-ink transition-colors hover:bg-brand/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>}
                  {app.status === "confirmed" && <button type="button" onClick={() => setPendingStatus({ appointment: app, status: "no_show" })} aria-label={`Marcar falta de ${app.customer_name}`} title="Marcar falta" className="grid h-11 w-11 place-items-center rounded-lg bg-amber-100 text-amber-900 transition-colors hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"><UserCheck className="h-4 w-4" /></button>}
                  {(app.status === "confirmed" || app.status === "hold") && <button
                    onClick={() => requestCancelAppointment(app)}
                    aria-label={`Cancelar agendamento de ${app.customer_name}`}
                    type="button"
                    className="grid h-11 w-11 place-items-center rounded-lg bg-rose-50 text-rose-700 transition-colors hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
                    title="Cancelar"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>}
                </div>
              </div>
            </div>
            );
          })}
      </div>

      {hasMore && <button type="button" onClick={() => void loadMoreAppointments()} disabled={loadingMore} className="min-h-11 w-full rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink disabled:opacity-60">{loadingMore ? "Carregando…" : "Carregar mais agendamentos"}</button>}

      <Modal isOpen={Boolean(pendingStatus)} onClose={() => !statusSaving && setPendingStatus(null)} title={pendingStatus?.status === "completed" ? "Concluir atendimento?" : "Registrar falta?"} maxWidth="md">
        {pendingStatus && <div className="space-y-4"><p className="text-sm text-muted">{pendingStatus.appointment.customer_name} · {pendingStatus.appointment.service_name} · {formatTimeInTimezone(pendingStatus.appointment.start_at, tenantTimezone)}</p><p className="text-sm text-ink">{pendingStatus.status === "completed" ? "O atendimento será registrado como concluído e poderá consumir um crédito do Clube e disparar a mensagem pós-atendimento." : "O agendamento será marcado como falta. A política do Clube pode consumir ou devolver o crédito reservado."}</p><div className="flex gap-2"><button type="button" disabled={statusSaving} onClick={() => setPendingStatus(null)} className="min-h-11 flex-1 rounded-xl bg-slate-100 px-3 text-sm font-semibold disabled:opacity-60">Voltar</button><button type="button" disabled={statusSaving} onClick={async () => { const current = pendingStatus; if (await handleUpdateStatus(current.appointment.id, current.status)) setPendingStatus(null); }} className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-bold disabled:cursor-wait disabled:opacity-60">{statusSaving ? "Salvando…" : pendingStatus.status === "completed" ? "Confirmar conclusão" : "Confirmar falta"}</button></div></div>}
      </Modal>

      <Modal isOpen={Boolean(pendingDragReschedule)} onClose={() => !dragRescheduleSaving && setPendingDragReschedule(null)} title="Confirmar reagendamento?" maxWidth="md">
        {pendingDragReschedule && (() => {
          const app = pendingDragReschedule.appointment;
          const targetDate = toISODateInTimezone(new Date(pendingDragReschedule.startAt), tenantTimezone);
          const targetTime = formatTimeInTimezone(pendingDragReschedule.startAt, tenantTimezone);
          const targetProfessional = professionals.find((professional) => professional.id === pendingDragReschedule.professionalId)?.name || "Profissional";
          return <div className="space-y-4">
            <p className="text-sm text-muted">Confira os dados antes de salvar. O atendimento só muda depois da confirmação.</p>
            <div className="rounded-xl border border-line bg-slate-50 p-3 text-sm">
              <p className="truncate font-bold text-ink" title={app.customer_name || "Cliente"}>{app.customer_name || "Cliente"}</p>
              <p className="truncate text-xs text-muted" title={app.service_name}>{app.service_name}</p>
              <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                <div><span className="block text-muted">Atual</span><strong className="block text-ink">{toISODateInTimezone(new Date(app.start_at), tenantTimezone).split("-").reverse().join("/")} · {formatTimeInTimezone(app.start_at, tenantTimezone)}</strong><span className="block truncate text-muted" title={app.professional_name}>{app.professional_name || "Profissional"}</span></div>
                <span aria-hidden="true" className="text-muted">→</span>
                <div><span className="block text-muted">Novo horário</span><strong className="block text-ink">{targetDate.split("-").reverse().join("/")} · {targetTime}</strong><span className="block truncate text-muted" title={targetProfessional}>{targetProfessional}</span></div>
              </div>
            </div>
            {dragRescheduleError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-danger">{dragRescheduleError}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={dragRescheduleSaving} onClick={() => setPendingDragReschedule(null)} className="min-h-11 flex-1 rounded-xl border border-line px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60">Manter horário atual</button>
              <button type="button" disabled={dragRescheduleSaving} onClick={() => void confirmDragReschedule()} className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-dark disabled:cursor-wait disabled:opacity-60">{dragRescheduleSaving ? "Salvando…" : "Confirmar reagendamento"}</button>
            </div>
          </div>;
        })()}
      </Modal>

      <Modal isOpen={Boolean(pendingCancel)} onClose={() => !cancelSaving && setPendingCancel(null)} title="Cancelar agendamento" maxWidth="md">
        {pendingCancel && <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm text-muted mt-1">
                  O agendamento de <strong>{pendingCancel.customer_name || "Cliente"}</strong> será marcado como cancelado. O histórico será preservado e a vaga ficará disponível.
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-line p-3 text-xs text-muted space-y-1">
              <div><strong>Serviço:</strong> {pendingCancel.service_name}</div>
              <div><strong>Profissional:</strong> {pendingCancel.professional_name}</div>
              <div><strong>Horário:</strong> {new Date(pendingCancel.start_at).toLocaleDateString("pt-BR", { timeZone: tenantTimezone })} às {formatTimeInTimezone(pendingCancel.start_at, tenantTimezone)}</div>
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" disabled={cancelSaving} onClick={() => setPendingCancel(null)} className="min-h-11 flex-1 py-2.5 rounded-xl bg-slate-100 text-muted text-sm font-semibold disabled:opacity-60">Manter</button>
              <button type="button" disabled={cancelSaving} onClick={confirmCancelAppointment} className="min-h-11 flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold transition-colors hover:bg-rose-700 disabled:cursor-wait disabled:opacity-60">{cancelSaving ? "Cancelando…" : "Confirmar cancelamento"}</button>
            </div>
          </div>}
      </Modal>

      <Modal isOpen={Boolean(reschedule)} onClose={() => !rescheduleBusy && setReschedule(null)} title="Reagendar atendimento" maxWidth="md" restoreFocusRef={appointmentActionRef}>
        {reschedule && <div className="space-y-4">
          <div className="rounded-xl border border-line bg-slate-50 p-3 text-sm text-ink">
            <p className="font-bold">{reschedule.app.customer_name || "Cliente"}</p>
            <p className="mt-1 text-xs text-muted">{reschedule.app.service_name} · horário atual {formatTimeInTimezone(reschedule.app.start_at, tenantTimezone)}</p>
          </div>
          <label className="block text-sm font-semibold text-ink">Data<input data-autofocus type="date" value={reschedule.date} onChange={(event) => setReschedule((current) => current && { ...current, date: event.target.value, time: "" })} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10" /></label>
          <label className="block text-sm font-semibold text-ink">Horário<select value={reschedule.time} onChange={(event) => setReschedule((current) => current && { ...current, time: event.target.value })} disabled={rescheduleSlotsLoading || rescheduleSlots.length === 0} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10"><option value="">{rescheduleSlotsLoading ? "Consultando horários…" : rescheduleSlots.length ? "Selecione um horário" : "Sem horários disponíveis para esta combinação"}</option>{rescheduleSlots.map((slot: any) => <option key={slot.time} value={slot.time}>{slot.time}</option>)}</select>{rescheduleSlotsLoading && <span className="mt-1 block text-xs text-muted">Verificando expediente, duração e conflitos…</span>}{!rescheduleSlotsLoading && rescheduleSlots.length === 0 && <span className="mt-1 block text-xs text-warning-dark">Escolha outra data ou profissional para encontrar uma vaga.</span>}</label>
          <label className="block text-sm font-semibold text-ink">Profissional<select value={reschedule.professionalId} onChange={(event) => setReschedule((current) => current && { ...current, professionalId: event.target.value, time: "" })} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/10">{professionals.map((professional) => <option key={professional.id} value={professional.id}>{professional.name}</option>)}</select></label>
          <p className="text-xs text-muted">O sistema valida expediente, folgas, duração e conflitos antes de confirmar.</p>
          {rescheduleError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-danger">{rescheduleError}</p>}
          <div className="flex gap-2"><button type="button" onClick={() => setReschedule(null)} disabled={rescheduleBusy} className="min-h-11 flex-1 rounded-xl border border-line px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Voltar</button><button type="button" onClick={() => void submitReschedule()} disabled={rescheduleBusy || rescheduleSlotsLoading || rescheduleSlots.length === 0 || !reschedule.date || !reschedule.time || !reschedule.professionalId} className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">{rescheduleBusy ? "Salvando…" : "Salvar novo horário"}</button></div>
        </div>}
      </Modal>

      {/* Manual create modal */}
      <Modal isOpen={manualOpen} onClose={() => setManualOpen(false)} title="Novo agendamento" maxWidth="md">
          <div className="space-y-4">
            <div className="space-y-3">
              <div>
                <label htmlFor="manual-professional" className="text-xs text-muted">Profissional</label>
                <select
                  id="manual-professional"
                  value={manualForm.professionalId}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, professionalId: e.target.value }))
                  }
                  className="min-h-11 w-full mt-1 bg-white border border-line rounded-xl px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="manual-service" className="text-xs text-muted">Serviço</label>
                <select
                  id="manual-service"
                  value={manualForm.serviceId}
                  onChange={(e) => setManualForm((f) => ({ ...f, serviceId: e.target.value }))}
                  className="min-h-11 w-full mt-1 bg-white border border-line rounded-xl px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.duration_minutes}min · {formatBRL(s.price_cents)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="manual-time" className="text-xs text-muted">Horário</label>
                <select
                  id="manual-time"
                  value={manualForm.time}
                  disabled={manualSlotsLoading || manualSlots.length === 0}
                  onChange={(e) => setManualForm((f) => ({ ...f, time: e.target.value }))}
                  className="min-h-11 w-full mt-1 bg-white border border-line rounded-xl px-3 py-2 text-sm text-ink disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                >
                  {manualSlotsLoading ? (
                    <option value="">Carregando horários...</option>
                  ) : manualSlots.length === 0 ? (
                    <option value="">Nenhum horário permitido</option>
                  ) : (
                    manualSlots.map((slot) => (
                      <option key={`${slot.professionalId}-${slot.startAt}`} value={slot.time}>
                        {slot.time}
                      </option>
                    ))
                  )}
                </select>
                <p className="text-[11px] text-disabled mt-1">
                  Exibimos somente horários compatíveis com expediente, almoço, duração do serviço, folgas, conflitos e regras de antecedência.
                </p>
              </div>
              <div>
                <label htmlFor="manual-customer-name" className="text-xs text-muted">Nome do cliente</label>
                <input
                  id="manual-customer-name"
                  autoComplete="name"
                  value={manualForm.customerName}
                  onChange={(e) =>
                    { setSelectedCustomerId(null); setManualForm((f) => ({ ...f, customerName: e.target.value })); }
                  }
                  className="min-h-11 w-full mt-1 bg-white border border-line rounded-xl px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                  placeholder="Nome completo"
                />
                {customerSearchBusy && <p className="mt-1 text-xs text-muted">Buscando clientes…</p>}
                {customerSuggestions.length > 0 && <div className="mt-1 max-h-40 overflow-auto rounded-lg border border-line bg-white shadow-sm">{customerSuggestions.map((customer) => <button key={customer.id} type="button" onClick={() => { setManualForm((current) => ({ ...current, customerName: customer.name, customerPhone: customer.phone || current.customerPhone })); setSelectedCustomerId(customer.id); setCustomerSuggestions([]); }} className="block min-h-11 w-full border-b border-line px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"><span className="block font-semibold">{customer.name}</span><span className="text-xs text-muted">{customer.phone}</span></button>)}</div>}
              </div>
              <div>
                <label htmlFor="manual-customer-phone" className="text-xs text-muted">WhatsApp</label>
                <input
                  id="manual-customer-phone"
                  type="tel"
                  autoComplete="tel"
                  value={manualForm.customerPhone}
                  onChange={(e) =>
                    { setSelectedCustomerId(null); setManualForm((f) => ({ ...f, customerPhone: e.target.value })); }
                  }
                  className="min-h-11 w-full mt-1 bg-white border border-line rounded-xl px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                  placeholder="+5511999999999"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setManualOpen(false)}
                className="min-h-11 flex-1 py-2.5 rounded-xl bg-slate-100 text-muted text-sm font-semibold"
              >
                Cancelar
              </button>
              <button
                onClick={handleManualCreate}
                disabled={manualSaving || manualSlotsLoading || manualSlots.length === 0 || !manualForm.time}
                className="min-h-11 flex-1 py-2.5 rounded-xl bg-brand hover:bg-brand-dark text-ink text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {manualSaving ? "Agendando…" : "Agendar"}
              </button>
            </div>
          </div>
      </Modal>
    </div>
  );
}
