"use client";
import { CorporateIconPicker, iconUrlToFile } from "@/components/forms/corporate-icon-picker";
import { FloatingSaveButton } from "@/components/forms/floating-save-button";
import { SettingToggle } from "@/components/forms/setting-toggle";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, CreditCard, Palette, Clock, Check, Utensils, Upload, Trash2, Lock, Globe2, UserRound } from "lucide-react";
import { Tenant, TenantBusinessHour } from "@/lib/types";
import { THEME_PRESETS, ThemePreset } from "@/lib/themes";
import { validateScheduleWindow } from "@/lib/schedule";

const DAYS_NAMES = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

function minuteTime(value?: string | null): string {
  return value && /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
    ? value.slice(0, 5)
    : "";
}

export default function ConfiguracoesPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [loadError, setLoadError] = useState("");

  const [formData, setFormData] = useState({
    name: "",
    slug: "",
    description: "",
    slot_step_minutes: 30,
    min_lead_hours: 2,
    max_lead_days: 60,
    primary_color: "#71e587",
    theme_preset: "default-green",
    address_postal_code: "",
    address_street: "",
    address_number: "",
    address_complement: "",
    address_neighborhood: "",
    address_city: "",
    address_state: "",
    address_latitude: null as number | null,
    address_longitude: null as number | null,
  });
  const [cepStatus, setCepStatus] = useState("");
  const [locationStatus, setLocationStatus] = useState("");
  const [locationBusy, setLocationBusy] = useState(false);
  const [slugCheck, setSlugCheck] = useState<"idle" | "checking" | "available" | "taken" | "invalid" | "error">("idle");

  const [businessHours, setBusinessHours] = useState<TenantBusinessHour[]>([]);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoRemoval, setPendingLogoRemoval] = useState(false);
  const [galleryImages, setGalleryImages] = useState<Array<{ id: string; url: string; size_bytes: number }>>([]);
  const [galleryBusy, setGalleryBusy] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const [selectedCorporateIcon, setSelectedCorporateIcon] = useState("");
  const [savingAll, setSavingAll] = useState(false);
  const [publicDisplayName, setPublicDisplayName] = useState("");
  const [tenantSettings, setTenantSettings] = useState({
    online_booking_enabled: true,
    show_prices_publicly: true,
    show_professional_bios: true,
    allow_customer_cancellation: true,
    allow_customer_reschedule: false,
    collect_customer_email: false,
    require_customer_email: false,
    google_review_prompt_enabled: false,
    google_review_url: "",
  });
  const [planCapabilities, setPlanCapabilities] = useState<Record<string, boolean>>({});
  const savedSnapshot = useRef<string | null>(null);
  const draftSnapshot = JSON.stringify({ formData, businessHours, publicDisplayName, tenantSettings });
  const hasUnsavedChanges = savedSnapshot.current !== null && (draftSnapshot !== savedSnapshot.current || Boolean(pendingLogoFile || pendingLogoRemoval));
  const canCustomizeBranding = Boolean(tenant);
  const canCustomizeSlug = canCustomizeBranding;

  useEffect(() => {
    if (!tenant || !canCustomizeSlug || formData.slug === tenant.slug) { setSlugCheck("idle"); return; }
    const controller = new AbortController();
    setSlugCheck("checking");
    const timer = window.setTimeout(async () => {
      try {
        const response = await panelFetch(`/api/painel/settings/slug-check?slug=${encodeURIComponent(formData.slug)}`, { cache: "no-store", signal: controller.signal });
        const result = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        setSlugCheck(result.status || "error");
      } catch { if (!controller.signal.aborted) setSlugCheck("error"); }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [formData.slug, tenant?.slug, canCustomizeSlug]);

  useEffect(() => {
    if (!loading && tenant && savedSnapshot.current === null) savedSnapshot.current = draftSnapshot;
  }, [loading, tenant, draftSnapshot]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    async function loadSettings() {
      try {
        setLoading(true);
        const res = await panelFetch("/api/painel/settings");
        const data = await res.json();
        if (!res.ok || !data.tenant) throw new Error(data.error || "Não foi possível carregar as configurações.");
        if (data.tenant) {
          setTenant(data.tenant);
          setFormData({
            name: data.tenant.name,
            slug: data.tenant.slug,
            description: data.tenant.description || "",
            slot_step_minutes: data.tenant.slot_step_minutes,
            min_lead_hours: data.tenant.min_lead_hours,
            max_lead_days: data.tenant.max_lead_days,
            primary_color: data.tenant.primary_color || "#71e587",
            theme_preset: data.tenant.theme_preset || "default-green",
            address_postal_code: data.tenant.address_postal_code || "",
            address_street: data.tenant.address_street || "",
            address_number: data.tenant.address_number || "",
            address_complement: data.tenant.address_complement || "",
            address_neighborhood: data.tenant.address_neighborhood || "",
            address_city: data.tenant.address_city || "",
            address_state: data.tenant.address_state || "",
            address_latitude: data.tenant.address_latitude ?? null,
            address_longitude: data.tenant.address_longitude ?? null,
          });
          const publicLogoVersion = data.tenant.public_logo_updated_at
            ? new Date(data.tenant.public_logo_updated_at).getTime()
            : null;
          setLogoUrl(publicLogoVersion
            ? `/api/public/${encodeURIComponent(data.tenant.slug)}/branding/logo?v=${publicLogoVersion}`
            : data.tenant.logo_url || "");
          const coverResponse = await panelFetch("/api/painel/branding/cover", { cache: "no-store" });
          setCoverUrl(coverResponse.ok ? `/api/painel/branding/cover?v=${Date.now()}` : "");
          setPublicDisplayName(data.tenant.public_display_name || "");
        }
        const galleryResponse = await panelFetch("/api/painel/branding/gallery", { cache: "no-store" });
        const galleryData = await galleryResponse.json().catch(() => ({}));
        if (galleryResponse.ok) setGalleryImages(galleryData.images || []);
        else if (galleryResponse.status !== 404) setGalleryError(galleryData.error || "Não foi possível carregar as fotos da página.");
        if (data.tenantSettings) setTenantSettings((prev) => ({ ...prev, ...data.tenantSettings }));
        if (data.plan?.capabilities) setPlanCapabilities(data.plan.capabilities);

        if (Array.isArray(data.businessHours) && data.businessHours.length > 0) {
          setBusinessHours(data.businessHours.map((hour: TenantBusinessHour) => ({
            ...hour,
            open_time: minuteTime(hour.open_time),
            close_time: minuteTime(hour.close_time),
            break_start_time: minuteTime(hour.break_start_time),
            break_end_time: minuteTime(hour.break_end_time),
          })));
        } else {
          // Initialize 7 days default
          const initial: TenantBusinessHour[] = [];
          for (let d = 0; d <= 6; d++) {
            initial.push({
              tenant_id: data.tenant?.id || "",
              day_of_week: d,
              is_open: d !== 0,
              open_time: "09:00",
              close_time: "19:00",
              break_start_time: "12:00",
              break_end_time: "13:00",
            });
          }
          setBusinessHours(initial);
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Não foi possível carregar as configurações.");
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  const compressLogo = async (file: File): Promise<Blob> => {
    const bitmap = await createImageBitmap(file);
    const maxSide = 512;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível processar a imagem.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    for (const quality of [0.78, 0.65, 0.52, 0.42]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality)
      );
      if (blob && blob.size <= 200_000) return blob;
    }
    throw new Error("Não foi possível reduzir a imagem para o limite de 200 KB.");
  };

  const compressCover = async (file: File): Promise<Blob> => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Selecione uma imagem JPG, PNG ou WebP.");
    const bitmap = await createImageBitmap(file);
    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); throw new Error("Não foi possível processar a capa."); }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
    for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob && blob.size <= 500_000) return blob;
    }
    throw new Error("Não foi possível reduzir a capa para 500 KB.");
  };

  const handleCoverUpload = async (file?: File) => {
    if (!file || coverBusy) return;
    setCoverBusy(true); setCoverError("");
    try {
      const compressed = await compressCover(file);
      const form = new FormData(); form.append("file", compressed, "capa.webp");
      const response = await panelFetch("/api/painel/branding/cover", { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a capa.");
      setCoverUrl(data.coverUrl);
    } catch (error) { setCoverError(error instanceof Error ? error.message : "Não foi possível salvar a capa."); }
    finally { setCoverBusy(false); }
  };

  const removeCover = async () => {
    setCoverBusy(true); setCoverError("");
    try {
      const response = await panelFetch("/api/painel/branding/cover", { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível remover a capa.");
      setCoverUrl("");
    } catch (error) { setCoverError(error instanceof Error ? error.message : "Não foi possível remover a capa."); }
    finally { setCoverBusy(false); }
  };

  const compressGalleryImage = async (file: File): Promise<Blob> => {
    const bitmap = await createImageBitmap(file);
    const side = 512;
    const cropSide = Math.min(bitmap.width, bitmap.height);
    const sx = Math.floor((bitmap.width - cropSide) / 2);
    const sy = Math.floor((bitmap.height - cropSide) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d");
    if (!ctx) { bitmap.close(); throw new Error("Não foi possível processar a imagem."); }
    ctx.drawImage(bitmap, sx, sy, cropSide, cropSide, 0, 0, side, side);
    bitmap.close();
    for (const quality of [0.78, 0.65, 0.52, 0.42, 0.32]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob && blob.size <= 100_000) return blob;
    }
    throw new Error("Não foi possível reduzir a imagem para o limite de 100 KB.");
  };

  const uploadGalleryImages = async (files: FileList | null) => {
    if (!files?.length || galleryBusy) return;
    setGalleryBusy(true);
    setGalleryError("");
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) throw new Error("Selecione imagens PNG, JPG ou WebP.");
        if (galleryImages.length >= 6) throw new Error("A galeria permite até 6 fotos.");
        const compressed = await compressGalleryImage(file);
        const form = new FormData();
        form.append("file", compressed, "foto.webp");
        const response = await panelFetch("/api/painel/branding/gallery", { method: "POST", body: form });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Não foi possível salvar a foto.");
        setGalleryImages((current) => [...current, data.image]);
        const imageCheck = await fetch(data.image.url, { cache: "no-store" });
        if (!imageCheck.ok) {
          setGalleryError("A foto foi salva, mas não pôde ser exibida. Tente removê-la pela miniatura e envie novamente. Se o problema continuar, fale com o suporte.");
          continue;
        }
      }
    } catch (error) { setGalleryError(error instanceof Error ? error.message : "Não foi possível salvar as fotos."); }
    finally { setGalleryBusy(false); }
  };

  const removeGalleryImage = async (id: string) => {
    setGalleryBusy(true);
    setGalleryError("");
    try {
      const response = await panelFetch(`/api/painel/branding/gallery?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível remover a foto.");
      setGalleryImages((current) => current.filter((image) => image.id !== id));
    } catch (error) { setGalleryError(error instanceof Error ? error.message : "Não foi possível remover a foto."); }
    finally { setGalleryBusy(false); }
  };

  const handleLogoUpload = (file?: File) => {
    if (!file || !canCustomizeBranding) return;
    setLogoError("");
    if (!file.type.startsWith("image/")) { setLogoError("Selecione uma imagem PNG, JPG ou WebP."); return; }
    setSelectedCorporateIcon("");
    setPendingLogoRemoval(false);
    setPendingLogoFile(file);
    setLogoUrl(URL.createObjectURL(file));
  };

  const handleLogoRemove = () => {
    if (!canCustomizeBranding) return;
    setLogoError("");
    setPendingLogoFile(null);
    setPendingLogoRemoval(true);
    setSelectedCorporateIcon("");
    setLogoUrl("");
  };

  const handleCorporateIconSelect = async (url: string) => {
    setLogoBusy(true);
    setLogoError("");
    try {
      const file = await iconUrlToFile(url);
      setSelectedCorporateIcon(url);
      setPendingLogoFile(file);
      setPendingLogoRemoval(false);
      setLogoUrl(url);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : "Não foi possível carregar o ícone.");
    } finally {
      setLogoBusy(false);
    }
  };

  const saveLogoChange = async () => {
    if (pendingLogoRemoval) {
      const response = await panelFetch("/api/painel/branding/logo", { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível remover a imagem.");
      return false;
    }
    if (!pendingLogoFile) return null;
    const compressed = await compressLogo(pendingLogoFile);
    const form = new FormData();
    form.append("file", compressed, "logo.webp");
    const response = await panelFetch("/api/painel/branding/logo", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Não foi possível salvar a imagem.");
    setLogoUrl(`${data.logoUrl}?v=${Date.now()}`);
    return true;
  };

  const handleSelectPreset = (preset: ThemePreset) => {
    setFormData((prev) => ({
      ...prev,
      primary_color: preset.primaryColor,
      theme_preset: preset.id,
    }));
  };

  const updateBusinessHour = (dayIndex: number, field: keyof TenantBusinessHour, value: any) => {
    setBusinessHours((prev) => {
      const updated = [...prev];
      const targetIndex = updated.findIndex((h) => h.day_of_week === dayIndex);
      if (targetIndex !== -1) {
        updated[targetIndex] = { ...updated[targetIndex], [field]: value };
      }
      return updated;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAll || logoBusy) return;
    setSavingAll(true);
    setSaved(false);
    setSaveError("");
    try {
      const preparedBusinessHours = businessHours.map((hour) => ({
        day_of_week: hour.day_of_week,
        is_open: hour.is_open,
        open_time: minuteTime(hour.open_time),
        close_time: minuteTime(hour.close_time),
        break_start_time: minuteTime(hour.break_start_time) || null,
        break_end_time: minuteTime(hour.break_end_time) || null,
      }));
      for (const hour of preparedBusinessHours) {
        if (!hour.open_time || !hour.close_time) {
          throw new Error(`${DAYS_NAMES[hour.day_of_week]}: informe horários válidos de abertura e fechamento.`);
        }
        const error = validateScheduleWindow({
          isWorking: hour.is_open,
          startTime: hour.open_time,
          endTime: hour.close_time,
          breakStartTime: hour.break_start_time,
          breakEndTime: hour.break_end_time,
        });
        if (error) throw new Error(`${DAYS_NAMES[hour.day_of_week]}: ${error}`);
      }
      if (formData.slug !== tenant?.slug && slugCheck !== "available") throw new Error("Verifique a disponibilidade do novo endereço antes de salvar.");
      const logoChanged = await saveLogoChange();
      if (logoChanged !== null) {
        const updatedAt = Date.now();
        window.dispatchEvent(new CustomEvent("folhaagenda:branding-updated", { detail: { hasLogo: logoChanged, updatedAt } }));
        setPendingLogoFile(null);
        setPendingLogoRemoval(false);
        if (!logoChanged) setSelectedCorporateIcon("");
      }

      const res = await panelFetch("/api/painel/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          public_display_name: publicDisplayName,
          businessHours: preparedBusinessHours,
          tenantSettings: {
            online_booking_enabled: tenantSettings.online_booking_enabled,
            show_prices_publicly: tenantSettings.show_prices_publicly,
            show_professional_bios: tenantSettings.show_professional_bios,
            allow_customer_cancellation: tenantSettings.allow_customer_cancellation,
            allow_customer_reschedule: tenantSettings.allow_customer_reschedule,
            collect_customer_email: tenantSettings.collect_customer_email,
            require_customer_email: tenantSettings.require_customer_email,
            google_review_prompt_enabled: tenantSettings.google_review_prompt_enabled,
            google_review_url: tenantSettings.google_review_url,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível salvar as configurações.");
      }

      setSaved(true);
      savedSnapshot.current = draftSnapshot;
      window.setTimeout(() => setSaved(false), 3000);

      if (data.tenant?.slug && data.tenant.slug !== window.location.pathname.split("/")[2]) {
        window.location.assign(`/painel/${encodeURIComponent(data.tenant.slug)}/configuracoes`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Não foi possível salvar as configurações.";
      setSaveError(message);
      if (pendingLogoFile || pendingLogoRemoval) setLogoError(message);
    } finally {
      setSavingAll(false);
    }
  };

  const applyDefaultBusinessHours = () => {
    setBusinessHours((prev) =>
      prev.map((h) => ({
        ...h,
        is_open: h.day_of_week !== 0,
        open_time: "09:00",
        close_time: "19:00",
        break_start_time: "12:00",
        break_end_time: "13:00",
      }))
    );
  };

  const lookupCep = async (value: string) => {
    const cep = value.replace(/\D/g, "");
    if (cep.length !== 8) { setCepStatus(""); return; }
    setCepStatus("Consultando CEP…");
    try {
      const response = await fetch(`/api/endereco/cep/${cep}`, { cache: "force-cache" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível consultar o CEP.");
      setFormData((current) => ({ ...current, address_postal_code: cep, address_street: data.street, address_complement: data.complement || current.address_complement, address_neighborhood: data.neighborhood, address_city: data.city, address_state: data.state, address_latitude: null, address_longitude: null }));
      setCepStatus("CEP encontrado. Confira os dados e informe o número do imóvel.");
    } catch (error) { setCepStatus(error instanceof Error ? error.message : "Falha na consulta. Preencha o endereço manualmente."); }
  };

  const captureEstablishmentLocation = () => {
    if (!navigator.geolocation) { setLocationStatus("Este aparelho não oferece localização por GPS."); return; }
    setLocationBusy(true); setLocationStatus("Aguardando autorização de localização…");
    navigator.geolocation.getCurrentPosition((position) => {
      setFormData((current) => ({ ...current, address_latitude: position.coords.latitude, address_longitude: position.coords.longitude }));
      setLocationStatus("Ponto salvo no formulário. Salve as alterações para publicar a localização.");
      setLocationBusy(false);
    }, (error) => {
      setLocationStatus(error.code === error.PERMISSION_DENIED ? "Permita a localização no navegador para marcar o estabelecimento." : "Não conseguimos obter a localização. Tente novamente no próprio estabelecimento.");
      setLocationBusy(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };

  const applyMondayToWeekdays = () => {
    const monday = businessHours.find((hour) => hour.day_of_week === 1);
    if (!monday) return;
    setBusinessHours((prev) => prev.map((hour) => hour.day_of_week >= 1 && hour.day_of_week <= 5
      ? { ...hour, is_open: monday.is_open, open_time: monday.open_time, close_time: monday.close_time, break_start_time: monday.break_start_time, break_end_time: monday.break_end_time }
      : hour));
  };

  if (loading) return <div role="status" className="rounded-2xl border border-line bg-white p-8 text-sm text-muted">Carregando configurações…</div>;
  if (loadError) return <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-danger"><p className="font-semibold">Não foi possível carregar as configurações.</p><p className="mt-2">{loadError}</p><button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-11 rounded-xl bg-white px-4 font-semibold text-danger">Tentar novamente</button></div>;

  return (
    <div className="max-w-4xl space-y-6 pb-28">
      <div>
        <h1 className="text-2xl font-bold text-ink tracking-tight">Configurações</h1>
        <p className="mt-1 text-sm text-muted">
          Ajuste horários, página pública, dados do cliente e identidade visual do estabelecimento.
        </p>
      </div>
      <nav aria-label="Ir para uma seção das configurações" className="flex gap-2 overflow-x-auto pb-1">
        {[["Horários", "horarios"], ["Identidade visual", "identidade-visual"], ["Fotos", "galeria-publica"], ["Agenda pública", "agenda-publica"], ["Avaliações", "google-review-settings"], ["Dados do cliente", "dados-cliente"], ["Dados gerais", "all-config-form"], ["Plano", "plano-config"]].map(([label, id]) => (
          <a key={id} href={`#${id}`} className="inline-flex min-h-11 shrink-0 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-brand-ink transition hover:bg-brand-soft">{label}</a>
        ))}
      </nav>
      {hasUnsavedChanges && <p role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">Alterações não salvas.</p>}
      {saved && <p role="status" className="flex items-center gap-2 rounded-2xl border border-brand/20 bg-brand-soft px-4 py-3 text-sm font-semibold text-brand-ink"><CheckCircle2 className="h-4 w-4 shrink-0" />Alterações salvas.</p>}
      {saveError && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-danger">{saveError}</p>}

      {/* 1. HORÁRIO DE FUNCIONAMENTO E ALMOÇO DO NEGÓCIO */}
      <div id="horarios" className="scroll-mt-40 bg-white border border-line rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-slate-100 text-brand-ink flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">Horário de Funcionamento & Almoço do Negócio</h2>
              <p className="text-xs text-muted">
                Horário padrão da casa. Profissionais sem horário próprio seguirão estas regras automaticamente.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={applyDefaultBusinessHours}
            className="min-h-11 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-muted text-xs font-semibold border border-line transition"
          >
            Restaurar Padrão (Seg a Sáb 09h-19h / Almoço 12h-13h)
          </button>
          <button type="button" onClick={applyMondayToWeekdays} className="min-h-11 rounded-xl border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas">Aplicar segunda a sexta</button>
        </div>

        {/* Grade Semanal */}
        <div className="space-y-3">
          {DAYS_NAMES.map((dayName, dayIndex) => {
            const hour = businessHours.find((h) => h.day_of_week === dayIndex) || {
              day_of_week: dayIndex,
              is_open: dayIndex !== 0,
              open_time: "09:00",
              close_time: "19:00",
              break_start_time: "12:00",
              break_end_time: "13:00",
            };
            const hasBreak = Boolean(hour.break_start_time && hour.break_end_time);

            return (
              <div
                key={dayIndex}
                className={`p-3.5 rounded-2xl border transition flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                  hour.is_open
                    ? "bg-canvas/80 border-line"
                    : "bg-canvas/30 border-line/40 opacity-60"
                }`}
              >
                <div className="flex items-center gap-3 min-w-[160px]">
                  <input
                    type="checkbox"
                    id={`day-${dayIndex}`}
                    checked={hour.is_open}
                    onChange={(e) => updateBusinessHour(dayIndex, "is_open", e.target.checked)}
                    className="w-4 h-4 rounded border-line text-brand-ink focus:ring-0 bg-white"
                  />
                  <label htmlFor={`day-${dayIndex}`} className="inline-flex min-h-11 items-center text-sm font-bold text-ink cursor-pointer select-none">
                    {dayName}
                  </label>
                  {!hour.is_open && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-muted font-medium">
                      Fechado
                    </span>
                  )}
                </div>

                {hour.is_open ? (
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    {/* Horário de Funcionamento */}
                    <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-line">
                      <span className="text-muted text-xs">Aberto:</span>
                      <input
                        type="time"
                        aria-label={`${dayName}: abertura`}
                        value={hour.open_time}
                        onChange={(e) => updateBusinessHour(dayIndex, "open_time", e.target.value)}
                        className="bg-transparent text-ink font-mono focus:outline-none"
                      />
                      <span className="text-disabled">até</span>
                      <input
                        type="time"
                        aria-label={`${dayName}: fechamento`}
                        value={hour.close_time}
                        onChange={(e) => updateBusinessHour(dayIndex, "close_time", e.target.value)}
                        className="bg-transparent text-ink font-mono focus:outline-none"
                      />
                    </div>

                    {/* Horário de Almoço */}
                    <div className="flex items-center gap-2 bg-white px-2.5 py-1.5 rounded-xl border border-line">
                      <label className="flex min-h-11 items-center gap-1.5 text-muted text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={hasBreak}
                          onChange={(e) => {
                            if (e.target.checked) {
                              updateBusinessHour(dayIndex, "break_start_time", "12:00");
                              updateBusinessHour(dayIndex, "break_end_time", "13:00");
                            } else {
                              updateBusinessHour(dayIndex, "break_start_time", "");
                              updateBusinessHour(dayIndex, "break_end_time", "");
                            }
                          }}
                          className="w-3.5 h-3.5 rounded border-line text-amber-500 focus:ring-0 bg-canvas"
                        />
                        <Utensils className="w-3 h-3 text-warning-dark" />
                        Almoço
                      </label>
                      {hasBreak ? (
                        <>
                          <input
                            type="time"
                            aria-label={`${dayName}: início do almoço`}
                            value={hour.break_start_time || ""}
                            onChange={(e) => updateBusinessHour(dayIndex, "break_start_time", e.target.value)}
                            className="bg-transparent text-warning-dark font-mono focus:outline-none"
                          />
                          <span className="text-disabled">até</span>
                          <input
                            type="time"
                            aria-label={`${dayName}: fim do almoço`}
                            value={hour.break_end_time || ""}
                            onChange={(e) => updateBusinessHour(dayIndex, "break_end_time", e.target.value)}
                            className="bg-transparent text-warning-dark font-mono focus:outline-none"
                          />
                        </>
                      ) : (
                        <span className="text-disabled italic">Sem intervalo</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-disabled italic">Sem agendamentos neste dia</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. IDENTIDADE VISUAL & TEMA */}
      <div id="identidade-visual" className="scroll-mt-40 bg-white border border-line rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-3 border-b border-line pb-4">
          <div className="w-8 h-8 rounded-xl bg-slate-100 text-brand-ink flex items-center justify-center">
            <Palette className="w-4 h-4" />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-bold text-ink">Identidade Visual da sua Página</h2>
            <p className="text-xs text-muted mt-1">
              {canCustomizeBranding
                ? "Personalize sua página pública com sua marca e uma das paletas oficiais."
                : "A identidade visual personalizada está disponível em todos os planos."}
            </p>
          </div>
          {!canCustomizeBranding && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-muted">
              <Lock className="h-3 w-3" /> Profissional+
            </span>
          )}
        </div>

        <section className="space-y-3 rounded-2xl border border-line bg-canvas/50 p-4">
          <div><h3 className="text-sm font-bold text-ink">Capa da página pública</h3><p className="mt-1 text-xs text-muted">Imagem horizontal recomendada · JPG, PNG ou WebP · até 500 KB após otimização.</p></div>
          {coverUrl && <img src={coverUrl} alt="Prévia da capa pública" className="h-36 w-full rounded-xl object-cover sm:h-48" />}
          <div className="flex flex-wrap gap-2">
            <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-white ${coverBusy ? "pointer-events-none opacity-50" : ""}`}><Upload className="h-3.5 w-3.5" />{coverBusy ? "Processando…" : coverUrl ? "Substituir capa" : "Enviar capa"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={coverBusy} onChange={(event) => { void handleCoverUpload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /></label>
            {coverUrl && <button type="button" onClick={() => void removeCover()} disabled={coverBusy} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-xs font-bold text-muted disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Remover</button>}
          </div>
          {coverError && <p role="alert" className="text-xs font-semibold text-danger">{coverError}</p>}
        </section>

        <div className={`grid gap-5 ${canCustomizeBranding ? "md:grid-cols-[220px_1fr]" : ""}`}>
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-muted uppercase">Foto do negócio</label>
            <div className="relative grid h-36 w-36 place-items-center overflow-hidden rounded-3xl border border-line bg-canvas">
              {logoUrl ? (
                <img src={logoUrl} alt="Logo do estabelecimento" className="h-full w-full object-contain" />
              ) : (
                <div className="text-center px-4">
                  <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink font-black">
                    {(tenant?.name || "FA").slice(0, 2).toUpperCase()}
                  </div>
                  <p className="mt-2 text-xs text-muted">Logo padrão</p>
                </div>
              )}
              {!canCustomizeBranding && (
                <div className="absolute inset-0 grid place-items-center bg-white/75">
                  <Lock className="h-5 w-5 text-muted" />
                </div>
              )}
            </div>
            {canCustomizeBranding && (
              <div className="flex flex-wrap gap-2">
                <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-ink px-3 py-2 text-xs font-bold text-white ${logoBusy ? "opacity-50 pointer-events-none" : ""}`}>
                  <Upload className="h-3.5 w-3.5" />
                  {logoBusy ? "Processando..." : "Enviar foto"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={logoBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.currentTarget.value = "";
                    handleLogoUpload(file);
                  }}
                  />
                </label>
                {logoUrl && (
                <button type="button" onClick={handleLogoRemove} disabled={logoBusy || savingAll} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-bold text-muted hover:bg-canvas disabled:opacity-50">
                  <Trash2 className="h-3.5 w-3.5" /> Remover
                </button>
                )}
              </div>
            )}
            <p className="max-w-xs text-xs leading-4 text-muted">
              A imagem é redimensionada para no máximo 512 px e convertida para WebP antes do upload. Limite final: 200 KB.
            </p>
            {logoError && <p className="text-xs text-danger">{logoError}</p>}
          </div>

          <div className="space-y-5">
            <div>
              <label htmlFor="config-public-name" className="block text-xs font-semibold text-muted uppercase mb-2">Nome exibido na página pública</label>
              <input
                id="config-public-name"
                type="text"
                value={canCustomizeBranding ? publicDisplayName : (tenant?.name || "")}
                disabled={!canCustomizeBranding}
                onChange={(e) => setPublicDisplayName(e.target.value)}
                maxLength={120}
                placeholder={tenant?.name || "Nome do estabelecimento"}
                className="w-full rounded-xl border border-line bg-canvas px-3 py-3 text-xs text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:cursor-not-allowed disabled:opacity-60"
              />
              <p className="mt-1.5 text-xs text-muted">
                {canCustomizeBranding
                  ? "Você pode usar um nome comercial diferente do nome cadastrado."
                  : "Você pode personalizar o nome exibido na página pública."}
              </p>
            </div>

            <fieldset>
              <legend className="block text-xs font-semibold text-muted uppercase mb-3">Paletas oficiais</legend>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {THEME_PRESETS.map((preset) => {
                  const isSelected = formData.theme_preset === preset.id;
                  return (
                    <label
                      key={preset.id}
                      className={`min-h-11 p-3 rounded-2xl border text-left transition flex items-center gap-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand ${
                        isSelected ? "bg-white border-brand shadow-brand" : "bg-canvas/60 border-line"
                      } ${!canCustomizeBranding ? "cursor-not-allowed opacity-45" : "hover:border-brand/40"}`}
                    >
                      <input
                        type="radio"
                        name="config-theme-preset"
                        value={preset.id}
                        checked={isSelected}
                        disabled={!canCustomizeBranding}
                        onChange={() => handleSelectPreset(preset)}
                        className="sr-only"
                      />
                      <span
                        className="w-7 h-7 rounded-full shadow-sm flex-shrink-0 grid place-items-center"
                        style={{ backgroundColor: preset.primaryColor }}
                        aria-hidden="true"
                      >
                        {isSelected && canCustomizeBranding && <Check className="w-3.5 h-3.5 text-ink" />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-ink truncate">{preset.name.split("(")[0]}</span>
                        <span className="block text-xs text-disabled font-mono">{preset.primaryColor}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-3 text-xs text-muted">
                Para manter consistência visual, o FolhaAgenda oferece somente paletas prontas. HEX personalizado não está disponível.
              </p>
            </fieldset>

            {canCustomizeBranding && <CorporateIconPicker kind="estabelecimento" busy={logoBusy || savingAll} selectedUrl={selectedCorporateIcon} draft={Boolean(pendingLogoFile || pendingLogoRemoval)} onSelect={(url) => { void handleCorporateIconSelect(url); }} />}
            {(pendingLogoFile || pendingLogoRemoval) && <p role="status" className="text-xs font-semibold text-amber-800">Prévia não salva. Clique em “Salvar alterações” para aplicar.</p>}

            {!canCustomizeBranding && (
              <div className="rounded-2xl border border-line bg-canvas p-4">
                <p className="text-xs font-bold text-ink">Quer personalizar sua página?</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Faça upgrade para o <strong>Profissional</strong> para liberar foto, nome público e paletas de cores. <a href={panelPath("/painel/plano")} className="font-bold text-brand-ink underline">Ver planos</a>
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      <section id="galeria-publica" aria-labelledby="gallery-heading" className="scroll-mt-40 rounded-3xl border border-line bg-white p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3 border-b border-line pb-4">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand-ink"><Upload className="h-4 w-4" /></div>
          <div><h2 id="gallery-heading" className="text-base font-bold text-ink">Fotos do estabelecimento</h2><p className="mt-1 text-xs leading-5 text-muted">Adicione imagens para apresentar o espaço e os serviços na página pública de agendamento. Até 6 fotos quadradas; cada uma é convertida para WebP 512 × 512 px e limitada a 100 KB.</p></div>
        </div>
        <div className="flex flex-wrap gap-3">
          {galleryImages.map((image) => <div key={image.id} className="relative h-28 w-28 overflow-hidden rounded-xl border border-line bg-slate-100 sm:h-32 sm:w-32"><img src={image.url} alt="Foto cadastrada do estabelecimento" onError={() => setGalleryError("Uma foto cadastrada não pôde ser carregada. Você pode removê-la pelo botão na miniatura e tentar enviá-la novamente depois de corrigir o carregamento.")} className="h-full w-full object-cover" /><button type="button" aria-label="Remover foto da galeria" onClick={() => void removeGalleryImage(image.id)} disabled={galleryBusy || savingAll} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-lg bg-white/95 text-red-700 shadow disabled:opacity-50"><Trash2 className="h-4 w-4" /></button></div>)}
          {galleryImages.length < 6 && <label className={`grid h-28 w-28 cursor-pointer place-items-center rounded-xl border border-dashed border-brand bg-brand-soft text-center text-xs font-bold text-brand-ink sm:h-32 sm:w-32 ${galleryBusy ? "pointer-events-none opacity-50" : ""}`}><span><Upload className="mx-auto mb-2 h-5 w-5" />{galleryBusy ? "Processando…" : "Adicionar fotos"}</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple className="sr-only" disabled={galleryBusy || savingAll} onChange={(event) => { void uploadGalleryImages(event.currentTarget.files); event.currentTarget.value = ""; }} /></label>}
        </div>
        {galleryError && <p role="alert" className="text-sm text-danger">{galleryError}</p>}
        {!galleryImages.length && !galleryError && <p className="text-sm text-muted">Nenhuma foto adicionada. Selecione “Adicionar fotos” para começar.</p>}
      </section>

      {/* 3. REGRAS DA AGENDA E PÁGINA PÚBLICA */}
      <section id="agenda-publica" className="scroll-mt-40 rounded-3xl border border-line bg-white p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3 border-b border-line pb-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand-ink"><Globe2 className="h-4 w-4" /></div>
          <div><h2 className="text-base font-bold text-ink">Agenda e página pública</h2><p className="text-xs text-muted">Essas opções controlam o que o cliente pode fazer e o que aparece na sua página.</p></div>
        </div>
        <div className="grid gap-3">
          <SettingToggle label="Agendamento online" description="Ativa ou desativa novos agendamentos pela página pública. Desativar não apaga a página nem os agendamentos existentes." checked={tenantSettings.online_booking_enabled} onChange={(v) => setTenantSettings((x) => ({ ...x, online_booking_enabled: v }))} />
          <SettingToggle label="Mostrar preços publicamente" description="Quando desligado, o catálogo não envia os preços para o visitante." checked={tenantSettings.show_prices_publicly} onChange={(v) => setTenantSettings((x) => ({ ...x, show_prices_publicly: v }))} />
          <SettingToggle label="Mostrar biografias dos profissionais" description="Controla a exibição da bio na área pública do estabelecimento." checked={tenantSettings.show_professional_bios} onChange={(v) => setTenantSettings((x) => ({ ...x, show_professional_bios: v }))} />
          <SettingToggle label="Permitir cancelamento pelo cliente" description="Permite que o cliente cancele pelo link seguro do próprio agendamento." checked={tenantSettings.allow_customer_cancellation} disabled={!planCapabilities.allow_customer_cancellation} lockedLabel="Disponível no plano" onChange={(v) => setTenantSettings((x) => ({ ...x, allow_customer_cancellation: v }))} />
          {!planCapabilities.allow_customer_cancellation && <p className="text-xs text-muted">Recurso disponível em planos superiores. <a href={panelPath("/painel/plano")} className="font-bold text-brand-ink underline">Ver opções de plano</a></p>}
          <SettingToggle label="Permitir reagendamento pelo cliente" description="Disponível em todos os planos. Permite trocar o horário pelo link de gestão do agendamento." checked={tenantSettings.allow_customer_reschedule} disabled={!planCapabilities.allow_customer_reschedule} onChange={(v) => setTenantSettings((x) => ({ ...x, allow_customer_reschedule: v }))} />
        </div>
      </section>

      {/* 4. DADOS DO CLIENTE */}
      <section id="dados-cliente" className="scroll-mt-40 rounded-3xl border border-line bg-white p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3 border-b border-line pb-5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand-ink"><UserRound className="h-4 w-4" /></div>
          <div><h2 className="text-base font-bold text-ink">Dados do cliente</h2><p className="text-xs text-muted">Defina quais dados adicionais serão solicitados no agendamento público.</p></div>
        </div>
        <div className="grid gap-3">
          <SettingToggle label="Coletar e-mail" description="Adiciona o campo de e-mail ao formulário de agendamento." checked={tenantSettings.collect_customer_email} disabled={!planCapabilities.collect_customer_email} lockedLabel="Profissional / Equipe" onChange={(v) => setTenantSettings((x) => ({ ...x, collect_customer_email: v, require_customer_email: v ? x.require_customer_email : false }))} />
          {!planCapabilities.collect_customer_email && <p className="text-xs text-muted">Disponível em planos superiores. <a href={panelPath("/painel/plano")} className="font-bold text-brand-ink underline">Ver opções de plano</a></p>}
          <SettingToggle label="Exigir e-mail" description="Torna o e-mail obrigatório. Ativar esta opção também ativa a coleta." checked={tenantSettings.require_customer_email} disabled={!planCapabilities.require_customer_email || !tenantSettings.collect_customer_email} lockedLabel="Disponível em todos os planos" onChange={(v) => setTenantSettings((x) => ({ ...x, require_customer_email: v, collect_customer_email: v ? true : x.collect_customer_email }))} />
        </div>
      </section>

      {/* 6. DADOS GERAIS E REGRAS DE AGENDAMENTO */}
      <form id="all-config-form" onSubmit={handleSave} className="scroll-mt-40 bg-white border border-line rounded-3xl p-6 sm:p-8 space-y-6">
        <h2 className="text-base font-bold text-ink border-b border-line pb-4">
          Dados gerais
        </h2>

        <section id="google-review-settings" aria-labelledby="google-review-settings-title" className="scroll-mt-40 space-y-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:p-5">
          <div>
            <h3 id="google-review-settings-title" className="font-bold text-ink">Convite para avaliar no Google Maps</h3>
            <p className="mt-1 text-sm leading-5 text-muted">Mostre um convite opcional depois que o agendamento for confirmado. O mesmo link é usado na automação pós-atendimento do WhatsApp.</p>
          </div>
          <SettingToggle
            label="Convidar o cliente a avaliar após o agendamento"
            description={tenantSettings.google_review_url ? "Exibe o convite no final da confirmação do agendamento." : "Adicione primeiro o link de avaliação para ativar o convite."}
            checked={tenantSettings.google_review_prompt_enabled}
            disabled={!tenantSettings.google_review_url.trim()}
            onChange={(value) => setTenantSettings((current) => ({ ...current, google_review_prompt_enabled: value }))}
          />
          <label htmlFor="config-google-review-url" className="block text-sm font-medium text-ink">
            Link de avaliação do Google Maps
            <input
              id="config-google-review-url"
              type="url"
              inputMode="url"
              autoComplete="url"
              maxLength={500}
              value={tenantSettings.google_review_url}
              onChange={(event) => setTenantSettings((current) => ({ ...current, google_review_url: event.target.value }))}
              placeholder="https://g.page/r/.../review"
              aria-describedby="config-google-review-help"
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-sm font-normal outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
            <span id="config-google-review-help" className="mt-1 block text-xs leading-5 text-muted">Cole o link da sua empresa no Google Maps ou no Perfil da Empresa. Esse link também aparece na área do WhatsApp.</span>
          </label>
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="config-name" className="block text-xs font-semibold text-muted uppercase mb-1.5">Nome</label>
            <input
              id="config-name"
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          </div>

          <div>
            <label htmlFor="config-slug" className="block text-xs font-semibold text-muted uppercase mb-1.5">Endereço da sua página</label>
            <input
              id="config-slug"
              type="text"
              required
              value={formData.slug}
              disabled={!canCustomizeSlug}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-"),
                })
              }
              className={`w-full bg-canvas border border-line rounded-xl p-3 text-xs text-brand-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10 ${
                !canCustomizeSlug ? "opacity-60 cursor-not-allowed" : ""
              }`}
            />
            {canCustomizeSlug && formData.slug !== tenant?.slug && <p className={`mt-1 text-xs ${slugCheck === "available" ? "text-emerald-700" : slugCheck === "error" || slugCheck === "taken" || slugCheck === "invalid" ? "text-red-700" : "text-muted"}`} role="status">{slugCheck === "checking" ? "Verificando endereço…" : slugCheck === "available" ? "Endereço disponível." : slugCheck === "taken" ? "Este endereço já está em uso." : slugCheck === "invalid" ? "Endereço inválido. Use letras minúsculas, números e hífen." : slugCheck === "error" ? "Falha de conexão. Tente editar o endereço novamente." : "Ao editar, verificaremos se o endereço está disponível."}</p>}
            {!canCustomizeSlug ? (
              <p className="mt-1.5 text-xs text-muted">
                Endereço personalizado disponível em todos os planos.
              </p>
            ) : (
              <p className="mt-1.5 text-xs text-muted">
                Você pode alterar este endereço. Links antigos continuarão funcionando e serão redirecionados para o novo endereço.
              </p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="config-description" className="block text-xs font-semibold text-muted uppercase mb-1.5">Descrição</label>
          <textarea
            id="config-description"
            rows={2}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
            className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
          />
        </div>

        <section aria-labelledby="config-address-heading" className="space-y-4 rounded-2xl border border-line bg-canvas/50 p-4 sm:p-5">
          <div><h3 id="config-address-heading" className="font-bold text-ink">Endereço do estabelecimento</h3><p className="mt-1 text-sm leading-5 text-muted">Este endereço será exibido na página pública e nos clubes. Digite o CEP para preencher rua, bairro e cidade automaticamente.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-semibold">CEP<input inputMode="numeric" autoComplete="postal-code" value={(formData.address_postal_code || "").replace(/^(\d{5})(\d)/, "$1-$2")} onChange={(event) => { const cep = event.target.value.replace(/\D/g, "").slice(0, 8); setFormData((v) => ({ ...v, address_postal_code: cep, address_latitude: null, address_longitude: null })); void lookupCep(cep); }} placeholder="00000-000" className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold sm:col-span-2">Rua / avenida<input autoComplete="address-line1" value={formData.address_street || ""} onChange={(e) => setFormData((v) => ({ ...v, address_street: e.target.value, address_latitude: null, address_longitude: null }))} className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold">Número<input autoComplete="off" value={formData.address_number || ""} onChange={(e) => setFormData((v) => ({ ...v, address_number: e.target.value, address_latitude: null, address_longitude: null }))} placeholder="Número ou s/n" className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold">Complemento <span className="font-normal text-muted">(opcional)</span><input autoComplete="address-line2" value={formData.address_complement || ""} onChange={(e) => setFormData((v) => ({ ...v, address_complement: e.target.value }))} className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold">Bairro<input autoComplete="address-level3" value={formData.address_neighborhood || ""} onChange={(e) => setFormData((v) => ({ ...v, address_neighborhood: e.target.value, address_latitude: null, address_longitude: null }))} className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold">Cidade<input autoComplete="address-level2" value={formData.address_city || ""} onChange={(e) => setFormData((v) => ({ ...v, address_city: e.target.value, address_latitude: null, address_longitude: null }))} className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
            <label className="text-sm font-semibold">Estado (UF)<input autoComplete="address-level1" maxLength={2} value={formData.address_state || ""} onChange={(e) => setFormData((v) => ({ ...v, address_state: e.target.value.toUpperCase().replace(/[^A-Z]/g, ""), address_latitude: null, address_longitude: null }))} placeholder="SP" className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-3 text-base font-normal" /></label>
          </div>
          {cepStatus && <p role="status" className="text-sm text-muted">{cepStatus}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <button type="button" onClick={captureEstablishmentLocation} disabled={locationBusy} className="min-h-11 rounded-xl border border-line bg-white px-4 py-2 text-sm font-bold text-ink disabled:opacity-60">{locationBusy ? "Obtendo localização…" : formData.address_latitude != null ? "Atualizar ponto no mapa" : "Marcar localização do estabelecimento"}</button>
            <p className="text-xs leading-5 text-muted">Faça isso no local físico. A posição ajuda clientes a estimarem a distância e será pública junto ao endereço.</p>
          </div>
          {locationStatus && <p role="status" className="text-sm text-muted">{locationStatus}</p>}
          {formData.address_latitude != null && <p className="text-xs font-semibold text-emerald-800">Localização registrada e será salva junto às configurações.</p>}
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <div>
            <label htmlFor="config-slot-step" className="block text-xs font-semibold text-muted uppercase mb-1.5">Intervalo entre Horários</label>
            <select
              id="config-slot-step"
              value={formData.slot_step_minutes}
              onChange={(e) => setFormData({ ...formData, slot_step_minutes: Number(e.target.value) as any })}
              className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
            >
              <option value={15}>A cada 15 minutos</option>
              <option value={30}>A cada 30 minutos</option>
            </select>
          </div>

          <div>
            <label htmlFor="config-min-lead" className="block text-xs font-semibold text-muted uppercase mb-1.5">Antecedência Mínima</label>
            <select
              id="config-min-lead"
              value={formData.min_lead_hours}
              onChange={(e) => setFormData({ ...formData, min_lead_hours: Number(e.target.value) })}
              className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
            >
              <option value={1}>1 hora antes</option>
              <option value={2}>2 horas antes</option>
              <option value={4}>4 horas antes</option>
              <option value={24}>24 horas antes</option>
            </select>
          </div>

          <div>
            <label htmlFor="config-max-lead" className="block text-xs font-semibold text-muted uppercase mb-1.5">Limite Máximo de Dias</label>
            <select
              id="config-max-lead"
              value={formData.max_lead_days}
              onChange={(e) => setFormData({ ...formData, max_lead_days: Number(e.target.value) })}
              className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
            >
              <option value={30}>Até 30 dias à frente</option>
              <option value={60}>Até 60 dias à frente</option>
              <option value={90}>Até 90 dias à frente</option>
            </select>
          </div>
        </div>

      </form>

      {/* 4. PLANO E COBRANÇA */}
      <div id="plano-config" className="scroll-mt-40 bg-white border border-line rounded-3xl p-6 sm:p-8 space-y-4">
        <div className="flex items-center justify-between border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <CreditCard className="w-5 h-5 text-brand-ink" />
            <div>
              <h2 className="text-base font-bold text-ink">Plano e cobrança</h2>
              <p className="text-xs text-muted">Situação atual da sua conta</p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-brand-soft text-brand-ink border border-brand/20 text-xs font-bold uppercase">
            {{ trialing: "Teste grátis", active: "Ativo", past_due: "Em atraso", suspended: "Suspenso", canceled: "Cancelado" }[tenant?.subscription_status as string] || "—"}
          </span>
        </div>

        <div className="p-4 bg-canvas rounded-2xl border border-line text-xs text-muted space-y-2">
          <p>Plano atual: <b className="text-ink capitalize">{tenant?.plan}</b></p>
          <p>Tolerância de inadimplência: <b>7 dias</b> antes de suspensão da agenda pública.</p>
          <p>
            <a href={panelPath("/painel/plano")}  className="font-bold text-brand-ink underline">Ver plano, consumo de WhatsApp e trocar de plano</a>
          </p>
        </div>
      </div>
      <FloatingSaveButton type="submit" form="all-config-form" label="Salvar alterações" disabled={logoBusy || !hasUnsavedChanges} dirty={hasUnsavedChanges} loading={savingAll} />
    </div>
  );
}
