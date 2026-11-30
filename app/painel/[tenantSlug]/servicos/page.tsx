"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { useEffect, useState } from "react";
import { Scissors, Plus, Clock, Edit2, CheckCircle2, Sparkles, Trash2, Upload } from "lucide-react";
import { formatBRL } from "@/lib/utils";
import { Service } from "@/lib/types";

type CommissionSetting = { professional_id: string; professional_name: string; commission_type: "percentage" | "fixed" | null; commission_value: number | null; default_rate: number };
type EditableCommission = { professional_id: string; commission_type: "percentage" | "fixed"; commission_value: number };

export default function ServicosPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    duration_minutes: 30,
    price_cents: 4500,
  });
  const [commissionSettings, setCommissionSettings] = useState<CommissionSetting[]>([]);
  const [editableCommissions, setEditableCommissions] = useState<EditableCommission[]>([]);
  const [serviceImage, setServiceImage] = useState<File | null>(null);
  const [serviceImagePreview, setServiceImagePreview] = useState("");
  const [removeServiceImage, setRemoveServiceImage] = useState(false);

  const loadServices = async () => {
    try {
      setLoading(true);
      const res = await panelFetch("/api/painel/services");
      const data = await res.json();
      setServices(data.services || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadServices();
  }, []);

  const handleOpenCreate = () => {
    setEditingService(null);
    setFormData({
      name: "",
      description: "",
      duration_minutes: 30,
      price_cents: 4000,
    });
    setModalOpen(true);
    setServiceImage(null); setServiceImagePreview(""); setRemoveServiceImage(false);
  };

  const handleOpenEdit = (srv: Service) => {
    setEditingService(srv);
    const existingImage = String((srv as Service & { image_url?: string }).image_url || "");
    setServiceImage(null); setServiceImagePreview(existingImage); setRemoveServiceImage(false);
    setFormData({
      name: srv.name,
      description: srv.description || "",
      duration_minutes: srv.duration_minutes,
      price_cents: srv.price_cents,
    });
    const settings = ((srv as Service & { commission_settings?: CommissionSetting[] }).commission_settings || []);
    setCommissionSettings(settings);
    setEditableCommissions(settings.map((setting) => ({
      professional_id: setting.professional_id,
      commission_type: setting.commission_type || "percentage",
      commission_value: setting.commission_value === null || setting.commission_value === undefined
        ? Number(setting.default_rate || 0)
        : Number(setting.commission_value),
    })));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let serviceId = editingService?.id;
      if (editingService) {
        const res = await panelFetch("/api/painel/services", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingService.id,
            ...formData,
            commission_settings: editableCommissions,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Não foi possível salvar o serviço.");
        serviceId = editingService.id;
      } else {
        const res = await panelFetch("/api/painel/services", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(formData),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Não foi possível salvar o serviço.");
        serviceId = data.service?.id;
      }
      if (serviceId && serviceImage) {
        const compressed = await compressServiceImage(serviceImage);
        const form = new FormData(); form.append("file", compressed, "servico.webp");
        const response = await panelFetch(`/api/painel/services/${serviceId}/image`, { method: "POST", body: form });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Não foi possível salvar a foto do serviço.");
      } else if (serviceId && removeServiceImage && editingService) {
        const response = await panelFetch(`/api/painel/services/${serviceId}/image`, { method: "DELETE" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Não foi possível remover a foto do serviço.");
      }
      setModalOpen(false);
      await loadServices();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Não foi possível salvar o serviço.");
    }
  };

  const compressServiceImage = async (file: File): Promise<Blob> => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Selecione JPG, PNG ou WebP.");
    const bitmap = await createImageBitmap(file);
    const maxSide = 1000; const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); throw new Error("Não foi possível processar a imagem."); }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
    for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (blob && blob.size <= 200_000) return blob;
    }
    throw new Error("Não foi possível reduzir a imagem para 200 KB.");
  };

  const handleDelete = async (srv: Service) => {
    if (!confirm(`Remover o serviço "${srv.name}"?`)) return;
    try {
      const res = await panelFetch("/api/painel/services", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: srv.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erro ao remover");
      loadServices();
    } catch (err: any) {
      alert(err.message || "Não foi possível remover");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Serviços</h1>
          <p className="text-xs text-muted">
            Informe o que você oferece, quanto tempo leva e o preço. Esses dados aparecem na página de agendamento.
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="px-4 py-2.5 bg-brand hover:bg-brand-dark text-ink rounded-xl text-xs font-bold shadow-lg shadow-brand transition flex items-center justify-center gap-1.5 w-full sm:w-auto shrink-0"
        >
          <Plus className="w-4 h-4" /> Adicionar serviço
        </button>
      </div>

      {loading ? (
        <div className="p-16 text-center bg-white rounded-3xl border border-line">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-brand mx-auto" />
        </div>
      ) : services.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-line bg-white px-6 py-10 text-center">
          <h2 className="text-base font-bold text-ink">Cadastre seu primeiro serviço</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">Inclua o nome, a duração e o preço para que seus clientes possam consultar as opções na página de agendamento.</p>
          <button type="button" onClick={handleOpenCreate} className="mt-5 min-h-11 rounded-xl bg-brand px-5 text-sm font-bold text-ink">Adicionar serviço</button>
        </section>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {services.map((srv) => (
            <div
              key={srv.id}
              className="p-5 rounded-2xl bg-white border border-line hover:border-line transition flex flex-col justify-between"
            >
              <div>
                <div className="flex justify-between items-start mb-2">
                  <h3 className="font-bold text-ink text-base">{srv.name}</h3>
                  <span className="text-sm font-bold text-brand-ink">{formatBRL(srv.price_cents)}</span>
                </div>
                {srv.description && (
                  <p className="text-xs text-muted mb-4 line-clamp-2">{srv.description}</p>
                )}
              </div>

              <div className="pt-4 border-t border-line flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs text-muted">
                  <Clock className="w-3.5 h-3.5 text-brand-ink" />
                  <span>{srv.duration_minutes} min</span>
                  <span className="text-disabled">· v{srv.version}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(srv)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-muted text-xs font-semibold flex items-center gap-1 transition"
                  >
                    <Edit2 className="w-3 h-3" /> Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(srv)}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-red-50 text-muted hover:text-danger text-xs font-semibold flex items-center gap-1 transition"
                    title="Remover serviço"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Service Modal with Live Slot Preview */}
      {modalOpen && (
        <div className="fixed inset-0 bg-canvas/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-line rounded-3xl max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-ink mb-4">
              {editingService ? "Editar Serviço" : "Novo Serviço"}
            </h3>

            <div className="mb-4 space-y-2">
              <span className="block text-xs font-semibold uppercase text-muted">Foto do serviço</span>
              {serviceImagePreview ? <img src={serviceImagePreview} alt="Prévia da foto do serviço" className="h-32 w-full rounded-xl object-cover" /> : <div className="grid h-24 place-items-center rounded-xl border border-dashed border-line bg-canvas text-xs text-muted">Sem foto cadastrada</div>}
              <div className="flex gap-2">
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-canvas px-3 text-xs font-semibold text-ink"><Upload className="h-3.5 w-3.5" />{serviceImagePreview ? "Substituir foto" : "Adicionar foto"}<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) { if (serviceImagePreview.startsWith("blob:")) URL.revokeObjectURL(serviceImagePreview); setServiceImage(file); setServiceImagePreview(URL.createObjectURL(file)); setRemoveServiceImage(false); } event.currentTarget.value = ""; }} /></label>
                {serviceImagePreview && <button type="button" onClick={() => { if (serviceImagePreview.startsWith("blob:")) URL.revokeObjectURL(serviceImagePreview); setServiceImage(null); setServiceImagePreview(""); setRemoveServiceImage(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-xs font-semibold text-muted"><Trash2 className="h-3.5 w-3.5" />Remover</button>}
              </div>
              <p className="text-[11px] text-muted">JPG, PNG ou WebP · otimizada para até 200 KB.</p>
            </div>

            <form id="service-edit-form" onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Nome do Serviço</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Corte Degrade"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted uppercase mb-1">Descrição</label>
                <input
                  type="text"
                  placeholder="Breve explicação do serviço"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">Duração (Minutos)</label>
                  <select
                    value={formData.duration_minutes}
                    onChange={(e) => setFormData({ ...formData, duration_minutes: Number(e.target.value) })}
                    className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                  >
                    <option value={15}>15 minutos</option>
                    <option value={30}>30 minutos</option>
                    <option value={45}>45 minutos</option>
                    <option value={60}>60 minutos (1h)</option>
                    <option value={90}>90 minutos (1h30)</option>
                    <option value={120}>120 minutos (2h)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted uppercase mb-1">Preço (R$)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={formData.price_cents / 100}
                    onChange={(e) => setFormData({ ...formData, price_cents: Math.round(Number(e.target.value) * 100) })}
                    className="w-full bg-canvas border border-line rounded-xl p-3 text-xs text-ink"
                  />
                </div>
              </div>

              {editingService && commissionSettings.length > 0 && (
                <section className="space-y-3 rounded-2xl border border-line bg-canvas p-4">
                  <div>
                    <h4 className="text-sm font-bold text-ink">Repasse por profissional</h4>
                    <p className="mt-1 text-[11px] text-muted">Escolha percentual ou valor fixo para cada profissional neste serviço.</p>
                  </div>
                  {commissionSettings.map((setting) => {
                    const value = editableCommissions.find((item) => item.professional_id === setting.professional_id);
                    if (!value) return null;
                    return (
                      <div key={setting.professional_id} className="rounded-xl border border-line bg-white p-3">
                        <p className="mb-2 text-xs font-semibold text-ink">{setting.professional_name}</p>
                        <div className="grid grid-cols-[1fr_1fr] gap-2">
                          <select aria-label={`Tipo de repasse de ${setting.professional_name}`} value={value.commission_type}
                            onChange={(e) => setEditableCommissions((current) => current.map((item) => item.professional_id === setting.professional_id ? { ...item, commission_type: e.target.value as "percentage" | "fixed", commission_value: setting.commission_type === e.target.value && setting.commission_value != null ? Number(setting.commission_value) : (e.target.value === "percentage" ? Number(setting.default_rate || 0) : 0) } : item))}
                            className="min-w-0 rounded-xl border border-line bg-white p-3 text-xs text-ink">
                            <option value="percentage">Percentual</option>
                            <option value="fixed">Valor fixo</option>
                          </select>
                          <div className="relative">
                            <input aria-label={`${value.commission_type === "fixed" ? "Repasse em reais" : "Percentual"} de ${setting.professional_name}`} type="number" min="0" max={value.commission_type === "percentage" ? 100 : 1000000} step={value.commission_type === "percentage" ? "0.01" : "0.01"} value={value.commission_value}
                              onChange={(e) => setEditableCommissions((current) => current.map((item) => item.professional_id === setting.professional_id ? { ...item, commission_value: Number(e.target.value) } : item))}
                              className="w-full rounded-xl border border-line bg-canvas p-3 pr-9 text-xs text-ink" />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted">{value.commission_type === "fixed" ? "R$" : "%"}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>
              )}

              {/* Live Preview Box */}
              <div className="p-3.5 rounded-2xl bg-brand-soft border border-brand/20 text-xs text-brand-ink flex items-center gap-2">
                <Sparkles className="w-4 h-4 flex-shrink-0 text-brand-ink" />
                <span>
                  Com <b>{formData.duration_minutes} minutos</b>, o sistema calculará as janelas livres dinamicamente a cada consulta.
                </span>
              </div>

              <div className="flex gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 py-3 bg-slate-100 text-muted rounded-xl text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-brand hover:bg-brand-dark text-ink rounded-xl text-xs font-bold shadow-md shadow-brand"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
