import { useCallback, useEffect, useRef, useState } from "react";
import type { Professional, Service, TimeSlot } from "@/lib/types";
import { readApiResponse, SERVICES_PER_PAGE, todayInTimezone } from "./utils";

interface UsePublicBookingDataOptions {
  slug: string;
  selectedService: Service | null;
  selectedProfessionalId: string;
  resetSelectedService: (service: Service | null) => void;
}

/** Owns catalog, availability and public-page filtering state. */
export function usePublicBookingData({
  slug,
  selectedService,
  selectedProfessionalId,
  resetSelectedService,
}: UsePublicBookingDataOptions) {
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [catalogErrorCode, setCatalogErrorCode] = useState<string | null>(null);
  const [blockedTenant, setBlockedTenant] = useState<any>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [publicSettings, setPublicSettings] = useState<any>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("Todos");
  const [serviceSearch, setServiceSearch] = useState("");
  const [visibleServiceCount, setVisibleServiceCount] = useState(SERVICES_PER_PAGE);
  const [expandedServiceId, setExpandedServiceId] = useState<string | null>(null);
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [businessHours, setBusinessHours] = useState<any[]>([]);
  const [gallery, setGallery] = useState<any[]>([]);
  const [selectedDate, setSelectedDate] = useState(() => todayInTimezone("America/Sao_Paulo"));
  const initialDateResolved = useRef(false);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState("");
  const [nextLoading, setNextLoading] = useState(false);
  const [availableSlots, setAvailableSlots] = useState<TimeSlot[]>([]);

  const markTenantUnavailable = useCallback((nextTenant: unknown, message: string) => {
    setCatalogErrorCode("402");
    setBlockedTenant(nextTenant);
    setCatalogError(message);
  }, []);

  const loadTenantData = useCallback(async () => {
    try {
      setLoading(true);
      setCatalogError("");
      setCatalogErrorCode(null);
      setBlockedTenant(null);
      const response = await fetch(`/api/public/${slug}/catalog`, { cache: "no-store" });
      const data = await readApiResponse<any>(response);
      if (!response.ok) {
        if (response.status === 402) {
          setCatalogErrorCode("402");
          setBlockedTenant(data.tenant || null);
        }
        throw new Error(data.error || "Não foi possível carregar o estabelecimento.");
      }

      setTenant(data.tenant);
      setPublicSettings(data.settings || {
        online_booking_enabled: data.tenant?.onlineBookingEnabled !== false,
        show_prices_publicly: data.tenant?.showPricesPublicly !== false,
        collect_customer_email: Boolean(data.tenant?.collectCustomerEmail),
        require_customer_email: Boolean(data.tenant?.requireCustomerEmail),
      });
      setServices((data.services || []).map((service: any) => ({
        ...service,
        public_price_cents: service.price_cents ?? null,
      })));
      setSelectedCategory("Todos");
      setServiceSearch("");
      setVisibleServiceCount(SERVICES_PER_PAGE);
      setExpandedServiceId(null);
      setProfessionals(data.professionals || []);
      setBusinessHours(data.businessHours || []);
      setGallery(data.gallery || []);
      resetSelectedService(null);
    } catch (error) {
      console.error("Error loading tenant", error);
      setCatalogError(error instanceof Error ? error.message : "Não foi possível carregar o catálogo agora.");
    } finally {
      setLoading(false);
    }
  }, [resetSelectedService, slug]);

  useEffect(() => {
    void loadTenantData();
  }, [loadTenantData]);

  useEffect(() => {
    if (!selectedService || !selectedDate) return;
    const service = selectedService;
    let cancelled = false;

    async function loadSlots() {
      try {
        setSlotsLoading(true);
        setSlotsError("");
        const response = await fetch(
          `/api/public/${slug}/slots?serviceId=${service.id}&professionalId=${selectedProfessionalId}&date=${selectedDate}`
        );
        const data = await readApiResponse<any>(response);
        if (cancelled) return;
        if (response.status === 402) {
          markTenantUnavailable(data.tenant || tenant, data.error || "Esta agenda está temporariamente indisponível.");
          return;
        }
        if (!response.ok) {
          setAvailableSlots([]);
          setSlotsError(data.error || "Não foi possível carregar os horários. Escolha outro dia para tentar novamente.");
          return;
        }

        const slots = data.slots || [];
        setAvailableSlots(slots);
        if (!initialDateResolved.current && slots.length === 0) {
          initialDateResolved.current = true;
          const nextResponse = await fetch(
            `/api/public/${slug}/next-available?serviceId=${service.id}&professionalId=${selectedProfessionalId}&from=${selectedDate}`
          );
          const nextData = await nextResponse.json();
          if (!cancelled && nextResponse.status === 402) {
            markTenantUnavailable(nextData.tenant || tenant, nextData.error || "Esta agenda está temporariamente indisponível.");
            return;
          }
          if (!cancelled && nextResponse.ok && nextData.date && nextData.date !== selectedDate) {
            setSelectedDate(nextData.date);
            setAvailableSlots(nextData.slots || []);
          }
        } else if (!initialDateResolved.current) {
          initialDateResolved.current = true;
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Error loading slots", error);
          setAvailableSlots([]);
          setSlotsError("Não foi possível carregar os horários. Escolha outro dia para tentar novamente.");
        }
      } finally {
        if (!cancelled) setSlotsLoading(false);
      }
    }

    void loadSlots();
    return () => { cancelled = true; };
  }, [markTenantUnavailable, selectedDate, selectedProfessionalId, selectedService, slug, tenant]);

  const findNextAvailable = useCallback(async () => {
    if (!selectedService || nextLoading) return;
    setNextLoading(true);
    setSlotsError("");
    try {
      const response = await fetch(
        `/api/public/${slug}/next-available?serviceId=${selectedService.id}&professionalId=${selectedProfessionalId}&from=${selectedDate}`,
        { cache: "no-store" }
      );
      const data = await readApiResponse<{ date?: string; error?: string }>(response);
      if (!response.ok) throw new Error(data.error || "Não foi possível encontrar a próxima vaga.");
      if (data.date && data.date !== selectedDate) setSelectedDate(data.date);
      else setSlotsError("Nenhuma vaga encontrada no período disponível.");
    } catch (cause) {
      setSlotsError(cause instanceof Error ? cause.message : "Não foi possível encontrar a próxima vaga.");
    } finally {
      setNextLoading(false);
    }
  }, [nextLoading, selectedDate, selectedProfessionalId, selectedService, slug]);

  return {
    loading, catalogError, setCatalogError, catalogErrorCode, blockedTenant,
    tenant, publicSettings, services, selectedCategory, setSelectedCategory,
    serviceSearch, setServiceSearch, visibleServiceCount, setVisibleServiceCount,
    expandedServiceId, setExpandedServiceId, professionals, businessHours,
    gallery, selectedDate, setSelectedDate, slotsLoading, slotsError, setSlotsError,
    nextLoading, availableSlots, findNextAvailable, markTenantUnavailable,
    reloadCatalog: loadTenantData,
  };
}
