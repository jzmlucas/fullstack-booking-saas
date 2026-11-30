"use client";
import { CorporateIconPicker } from "@/components/forms/corporate-icon-picker";
import { isCorporateIconPath } from "@/lib/corporate-icons";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { AvailabilityRule, Professional, TenantBusinessHour } from "@/lib/types";
import { Camera, Check, CheckCircle2, Clock, Pencil, Plus, SlidersHorizontal, Trash2, Upload, Utensils, X } from "lucide-react";
import { useEffect, useState } from "react";

const DAYS_NAMES = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

function timeInputValue(value?: string | null) {
  return value ? value.slice(0, 5) : "";
}

function corporateProfessionalIcon(value?: string) {
  if (!value) return "";
  try {
    const path = new URL(value, window.location.origin).pathname;
    return isCorporateIconPath(path) ? path : "";
  } catch {
    return "";
  }
}

export default function ProfissionaisPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [tenantBusinessHours, setTenantBusinessHours] = useState<TenantBusinessHour[]>([]);
  const [loading, setLoading] = useState(true);

  // New Professional Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [formData, setFormData] = useState({ name: "", bio: "", commission_rate: 0, has_custom_schedule: false });
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit Professional
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState({ name: "", bio: "", commission_rate: 0 });
  const [editProf, setEditProf] = useState<Professional | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [selectedProfessionalIcon, setSelectedProfessionalIcon] = useState("");
  const [professionalIconDraft, setProfessionalIconDraft] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [showSavedToast, setShowSavedToast] = useState(false);

  const showSaved = () => {
    setShowSavedToast(true);
    window.setTimeout(() => setShowSavedToast(false), 2600);
  };

  // Schedule Modal
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [selectedProf, setSelectedProf] = useState<Professional | null>(null);
  const [useCustomSchedule, setUseCustomSchedule] = useState(false);
  const [profRules, setProfRules] = useState<AvailabilityRule[]>([]);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await panelFetch("/api/painel/professionals");
      const data = await res.json();
      setProfessionals(data.professionals || []);
      setRules(data.rules || []);
      setTenantBusinessHours(data.tenantBusinessHours || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleDeleteProf = async (prof: Professional) => {
    if (!confirm(`Remover o profissional "${prof.name}"?`)) return;
    try {
      const res = await panelFetch("/api/painel/professionals", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: prof.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao remover");
      loadData();
    } catch (err: any) {
      alert(err.message || "Não foi possível remover");
    }
  };


  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreate) return;
    setSavingCreate(true);
    try {
      const res = await panelFetch("/api/painel/professionals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          avatar_url: selectedProfessionalIcon
            ? new URL(selectedProfessionalIcon, window.location.origin).toString()
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      if (avatarFile && data.professional?.id) {
        const webp = await convertImageToWebp(avatarFile);
        const form = new FormData();
        form.append("professionalId", data.professional.id);
        form.append("file", new File([webp], "avatar.webp", { type: "image/webp" }));
        const mediaRes = await panelFetch("/api/painel/professionals/media", { method: "POST", body: form });
        const mediaData = await mediaRes.json();
        if (!mediaRes.ok) throw new Error(mediaData.error || "O profissional foi criado, mas não foi possível salvar a foto.");
      }

      setModalOpen(false);
      setFormData({ name: "", bio: "", commission_rate: 0, has_custom_schedule: false });
      setAvatarFile(null);
      setAvatarPreview(null);
      setSelectedProfessionalIcon("");
      setProfessionalIconDraft(false);
      showSaved();
      await loadData();
    } catch (err: any) {
      alert(err.message || "Erro ao adicionar profissional");
    } finally {
      setSavingCreate(false);
    }
  };


  const handleOpenEditModal = (prof: Professional) => {
    setEditProf(prof);
    setEditFormData({
      name: prof.name,
      bio: prof.bio || "",
      commission_rate: Number(prof.commission_rate || 0),
    });
    setAvatarPreview(prof.avatar_url || null);
    setAvatarFile(null);
    setSelectedProfessionalIcon(corporateProfessionalIcon(prof.avatar_url));
    setProfessionalIconDraft(false);
    setEditModalOpen(true);
  };

  const handleAvatarChange = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("Selecione uma imagem válida.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      alert("A imagem original deve ter no máximo 5 MB.");
      return;
    }
    setAvatarFile(file);
    setSelectedProfessionalIcon("");
    setProfessionalIconDraft(false);
    const url = URL.createObjectURL(file);
    setAvatarPreview(url);
  };

  const convertImageToWebp = async (file: File): Promise<Blob> => {
    const bitmap = await createImageBitmap(file);
    const maxSide = 800;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível preparar a imagem.");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.82)
    );
    if (!blob) throw new Error("Não foi possível converter a imagem para WebP.");
    if (blob.size > 200_000) {
      throw new Error("A imagem convertida ultrapassou o limite de 200 KB. Escolha uma imagem mais simples.");
    }
    return blob;
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProf) return;

    setSavingEdit(true);
    try {
      const res = await panelFetch("/api/painel/professionals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editProf.id,
          name: editFormData.name,
          bio: editFormData.bio,
          commission_rate: editFormData.commission_rate,
          avatar_url: avatarFile
            ? null
            : selectedProfessionalIcon
              ? new URL(selectedProfessionalIcon, window.location.origin).toString()
              : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Não foi possível atualizar o profissional.");

      if (avatarFile) {
        const webp = await convertImageToWebp(avatarFile);
        const form = new FormData();
        form.append("professionalId", editProf.id);
        form.append("file", new File([webp], "avatar.webp", { type: "image/webp" }));

        const mediaRes = await panelFetch("/api/painel/professionals/media", {
          method: "POST",
          body: form,
        });
        const mediaData = await mediaRes.json();
        if (!mediaRes.ok) throw new Error(mediaData.error || "Não foi possível salvar a foto.");
      } else if (selectedProfessionalIcon) {
        const mediaRes = await panelFetch(`/api/painel/professionals/media?professionalId=${encodeURIComponent(editProf.id)}`, { method: "DELETE" });
        const mediaData = await mediaRes.json().catch(() => ({}));
        if (!mediaRes.ok) throw new Error(mediaData.error || "Não foi possível aplicar o ícone.");
      }

      setEditModalOpen(false);
      setEditProf(null);
      setAvatarFile(null);
      setAvatarPreview(null);
      setSelectedProfessionalIcon("");
      setProfessionalIconDraft(false);
      showSaved();
      await loadData();
    } catch (err: any) {
      alert(err.message || "Não foi possível salvar as alterações.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleOpenScheduleModal = (prof: Professional) => {
    setSelectedProf(prof);
    setUseCustomSchedule(Boolean(prof.has_custom_schedule));

    // Get current rules for this professional or generate based on default business hours
    const currentRules = rules.filter((r) => r.professional_id === prof.id);

    const fullWeekRules: AvailabilityRule[] = [];
    for (let day = 0; day <= 6; day++) {
      const existing = currentRules.find((r) => r.day_of_week === day);
      const houseHour = tenantBusinessHours.find((h) => h.day_of_week === day);

      if (existing) {
        fullWeekRules.push({
          ...existing,
          start_time: timeInputValue(existing.start_time),
          end_time: timeInputValue(existing.end_time),
          break_start_time: timeInputValue(existing.break_start_time),
          break_end_time: timeInputValue(existing.break_end_time),
        });
      } else {
        fullWeekRules.push({
          id: `temp-${prof.id}-${day}`,
          tenant_id: prof.tenant_id,
          professional_id: prof.id,
          day_of_week: day,
          is_working: houseHour ? houseHour.is_open : day !== 0,
          start_time: timeInputValue(houseHour?.open_time) || "09:00",
          end_time: timeInputValue(houseHour?.close_time) || (day === 6 ? "18:00" : "19:00"),
          break_start_time: timeInputValue(houseHour?.break_start_time),
          break_end_time: timeInputValue(houseHour?.break_end_time),
        });
      }
    }

    setProfRules(fullWeekRules);
    setScheduleModalOpen(true);
  };

  const updateProfRule = (dayIndex: number, field: keyof AvailabilityRule, value: any) => {
    setProfRules((prev) => {
      const updated = [...prev];
      const idx = updated.findIndex((r) => r.day_of_week === dayIndex);
      if (idx !== -1) {
        updated[idx] = { ...updated[idx], [field]: value };
      }
      return updated;
    });
  };

  const handleSaveSchedule = async () => {
    if (!selectedProf) return;

    try {
      const res = await panelFetch("/api/painel/professionals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedProf.id,
          has_custom_schedule: useCustomSchedule,
          rules: profRules.map((rule) => ({
            day_of_week: rule.day_of_week,
            is_working: rule.is_working,
            start_time: timeInputValue(rule.start_time),
            end_time: timeInputValue(rule.end_time),
            break_start_time: timeInputValue(rule.break_start_time) || null,
            break_end_time: timeInputValue(rule.break_end_time) || null,
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Não foi possível salvar o horário do profissional.");

      setScheduleModalOpen(false);
      loadData();
    } catch (err: any) {
      alert(err.message || "Erro ao salvar horários.");
    }
  };

  return (
    <div className="space-y-6">
      {showSavedToast && <div role="status" aria-live="polite" className="fixed bottom-5 left-1/2 z-[120] flex -translate-x-1/2 items-center gap-2 rounded-full border border-emerald-200 bg-white px-5 py-3 text-sm font-bold text-emerald-800 shadow-xl"><CheckCircle2 className="h-4 w-4" />Salvo</div>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Profissionais & Expedientes</h1>
          <p className="text-xs text-muted">
            Cadastre os membros da equipe e defina se seguem o horário padrão da casa ou possuem horário e almoço próprios.
          </p>
        </div>

        <button
          onClick={() => { setFormData({ name: "", bio: "", commission_rate: 0, has_custom_schedule: false }); setAvatarFile(null); setAvatarPreview(null); setSelectedProfessionalIcon(""); setProfessionalIconDraft(false); setModalOpen(true); }}
          className="px-4 py-2.5 bg-brand hover:bg-brand-dark text-ink rounded-xl text-xs font-bold shadow-lg shadow-brand transition flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" /> Adicionar Profissional
        </button>
      </div>

      {loading ? (
        <div className="p-16 text-center bg-white rounded-3xl border border-line">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-brand mx-auto" />
        </div>
      ) : professionals.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center">
          <h2 className="text-base font-bold text-ink">Adicione quem atende</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">Cadastre você ou sua equipe para organizar a disponibilidade e relacionar cada agendamento a quem fará o atendimento.</p>
          <button type="button" onClick={() => { setFormData({ name: "", bio: "", commission_rate: 0, has_custom_schedule: false }); setAvatarFile(null); setAvatarPreview(null); setSelectedProfessionalIcon(""); setProfessionalIconDraft(false); setModalOpen(true); }} className="mt-5 min-h-11 rounded-xl bg-brand px-5 text-sm font-bold text-ink">Adicionar profissional</button>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {professionals.map((prof) => {
            const hasCustom = prof.has_custom_schedule;
            const profSpecificRules = rules.filter((r) => r.professional_id === prof.id);
            const sampleLunch = profSpecificRules.find((r) => r.break_start_time && r.break_end_time);

            return (
              <div
                key={prof.id}
                className="p-5 rounded-2xl bg-white border border-line flex flex-col justify-between space-y-4"
              >
                <div className="flex items-start gap-4">
                  {prof.avatar_url ? <img src={prof.avatar_url} alt="" className="w-14 h-14 rounded-2xl object-contain border border-line flex-shrink-0" /> : <span aria-hidden="true" className="grid h-14 w-14 flex-shrink-0 place-items-center rounded-2xl border border-line bg-brand-soft text-lg font-bold text-brand-ink">{prof.name.trim().slice(0, 2).toLocaleUpperCase("pt-BR")}</span>}
                  <div className="min-w-0">
                    <h3 className="font-bold text-ink text-base truncate">{prof.name}</h3>
                    {prof.bio && <p className="text-xs text-muted mt-0.5 truncate">{prof.bio}</p>}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {hasCustom ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft text-warning-dark border border-warning/30 text-[10px] font-bold">
                          <Utensils className="w-3 h-3" />
                          Almoço Próprio ({sampleLunch ? `${sampleLunch.break_start_time}-${sampleLunch.break_end_time}` : "Personalizado"})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-soft text-brand-ink border border-brand/20 text-[10px] font-semibold">
                          <Clock className="w-3 h-3" />
                          Segue Horário e Almoço da Casa
                        </span>
                      )}
                      {Number(prof.commission_rate || 0) > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-ink border border-line text-[10px] font-bold">
                          Comissão: {prof.commission_rate}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-line flex items-center justify-between">
                  <span className="text-[11px] text-disabled">
                    {hasCustom ? "Horário exclusivo ativo" : "Almoço padrão da casa"}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(prof)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-brand-soft text-ink text-xs font-semibold flex items-center gap-1.5 transition border border-line"
                    >
                      <Pencil className="w-3 h-3 text-brand-ink" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenScheduleModal(prof)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink text-xs font-semibold flex items-center gap-1.5 transition border border-line"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-brand-ink" />
                      Expediente & Almoço
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProf(prof)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-red-50 text-muted hover:text-danger text-xs font-semibold flex items-center gap-1.5 transition border border-line"
                      title="Remover profissional"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Adicionar Profissional */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-canvas/80 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="professional-create-title" className="my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-line bg-white p-4 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:p-6">
            <div className="mb-3 shrink-0 sm:mb-4">
              <h3 id="professional-create-title" className="text-lg font-bold text-ink">Adicionar Profissional</h3>
            </div>
            <form id="professional-create-form" onSubmit={handleCreate} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1 pb-4">
              <CorporateIconPicker kind="profissional" busy={savingCreate} selectedUrl={selectedProfessionalIcon} draft={professionalIconDraft} onSelect={(url) => { setSelectedProfessionalIcon(url); setProfessionalIconDraft(true); setAvatarFile(null); setAvatarPreview(url); }} />
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-line px-4 py-3 text-xs font-semibold text-ink transition hover:border-brand hover:bg-brand-soft">
                <Upload className="h-4 w-4 text-brand-ink" /> Enviar foto própria
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className="sr-only" disabled={savingCreate} onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; handleAvatarChange(file); }} />
              </label>
              {avatarPreview && <img src={avatarPreview} alt="Prévia da foto ou ícone do profissional" className="mx-auto h-20 w-20 rounded-2xl border border-line object-contain" />}

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Nome</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Carlos Barbeiro"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Especialidade / Bio</label>
                <input
                  type="text"
                  placeholder="Ex: Barba e visagismo"
                  value={formData.bio}
                  onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">
                  Comissão padrão (%)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    placeholder="0"
                    value={formData.commission_rate}
                    onChange={(e) => setFormData({ ...formData, commission_rate: Number(e.target.value) })}
                    className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                  />
                  <span className="text-sm font-bold text-muted">%</span>
                </div>
                <p className="mt-1 text-[11px] text-muted">Padrão para serviços sem regra própria. Configure o percentual ou valor fixo de cada serviço em Serviços.</p>
              </div>

              <div className="p-3 bg-canvas rounded-xl border border-line text-xs text-muted">
                💡 Por padrão, o novo profissional seguirá o horário de funcionamento e almoço configurados no estabelecimento. Você poderá definir um almoço exclusivo a qualquer momento.
              </div>
              </div>

              <div className="flex shrink-0 gap-3 border-t border-line bg-white pt-3">
                <button
                  type="button"
                  disabled={savingCreate}
                  onClick={() => { setModalOpen(false); setAvatarFile(null); setAvatarPreview(null); setSelectedProfessionalIcon(""); setProfessionalIconDraft(false); }}
                  className="min-h-11 flex-1 rounded-xl bg-slate-100 py-3 text-xs font-semibold text-muted disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="min-h-11 flex-1 rounded-xl bg-brand py-3 text-xs font-bold text-ink hover:bg-brand-dark disabled:opacity-50"
                >
                  {savingCreate ? "Salvando…" : "Salvar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Profissional */}
      {editModalOpen && editProf && (
        <div className="fixed inset-0 bg-canvas/85 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-line rounded-3xl max-w-md w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h3 className="text-lg font-bold text-ink">Editar Profissional</h3>
                <p className="text-xs text-muted mt-1">Atualize os dados e a foto que serão usados no painel e na página pública.</p>
              </div>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-muted"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="professional-edit-form" onSubmit={handleSaveEdit} className="space-y-4">
              <div className="flex flex-col items-center gap-3">
                <div className="relative">
                  {avatarPreview ? (
                    <img
                      src={avatarPreview}
                      alt={editProf.name}
                      className="w-28 h-28 rounded-3xl object-contain border border-line shadow-sm"
                    />
                  ) : (
                    <div className="w-28 h-28 rounded-3xl bg-canvas border border-line grid place-items-center text-brand-ink">
                      <Camera className="w-8 h-8" />
                    </div>
                  )}
                  <label
                    htmlFor="professional-avatar"
                    className="absolute -right-2 -bottom-2 w-10 h-10 rounded-full bg-brand hover:bg-brand-dark text-ink grid place-items-center cursor-pointer shadow-lg border-2 border-white"
                    title="Alterar foto"
                  >
                    <Camera className="w-4 h-4" />
                    <input
                      id="professional-avatar"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      className="sr-only"
                      onChange={(e) => handleAvatarChange(e.target.files?.[0])}
                    />
                  </label>
                </div>
                <div className="text-center">
                  <p className="text-xs font-semibold text-ink">Foto do profissional</p>
                  <p className="text-[11px] text-muted">JPG, PNG ou WebP. Será convertida para WebP e armazenada no banco.</p>
                </div>
              </div>

              <CorporateIconPicker kind="profissional" busy={savingEdit} selectedUrl={selectedProfessionalIcon} draft={professionalIconDraft} onSelect={(url) => { setSelectedProfessionalIcon(url); setProfessionalIconDraft(true); setAvatarFile(null); setAvatarPreview(url); }} />

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Nome</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Especialidade / Bio</label>
                <textarea
                  maxLength={1000}
                  rows={3}
                  value={editFormData.bio}
                  onChange={(e) => setEditFormData({ ...editFormData, bio: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Comissão padrão (%)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={editFormData.commission_rate}
                    onChange={(e) => setEditFormData({ ...editFormData, commission_rate: Number(e.target.value) })}
                    className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                  />
                  <span className="text-sm font-bold text-muted">%</span>
                </div>
                <p className="mt-1 text-[11px] text-muted">Usada nos serviços sem configuração própria. O repasse por serviço pode ser percentual ou fixo.</p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="flex-1 py-3 bg-slate-100 text-muted rounded-xl text-xs font-semibold"
                  disabled={savingEdit}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 py-3 bg-brand hover:bg-brand-dark disabled:opacity-60 text-ink rounded-xl text-xs font-bold flex items-center justify-center gap-2"
                >
                  {savingEdit ? <><Upload className="w-4 h-4 animate-pulse" /> Salvando...</> : "Salvar alterações"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Configurar Expediente & Horário de Almoço */}
      {scheduleModalOpen && selectedProf && (
        <div className="fixed inset-0 bg-canvas/85 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-line rounded-3xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl max-h-[90vh] flex flex-col">
            <div className="border-b border-line pb-4 mb-6">
              <h3 className="text-lg font-bold text-ink flex items-center gap-2">
                <Clock className="w-5 h-5 text-brand-ink" />
                Expediente & Almoço: <span className="text-brand-ink">{selectedProf.name}</span>
              </h3>
              <p className="text-xs text-muted mt-1">
                Escolha se este profissional segue o horário geral do estabelecimento ou tem horário de almoço e expediente próprio.
              </p>
            </div>

            {/* Selector: Padrão vs Personalizado */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
              <button
                type="button"
                onClick={() => setUseCustomSchedule(false)}
                className={`p-4 rounded-2xl border text-left transition flex items-start gap-3 ${
                  !useCustomSchedule
                    ? "bg-brand-soft border-brand shadow-md"
                    : "bg-canvas border-line hover:border-line"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full mt-0.5 border flex items-center justify-center ${
                    !useCustomSchedule ? "border-brand bg-brand" : "border-slate-600"
                  }`}
                >
                  {!useCustomSchedule && <Check className="w-3 h-3 text-ink stroke-[3]" />}
                </div>
                <div>
                  <h4 className="font-bold text-ink text-xs">Seguir Horário da Casa</h4>
                  <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                    Usa os horários e o almoço padrão configurados em <i>Configurações do Estabelecimento</i>.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setUseCustomSchedule(true)}
                className={`p-4 rounded-2xl border text-left transition flex items-start gap-3 ${
                  useCustomSchedule
                    ? "bg-warning-soft border-amber-500 shadow-md"
                    : "bg-canvas border-line hover:border-line"
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full mt-0.5 border flex items-center justify-center ${
                    useCustomSchedule ? "border-amber-500 bg-amber-500" : "border-slate-600"
                  }`}
                >
                  {useCustomSchedule && <Check className="w-3 h-3 text-ink stroke-[3]" />}
                </div>
                <div>
                  <h4 className="font-bold text-ink text-xs">Horário ou Almoço Exclusivo</h4>
                  <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                    Personalize o expediente, folgas e o intervalo de almoço deste profissional. O almoço pode ser diferente do negócio.
                  </p>
                </div>
              </button>
            </div>

            {/* Custom Rules List (shown only when custom is true) */}
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {useCustomSchedule ? (
                DAYS_NAMES.map((dayName, dayIndex) => {
                  const rule = profRules.find((r) => r.day_of_week === dayIndex) || {
                    day_of_week: dayIndex,
                    is_working: dayIndex !== 0,
                    start_time: "09:00",
                    end_time: "19:00",
                    break_start_time: "13:00",
                    break_end_time: "14:00",
                  };
                  const hasBreak = Boolean(rule.break_start_time && rule.break_end_time);

                  return (
                    <div
                      key={dayIndex}
                      className={`p-3 rounded-2xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        rule.is_working
                          ? "bg-canvas/80 border-line"
                          : "bg-canvas/30 border-line/40 opacity-50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-[130px]">
                        <input
                          type="checkbox"
                          id={`prof-day-${dayIndex}`}
                          checked={rule.is_working}
                          onChange={(e) => updateProfRule(dayIndex, "is_working", e.target.checked)}
                          className="w-4 h-4 rounded border-line text-amber-500 focus:ring-0 bg-white"
                        />
                        <label htmlFor={`prof-day-${dayIndex}`} className="text-xs font-semibold text-ink cursor-pointer select-none">
                          {dayName}
                        </label>
                      </div>

                      {rule.is_working ? (
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          {/* Turno */}
                          <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-xl border border-line">
                            <span className="text-muted text-[10px]">Turno:</span>
                            <input
                              type="time"
                              value={rule.start_time}
                              onChange={(e) => updateProfRule(dayIndex, "start_time", e.target.value)}
                              className="bg-transparent text-ink font-mono text-xs focus:outline-none"
                            />
                            <span className="text-disabled">-</span>
                            <input
                              type="time"
                              value={rule.end_time}
                              onChange={(e) => updateProfRule(dayIndex, "end_time", e.target.value)}
                              className="bg-transparent text-ink font-mono text-xs focus:outline-none"
                            />
                          </div>

                          {/* Almoço Exclusivo */}
                          <div className="flex items-center gap-2 bg-white px-2.5 py-1 rounded-xl border border-line">
                            <label className="flex items-center gap-1.5 text-muted text-[10px] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={hasBreak}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    updateProfRule(dayIndex, "break_start_time", "13:00");
                                    updateProfRule(dayIndex, "break_end_time", "14:00");
                                  } else {
                                    updateProfRule(dayIndex, "break_start_time", "");
                                    updateProfRule(dayIndex, "break_end_time", "");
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
                                  value={rule.break_start_time || ""}
                                  onChange={(e) => updateProfRule(dayIndex, "break_start_time", e.target.value)}
                                  className="bg-transparent text-warning-dark font-mono text-xs focus:outline-none"
                                />
                                <span className="text-disabled">-</span>
                                <input
                                  type="time"
                                  value={rule.break_end_time || ""}
                                  onChange={(e) => updateProfRule(dayIndex, "break_end_time", e.target.value)}
                                  className="bg-transparent text-warning-dark font-mono text-xs focus:outline-none"
                                />
                              </>
                            ) : (
                              <span className="text-disabled italic">Sem intervalo</span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-disabled italic">Folga deste profissional</span>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="p-6 text-center bg-canvas rounded-2xl border border-line space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-brand-ink mx-auto" />
                  <p className="text-xs text-muted font-semibold">
                    Este profissional usa os horários gerais do estabelecimento.
                  </p>
                  <p className="text-[11px] text-disabled">
                    O início de expediente, fechamento e horário de almoço são ajustados em <i>Configurações → Horário de Funcionamento & Almoço</i>.
                  </p>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-6 border-t border-line mt-4">
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="flex-1 py-3 bg-slate-100 text-muted rounded-xl text-xs font-semibold transition hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveSchedule}
                className="flex-1 py-3 bg-brand hover:bg-brand-dark text-ink rounded-xl text-xs font-bold transition shadow-lg shadow-brand"
              >
                Salvar Horários
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
