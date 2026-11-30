"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import { FloatingSaveButton } from "@/components/forms/floating-save-button";
import { SwitchControl } from "@/components/forms/switch-control";

import { CheckCircle2, LockKeyhole, QrCode, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { WhatsAppMessageEditor } from "@/components/features/panel/whatsapp/message-editor";
import {
  DEFAULT_TEMPLATES,
  TEMPLATE_DEFINITIONS,
  type WhatsAppTemplateKey,
} from "@/lib/whatsapp-template";
import { useEffect, useMemo, useState } from "react";
import { formatPhone } from "@/lib/utils";

const labels: Record<string, string> = {
  CONECTADO: "Conectado",
  AGUARDANDO_CONEXAO: "Aguardando conexão",
  DESCONECTADO: "Desconectado",
  ERRO: "Erro",
};

const deliveryLabels: Record<string, string> = {
  SENT: "Aceita pela Evolution",
  DELIVERED: "Entregue",
  READ: "Lida",
  PLAYED: "Ouvida",
  FAILED: "Falhou",
  AGUARDANDO_CONEXAO: "Aguardando conexão",
  BLOQUEADA_LIMITE: "Bloqueada pela cota",
};

type WhatsAppSettings = {
  remindersEnabled: boolean;
  reminderHours: 1 | 2;
  reminderWindow: "SAME_DAY" | "DOUBLE_STEP";
  postServiceMessageEnabled: boolean;
  postServiceDelayHours: number;
  googleReviewUrl: string;
  googleReviewPromptEnabled: boolean;
  reengagementEnabled: boolean;
  inactiveDays: number;
  cooldownDays: number;
  templates: Record<WhatsAppTemplateKey, string>;
};

type Capabilities = {
  reminders: boolean;
  reminderHours: boolean;
  reminderWindow: boolean;
  postService: boolean;
  postServiceDelay: boolean;
  reengagement: boolean;
};

function templateIsDisabled(key: WhatsAppTemplateKey, capabilities: Capabilities) {
  if (key === "reminder" || key === "reminder_24h") return !capabilities.reminders;
  if (key === "post_service") return !capabilities.postService;
  if (key === "reengagement") return !capabilities.reengagement;
  return false;
}

export default function WhatsAppPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [status, setStatus] = useState("DESCONECTADO");
  const [qr, setQr] = useState<string | null>(null);
  const [pairing, setPairing] = useState("");
  const [pairingPhone, setPairingPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<{
    current: { cycle_ends_at: string; used_messages: number; limit_messages: number } | null;
    history: Array<{ cycle_started_at: string; cycle_ends_at: string; plan_code: string; used_messages: number; limit_messages: number }>;
    queue: { pending: number; blocked_billing: number; blocked_quota: number; failed: number } | null;
    recent: Array<{ template: string | null; status: string; error_message: string | null; created_at: string; sent_at: string | null }>;
  }>();
  const [settings, setSettings] = useState<WhatsAppSettings>({
    remindersEnabled: true,
    reminderHours: 2,
    reminderWindow: "SAME_DAY",
    postServiceMessageEnabled: false,
    postServiceDelayHours: 24,
    googleReviewUrl: "",
    googleReviewPromptEnabled: false,
    reengagementEnabled: false,
    inactiveDays: 30,
    cooldownDays: 30,
    templates: { ...DEFAULT_TEMPLATES },
  });
  const [savedTemplates, setSavedTemplates] = useState<Record<WhatsAppTemplateKey, string>>({ ...DEFAULT_TEMPLATES });
  const [savedGoogleReviewUrl, setSavedGoogleReviewUrl] = useState("");
  const [savedGoogleReviewPromptEnabled, setSavedGoogleReviewPromptEnabled] = useState(false);
  const [savedPostServiceDelayHours, setSavedPostServiceDelayHours] = useState(24);
  const [preview, setPreview] = useState({ establishmentName: "", publicUrl: "", manageUrl: "", contactPhone: "", whatsappPhone: "" as string | null });
  const [capabilities, setCapabilities] = useState<Capabilities>({
    reminders: true,
    reminderHours: true,
    reminderWindow: true,
    postService: false,
    postServiceDelay: false,
    reengagement: false,
  });
  const [saving, setSaving] = useState(false);
  const [removingPhone, setRemovingPhone] = useState(false);
  const [notice, setNotice] = useState("");
  const pairingDigits = pairingPhone.replace(/\D/g, "");
  const pairingNationalDigits = pairingDigits.startsWith("55") && (pairingDigits.length === 12 || pairingDigits.length === 13)
    ? pairingDigits.slice(2)
    : pairingDigits;
  const pairingPhoneValid = pairingNationalDigits.length === 10 || pairingNationalDigits.length === 11;

  async function refresh() {
    try {
      const r = await panelFetch("/api/painel/whatsapp/status", { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Falha ao consultar o WhatsApp.");
      setStatus(d.status || "ERRO");
      if (d.qrCode) setQr(d.qrCode);
      if (d.whatsappPhone !== undefined) {
        setPreview((current) => ({ ...current, whatsappPhone: d.whatsappPhone || null }));
      }
    } catch (e: any) {
      console.warn("Falha ao atualizar status do WhatsApp:", e?.message || e);
    }
  }

  async function loadSettings() {
    const r = await panelFetch("/api/painel/whatsapp/settings", { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Não foi possível carregar as configurações.");
    if (d.settings) {
      const templates = { ...DEFAULT_TEMPLATES, ...(d.settings.templates || {}) };
      setSettings({ ...d.settings, templates });
      setSavedTemplates(templates);
      setSavedGoogleReviewUrl(d.settings.googleReviewUrl || "");
      setSavedGoogleReviewPromptEnabled(Boolean(d.settings.googleReviewPromptEnabled));
      setSavedPostServiceDelayHours(d.settings.postServiceDelayHours || 24);
    }
    if (d.preview) {
      setPreview(d.preview);
    }
    if (d.capabilities) setCapabilities(d.capabilities);
  }

  async function saveSettings(next: WhatsAppSettings = settings) {
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const r = await panelFetch("/api/painel/whatsapp/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Não foi possível salvar as configurações.");
      setSavedTemplates({ ...next.templates });
      setSavedGoogleReviewUrl(next.googleReviewUrl || "");
      setSavedGoogleReviewPromptEnabled(next.googleReviewPromptEnabled);
      setSavedPostServiceDelayHours(next.postServiceDelayHours || 24);
      setNotice("Configurações e mensagens salvas com sucesso.");
      window.setTimeout(() => setNotice(""), 3500);
    } catch (e: any) {
      setError(e?.message || "Não foi possível salvar as configurações.");
    } finally {
      setSaving(false);
    }
  }

  function updateSettings(patch: Partial<WhatsAppSettings>) {
    setSettings((current) => ({ ...current, ...patch }));
  }

  function updateTemplate(key: WhatsAppTemplateKey, value: string) {
    setSettings((current) => ({
      ...current,
      templates: { ...current.templates, [key]: value },
    }));
  }

  async function start(phone?: string) {
    setLoading(true);
    setError("");
    try {
      const r = await panelFetch("/api/painel/whatsapp/iniciar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(phone ? { phone } : {}),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setQr(d.qrCode);
      setPairing(d.pairingCode || "");
      setStatus("AGUARDANDO_CONEXAO");
    } catch (e: any) {
      setError(e.message || "Não foi possível iniciar.");
    } finally {
      setLoading(false);
    }
  }

  async function removeWhatsappPhone() {
    if (!window.confirm("Remover o número configurado e desconectar esta sessão do WhatsApp?")) return;
    setRemovingPhone(true);
    setError("");
    setNotice("");
    try {
      const r = await panelFetch("/api/painel/whatsapp/phone", { method: "DELETE" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Não foi possível remover o número.");
      setPairingPhone("");
      setPreview((current) => ({ ...current, whatsappPhone: "" }));
      setPairing("");
      setQr(null);
      setStatus("DESCONECTADO");
      setNotice("Número removido e sessão desconectada.");
    } catch (e: any) {
      setError(e?.message || "Não foi possível remover o número.");
    } finally {
      setRemovingPhone(false);
    }
  }

  useEffect(() => {
    refresh();
    loadSettings().catch((e) => setError(e.message));
    panelFetch("/api/painel/whatsapp/usage", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (r.ok && d) setUsage(d);
      })
      .catch(() => {});
    const id = window.setInterval(refresh, 3000);
    return () => window.clearInterval(id);
  }, []);

  const hasUnsavedTemplates = useMemo(
    () => TEMPLATE_DEFINITIONS.some((definition) => settings.templates[definition.key] !== savedTemplates[definition.key]) || settings.googleReviewUrl !== savedGoogleReviewUrl || settings.googleReviewPromptEnabled !== savedGoogleReviewPromptEnabled || settings.postServiceDelayHours !== savedPostServiceDelayHours,
    [settings.templates, savedTemplates, settings.googleReviewUrl, savedGoogleReviewUrl, settings.googleReviewPromptEnabled, savedGoogleReviewPromptEnabled, settings.postServiceDelayHours, savedPostServiceDelayHours],
  );

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">WhatsApp</h1>
        <p className="text-sm text-muted">
          Conecte o número do estabelecimento e configure as mensagens disponíveis no seu plano. A conexão precisa estar ativa para os envios automáticos.
        </p>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-brand/20 bg-brand-soft px-4 py-3 text-sm font-semibold text-brand-ink" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      <section className="space-y-5 rounded-3xl border border-line bg-white p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {status === "CONECTADO" ? <Wifi className="h-5 w-5 text-emerald-600" /> : <WifiOff className="h-5 w-5 text-amber-500" />}
            <div>
              <strong>{labels[status] || "Situação indisponível"}</strong>
              <p className="text-xs text-muted">Este número é usado para enviar as mensagens automáticas do estabelecimento.</p>
            </div>
          </div>
          <button type="button" onClick={refresh} className="rounded-xl border border-line p-2.5">
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        <label className="block max-w-sm text-xs font-semibold text-muted">Número cadastrado no Evolution
          <input type="tel" value={preview.whatsappPhone ? formatPhone(preview.whatsappPhone) : status === "CONECTADO" ? "Consultando Evolution..." : "Nenhum número confirmado"} readOnly aria-readonly="true" className="mt-1 h-11 w-full cursor-default rounded-xl border border-line bg-slate-50 px-3 text-sm font-normal text-ink" />
          <span className="mt-1 block font-normal">Exibido a partir da conta confirmada pelo Evolution.</span>
        </label>

        {qr ? (
          <div className="grid place-items-center gap-3">
            <img src={qr} alt="QR Code do WhatsApp" className="h-64 w-64 rounded-2xl border p-2" />
            <p className="text-xs text-muted">Abra WhatsApp → Aparelhos conectados → Conectar aparelho.</p>
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-50 p-8 text-center">
            <QrCode className="mx-auto h-10 w-10 text-muted" />
            <p className="mt-3 text-sm text-muted">Gere um QR Code para conectar o número.</p>
          </div>
        )}

        {pairing && (
          <div className="rounded-2xl bg-brand-soft p-4 text-center">
            <div className="text-xs text-muted">Código de pareamento</div>
            <div className="mt-1 text-2xl font-bold tracking-[0.3em]">{pairing}</div>
          </div>
        )}

        {status !== "CONECTADO" && <div className="flex flex-wrap gap-3">
          <button disabled={loading} onClick={() => start()} className="rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
            {loading ? "Gerando..." : "Gerar QR Code"}
          </button>
      <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-muted">Número para código de pareamento
              <input type="tel" inputMode="tel" autoComplete="tel" value={pairingPhone} onChange={(event) => setPairingPhone(event.target.value)} placeholder="12 991073888 ou +55 12 991073888" className="mt-1 h-11 w-64 rounded-xl border border-line px-3 text-sm text-ink" />
              <span className="mt-1 block max-w-64 font-normal">Usado só para pedir o código. O número acima será lido do Evolution após a conexão.</span>
            </label>
            <button disabled={loading || !pairingPhoneValid} onClick={() => void start(pairingPhone)} className="min-h-11 rounded-xl border border-line px-4 py-3 text-sm font-semibold disabled:opacity-50">Usar código de pareamento</button>
          </div>
        </div>}
        {(preview.whatsappPhone || status === "CONECTADO" || status === "AGUARDANDO_CONEXAO") && <button disabled={loading || removingPhone} onClick={() => void removeWhatsappPhone()} className="min-h-11 rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-700 disabled:opacity-50">{removingPhone ? "Removendo..." : "Remover número e desconectar"}</button>}
      </section>

      <section className="space-y-5 rounded-3xl border border-line bg-white p-6 sm:p-8">
        <div className="border-b border-line pb-5">
          <h2 className="text-base font-bold text-ink">Automações</h2>
          <p className="mt-1 text-xs text-muted">Configure quando o sistema deve enviar lembretes e mensagens de retorno.</p>
        </div>

        <div className={`flex items-center justify-between gap-4 rounded-2xl border p-4 ${!capabilities.reminders ? "bg-slate-50/80" : ""}`}>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-ink">Enviar lembretes por WhatsApp</p>
              {!capabilities.reminders && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-muted"><LockKeyhole className="h-2.5 w-2.5" /> Não incluído neste plano</span>}
            </div>
            <p className="mt-1 text-[11px] leading-5 text-muted">Existe uma mensagem automática para lembrar o cliente do horário marcado.</p>
          </div>
          <SwitchControl checked={settings.remindersEnabled} disabled={!capabilities.reminders || saving} onChange={(value) => { const next = { ...settings, remindersEnabled: value }; updateSettings({ remindersEnabled: value }); void saveSettings(next); }} />
        </div>

        {capabilities.reminderHours && (
          <div className="rounded-2xl border border-line bg-canvas p-4 space-y-4">
            <div>
              <p className="text-sm font-bold text-ink">Antecedência do lembrete</p>
              <p className="mt-1 text-[11px] text-muted">O lembrete principal é enviado 1 ou 2 horas antes do atendimento.</p>
              <div className="mt-2.5 flex gap-2">
                {[1, 2].map((hours) => (
                  <button key={hours} type="button" disabled={!settings.remindersEnabled || saving} onClick={() => { const next = { ...settings, reminderHours: hours as 1 | 2 }; updateSettings({ reminderHours: hours as 1 | 2 }); void saveSettings(next); }} className={`rounded-xl border px-4 py-2 text-xs font-bold ${settings.reminderHours === hours ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-white text-muted"} disabled:opacity-50`}>
                    {hours}h antes
                  </button>
                ))}
              </div>
            </div>

            {capabilities.reminderWindow && (
              <div className="border-t border-line/60 pt-3">
                <p className="text-xs font-bold text-ink">Régua de lembretes</p>
                <p className="mt-1 text-[11px] text-muted">No modo duplo, o cliente recebe um lembrete 24h antes e outro no horário configurado.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={!settings.remindersEnabled || saving} onClick={() => { const next = { ...settings, reminderWindow: "SAME_DAY" as const }; updateSettings({ reminderWindow: "SAME_DAY" }); void saveSettings(next); }} className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${(settings.reminderWindow || "SAME_DAY") === "SAME_DAY" ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-white text-muted"}`}>
                    Apenas no dia
                  </button>
                  <button type="button" disabled={!settings.remindersEnabled || saving} onClick={() => { const next = { ...settings, reminderWindow: "DOUBLE_STEP" as const }; updateSettings({ reminderWindow: "DOUBLE_STEP" }); void saveSettings(next); }} className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${settings.reminderWindow === "DOUBLE_STEP" ? "border-brand bg-brand-soft text-brand-ink" : "border-line bg-white text-muted"}`}>
                    Duplo (24h + {settings.reminderHours}h)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line p-4">
          <div>
            <p className="text-sm font-bold text-ink">Pedir avaliação no Google</p>
            <p className="mt-1 text-[11px] leading-5 text-muted">Ative para enviar sua mensagem personalizada {settings.postServiceDelayHours} horas depois que o atendimento for marcado como concluído. Edite o texto na seção “Mensagens do WhatsApp”.</p>
            {!settings.googleReviewUrl && <p className="mt-1 text-xs font-semibold text-amber-700">Adicione o link do Google Maps abaixo para ativar esta automação.</p>}
          </div>
          <SwitchControl checked={settings.postServiceMessageEnabled} disabled={saving || (!settings.googleReviewUrl && !settings.postServiceMessageEnabled)} onChange={(value) => { const next = { ...settings, postServiceMessageEnabled: value }; updateSettings({ postServiceMessageEnabled: value }); void saveSettings(next); }} />
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line p-4">
          <div>
            <p className="text-sm font-bold text-ink">Exibir convite após agendamento confirmado</p>
            <p className="mt-1 text-[11px] leading-5 text-muted">Mostra um botão para avaliar no Google Maps no final da confirmação pública. O convite não envia mensagem.</p>
            {!settings.googleReviewUrl && <p className="mt-1 text-xs font-semibold text-amber-700">Configure o link de avaliação abaixo para ativar esta opção.</p>}
          </div>
          <SwitchControl
            checked={settings.googleReviewPromptEnabled}
            disabled={saving || (!settings.googleReviewUrl && !settings.googleReviewPromptEnabled)}
            onChange={(value) => {
              const next = { ...settings, googleReviewPromptEnabled: value };
              updateSettings({ googleReviewPromptEnabled: value });
              void saveSettings(next);
            }}
          />
        </div>

        {capabilities.postServiceDelay ? (
          <label className="block rounded-2xl border border-line bg-canvas p-4 text-sm font-medium text-ink">
            Tempo para enviar o pedido
            <div className="mt-2 flex items-center gap-2">
              <input type="number" min={1} max={168} step={1} value={settings.postServiceDelayHours} disabled={saving} onChange={(event) => updateSettings({ postServiceDelayHours: Number(event.target.value) })} className="w-28 rounded-xl border border-line bg-white px-3 py-2 text-sm" />
              <span>horas após a conclusão do atendimento</span>
            </div>
            <span className="mt-1 block text-[11px] text-muted">Escolha um prazo entre 1 e 168 horas.</span>
          </label>
        ) : (
          <p className="rounded-2xl border border-line bg-canvas p-4 text-xs leading-5 text-muted">O envio fica programado após a conclusão, conforme o prazo configurado. O recurso está disponível em todos os planos.</p>
        )}

        {capabilities.postService && (
          <label className="block rounded-2xl border border-line bg-canvas p-4 text-sm font-medium text-ink">
            Link direto para avaliar no Google Maps
            <input
              type="url"
              inputMode="url"
              autoComplete="url"
              value={settings.googleReviewUrl}
              onChange={(event) => updateSettings({ googleReviewUrl: event.target.value })}
              placeholder="https://g.page/r/.../review"
              maxLength={500}
              className="mt-2 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm"
              aria-describedby="google-review-url-help"
            />
            <span id="google-review-url-help" className="mt-1 block text-[11px] leading-5 text-muted">Copie o link de avaliação no Perfil da Empresa do Google. Salve as alterações ao terminar. O convite é enviado a todos os clientes elegíveis, sem recompensa ou filtro por satisfação.</span>
          </label>
        )}

        <div className={`flex items-center justify-between gap-4 rounded-2xl border p-4 ${!capabilities.reengagement ? "bg-slate-50/80" : ""}`}>
          <div>
            <p className="text-sm font-bold text-ink">Retorno automático</p>
            <p className="mt-1 text-[11px] leading-5 text-muted">Procura clientes que estão há vários dias sem um novo atendimento.</p>
            {!capabilities.reengagement && <p className="mt-1 text-xs font-semibold text-brand-ink">Disponível em todos os planos.</p>}
          </div>
          <SwitchControl checked={settings.reengagementEnabled} disabled={!capabilities.reengagement || saving} onChange={(value) => { const next = { ...settings, reengagementEnabled: value }; updateSettings({ reengagementEnabled: value }); void saveSettings(next); }} />
        </div>
      </section>

      <section className="space-y-6 rounded-3xl border border-line bg-white p-6 sm:p-8">
        <div>
          <h2 className="text-base font-bold text-ink">Mensagens do WhatsApp</h2>
          <p className="mt-1 text-sm text-muted">
            Todas as mensagens ficam salvas no banco por estabelecimento. Edite o texto, use os placeholders e veja uma demonstração antes de salvar.
          </p>
          <div className="mt-3 rounded-2xl border border-brand/20 bg-brand-soft p-4 text-xs leading-5 text-brand-ink">
            <strong>{`Importante sobre o {{link}}:`}</strong> nas mensagens ligadas a um agendamento, ele é o link seguro do cliente para consultar, reagendar ou cancelar aquele horário.
          </div>
        </div>

        {TEMPLATE_DEFINITIONS.map((definition) => {
          const disabled = saving || templateIsDisabled(definition.key, capabilities);
          const linkUrl = definition.key === "reengagement" ? preview.publicUrl : preview.manageUrl;
          return (
            <details key={definition.key} open={definition.key === "confirmation"} className="rounded-2xl border border-line p-4">
              <summary className="cursor-pointer list-none font-bold text-ink">
                <span className="flex items-center justify-between gap-3">
                  <span>{definition.label}</span>
                  <span className={`text-[10px] font-semibold ${templateIsDisabled(definition.key, capabilities) ? "text-muted" : settings.templates[definition.key] !== savedTemplates[definition.key] ? "text-amber-700" : "text-emerald-700"}`}>
                    {templateIsDisabled(definition.key, capabilities) ? "Indisponível no plano" : settings.templates[definition.key] !== savedTemplates[definition.key] ? "Não salvo" : "Salvo"}
                  </span>
                </span>
              </summary>
              <div className="mt-4">
                <WhatsAppMessageEditor
                  templateKey={definition.key}
                  value={settings.templates[definition.key] || DEFAULT_TEMPLATES[definition.key]}
                  onChange={(value) => updateTemplate(definition.key, value)}
                  savedValue={savedTemplates[definition.key] || DEFAULT_TEMPLATES[definition.key]}
                  establishmentName={preview.establishmentName}
                  linkUrl={linkUrl}
                  reviewUrl={settings.googleReviewUrl}
                  defaultTemplate={DEFAULT_TEMPLATES[definition.key]}
                  disabled={disabled}
                />
              </div>
            </details>
          );
        })}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-3">
          <p className="text-xs text-muted">
            {hasUnsavedTemplates ? "Existem mensagens alteradas que ainda não foram salvas." : "Todas as mensagens estão salvas."}
          </p>
        </div>
      </section>

      <section className="space-y-4 rounded-3xl border border-line bg-white p-6">
        <h2 className="font-bold">Configuração do retorno automático</h2>
        <p className="text-sm text-muted">Defina quando o FolhaAgenda deve considerar um cliente inativo e evitar mensagens repetidas. Disponível em todos os planos, respeitando a cota mensal de mensagens.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`text-sm font-medium ${!capabilities.reengagement ? "text-muted" : ""}`}>
            Dias sem atendimento
            <input type="number" min={7} max={180} disabled={!capabilities.reengagement || saving} value={settings.inactiveDays} onChange={(e) => updateSettings({ inactiveDays: Number(e.target.value) })} className="mt-1 w-full rounded-xl border border-line px-3 py-2 disabled:bg-slate-50" />
          </label>
          <label className={`text-sm font-medium ${!capabilities.reengagement ? "text-muted" : ""}`}>
            Intervalo entre mensagens
            <input type="number" min={7} max={180} disabled={!capabilities.reengagement || saving} value={settings.cooldownDays} onChange={(e) => updateSettings({ cooldownDays: Number(e.target.value) })} className="mt-1 w-full rounded-xl border border-line px-3 py-2 disabled:bg-slate-50" />
          </label>
        </div>
      </section>

      {usage?.current && (
        <section className="rounded-3xl border border-line bg-white p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold">Consumo de mensagens</h2>
              <p className="mt-1 text-xs text-muted">Ciclo até {new Date(usage.current.cycle_ends_at).toLocaleDateString("pt-BR")}</p>
            </div>
            <strong>{usage.current.used_messages}/{usage.current.limit_messages}</strong>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full bg-brand" style={{ width: `${Math.min(100, usage.current.used_messages / Math.max(1, usage.current.limit_messages) * 100)}%` }} />
          </div>
          <p className="mt-3 text-xs text-muted">O limite respeita o plano e o ciclo de cobrança atual.</p>
        </section>
      )}
      {usage && (
        <section className="space-y-4 rounded-3xl border border-line bg-white p-6">
          <div>
            <h2 className="font-bold">Fila e entregas</h2>
            <p className="mt-1 text-xs text-muted">A Evolution aceitar o envio não confirma que o aparelho do cliente recebeu a mensagem.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-muted">Na fila</p><strong>{usage.queue?.pending || 0}</strong></div>
            <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-muted">Bloqueadas por cobrança</p><strong>{usage.queue?.blocked_billing || 0}</strong></div>
            <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs text-muted">Bloqueadas pela cota</p><strong>{usage.queue?.blocked_quota || 0}</strong></div>
            <div className="rounded-xl bg-rose-50 p-3"><p className="text-xs text-muted">Falhas recentes</p><strong>{usage.queue?.failed || 0}</strong></div>
          </div>
          <div className="divide-y divide-line">
            {usage.recent.map((message, index) => (
              <div key={`${message.created_at}-${index}`} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <span className="text-muted">{TEMPLATE_DEFINITIONS.find((item) => item.key === message.template)?.label || message.template || "Mensagem"} · {new Date(message.created_at).toLocaleString("pt-BR")}</span>
                <strong className={message.status === "FAILED" || message.status === "BLOQUEADA_LIMITE" ? "text-rose-700" : message.status === "DELIVERED" || message.status === "READ" ? "text-emerald-700" : "text-ink"}>{deliveryLabels[message.status] || "Situação indisponível"}</strong>
              </div>
            ))}
            {!usage.recent?.length && <p className="py-2 text-xs text-muted">Ainda não há mensagens enviadas.</p>}
          </div>
        </section>
      )}
      <FloatingSaveButton label="Salvar mensagens" onClick={() => void saveSettings()} loading={saving} />
    </div>
  );
}
