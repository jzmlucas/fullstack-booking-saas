"use client";

import { usePanelFetch } from "@/lib/panel-client";
import { useEffect, useState } from "react";
import { Bot, LoaderCircle, Save, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";

type Settings = {
  enabled: boolean;
  assistant_name: string;
  conversation_style: "direto" | "acolhedor" | "formal";
  audience_notes: string;
  average_ticket: number | null;
  welcome_message: string;
  handoff_message: string;
  knowledge_notes: string;
};

const defaults: Settings = {
  enabled: false, assistant_name: "Atendente", conversation_style: "acolhedor", audience_notes: "", average_ticket: null,
  welcome_message: "Olá! Como posso ajudar com seu atendimento?", handoff_message: "Vou encaminhar você para o atendimento do estabelecimento.",
  knowledge_notes: "",
};

export default function AtendenteIAPage() {
  const params = useParams<{ tenantSlug: string }>();
  const panelFetch = usePanelFetch();
  const [settings, setSettings] = useState<Settings>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [contact, setContact] = useState("");
  const [conversationBusy, setConversationBusy] = useState(false);
  const [knowledgeStatus, setKnowledgeStatus] = useState<"disabled" | "pending" | "ready">("disabled");

  useEffect(() => {
    let active = true;
    panelFetch("/api/painel/chatbot/settings", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Não foi possível carregar as configurações.");
        if (active) {
          setSettings({ ...defaults, ...(data.settings || {}) });
          setKnowledgeStatus(data.knowledgeStatus || "disabled");
        }
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "Falha ao carregar."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [panelFetch]);

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true); setNotice(""); setError("");
    try {
      const response = await panelFetch("/api/painel/chatbot/settings", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: settings.enabled, assistantName: settings.assistant_name, conversationStyle: settings.conversation_style,
          audienceNotes: settings.audience_notes, averageTicket: settings.average_ticket,
          welcomeMessage: settings.welcome_message, handoffMessage: settings.handoff_message,
          knowledgeNotes: settings.knowledge_notes,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar.");
      setKnowledgeStatus(data.knowledgeStatus || (settings.enabled ? "pending" : "disabled"));
      setNotice(data.message || "Configurações salvas.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao salvar."); }
    finally { setSaving(false); }
  }

  async function resumeConversation() {
    setConversationBusy(true); setNotice(""); setError("");
    try {
      const response = await panelFetch("/api/painel/chatbot/settings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível retomar o atendimento automático.");
      setNotice(data.message || "Atendimento automático retomado."); setContact("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao retomar atendimento."); }
    finally { setConversationBusy(false); }
  }

  async function clearConversations() {
    if (!window.confirm("Apagar todo o histórico e as conversas deste estabelecimento? Essa ação não pode ser desfeita.")) return;
    setConversationBusy(true); setNotice(""); setError("");
    try {
      const response = await panelFetch("/api/painel/chatbot/settings", { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível apagar o histórico.");
      setNotice(`Histórico apagado. Conversas removidas: ${data.conversationsDeleted ?? 0}.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Falha ao apagar histórico."); }
    finally { setConversationBusy(false); }
  }

  if (loading) return <main className="mx-auto max-w-3xl p-6" aria-busy="true"><LoaderCircle className="animate-spin" aria-label="Carregando" /></main>;

  return <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
    <header className="flex items-start gap-3">
      <span className="rounded-xl bg-emerald-50 p-3 text-emerald-700"><Bot size={24} /></span>
      <div><h1 className="text-2xl font-bold">Atendente de IA</h1><p className="mt-1 text-sm text-slate-600">Responde dúvidas sobre o estabelecimento pelo WhatsApp, usando os dados da agenda e uma memória curta da conversa.</p></div>
    </header>
    <Link href={`/painel/${encodeURIComponent(params.tenantSlug)}/atendente-ia/conversas`} className="inline-flex min-h-11 items-center rounded-lg border border-emerald-700 px-4 font-semibold text-emerald-800">Abrir conversas</Link>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <label className="flex items-center justify-between gap-4">
        <span><span className="block font-semibold">Ativar atendente no WhatsApp</span><span className="text-sm text-slate-600">O WhatsApp precisa estar conectado.</span></span>
        <input type="checkbox" checked={settings.enabled} onChange={(event) => update("enabled", event.target.checked)} aria-label="Ativar atendente de IA" className="size-5 accent-emerald-600" />
      </label>
    </section>
    <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium">Nome do atendente<input className="w-full rounded-lg border border-slate-300 px-3 py-2" value={settings.assistant_name} maxLength={80} onChange={(event) => update("assistant_name", event.target.value)} /></label>
      <label className="space-y-1 text-sm font-medium">Estilo de conversa<select className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2" value={settings.conversation_style} onChange={(event) => update("conversation_style", event.target.value as Settings["conversation_style"])}><option value="acolhedor">Acolhedor</option><option value="direto">Direto</option><option value="formal">Formal</option></select></label>
      <label className="space-y-1 text-sm font-medium">Ticket médio aproximado (R$)<input className="w-full rounded-lg border border-slate-300 px-3 py-2" type="number" min="0" max="1000000" value={settings.average_ticket ?? ""} onChange={(event) => update("average_ticket", event.target.value === "" ? null : Number(event.target.value))} /></label>
      <p className="text-sm text-slate-600">Memória da conversa: sete dias por número de telefone.</p>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Público e forma de atendimento<textarea className="w-full rounded-lg border border-slate-300 px-3 py-2" rows={3} maxLength={500} value={settings.audience_notes} onChange={(event) => update("audience_notes", event.target.value)} placeholder="Ex.: atendimento acolhedor para clientes que preferem explicações objetivas." /></label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Mensagem inicial<textarea className="w-full rounded-lg border border-slate-300 px-3 py-2" rows={2} maxLength={500} value={settings.welcome_message} onChange={(event) => update("welcome_message", event.target.value)} /></label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Mensagem para encaminhamento humano<textarea className="w-full rounded-lg border border-slate-300 px-3 py-2" rows={2} maxLength={500} value={settings.handoff_message} onChange={(event) => update("handoff_message", event.target.value)} /></label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Base de conhecimento e FAQ do estabelecimento<textarea className="w-full rounded-lg border border-slate-300 px-3 py-2" rows={4} maxLength={4000} value={settings.knowledge_notes} onChange={(event) => update("knowledge_notes", event.target.value)} placeholder="Ex.: Aceitamos Pix, cartão de débito e crédito. Temos estacionamento gratuito na lateral. Tolerância de atraso de 10 minutos." /></label>
    </section>
    <aside className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
      <p>O atendente consulta nome, serviços, preços, profissionais, expediente, endereço e políticas cadastrados. As mensagens ficam armazenadas por até sete dias por número de telefone; até 12 trocas recentes entram no contexto de cada resposta. A memória não autentica clientes nem autoriza alterações em agendamentos.</p>
      {settings.enabled && <p className="mt-2" role="status">Base de conhecimento: {knowledgeStatus === "ready" ? "sincronizada" : "sincronização pendente; atualize a página em instantes para conferir"}.</p>}
    </aside>
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div><h2 className="font-semibold">Controle das conversas</h2><p className="mt-1 text-sm text-slate-600">Quando o atendente encaminha para uma pessoa, as respostas automáticas ficam pausadas para aquele contato.</p></div>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void resumeConversation(); }}>
        <label className="sr-only" htmlFor="chatbot-contact">Telefone do contato</label>
        <input id="chatbot-contact" className="min-h-11 flex-1 rounded-lg border border-slate-300 px-3 py-2" value={contact} onChange={(event) => setContact(event.target.value)} placeholder="Telefone com DDD" autoComplete="tel" />
        <button type="submit" disabled={conversationBusy || !contact.trim()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-emerald-700 px-3 py-2 font-semibold text-emerald-800 disabled:opacity-50"><RotateCcw size={17} />Retomar bot</button>
      </form>
      <button type="button" onClick={() => void clearConversations()} disabled={conversationBusy} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"><Trash2 size={17} />Apagar todo o histórico</button>
    </section>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}{notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60">{saving ? <LoaderCircle size={18} className="animate-spin" /> : <Save size={18} />}Salvar configuração</button>
  </main>;
}
