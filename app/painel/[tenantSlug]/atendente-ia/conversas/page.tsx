"use client";

import { usePanelFetch } from "@/lib/panel-client";
import { useEffect, useState } from "react";

type Conversation = { contact: string; status: string; last_interaction_at: string; last_message: string | null };
type Message = { direction: string; content: string | null; status: string; created_at: string };

export default function ConversasPage() {
  const fetchPanel = usePanelFetch();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [contact, setContact] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    const response = await fetchPanel("/api/painel/chatbot/conversations", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar as conversas.");
    setConversations((await response.json()).conversations);
  }
  async function open(phone: string) {
    setContact(phone); setError("");
    const response = await fetchPanel(`/api/painel/chatbot/conversations?contact=${encodeURIComponent(phone)}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar as mensagens.");
    setMessages((await response.json()).messages);
  }
  useEffect(() => { void refresh().catch((cause) => setError(String(cause))); }, [fetchPanel]);
  async function act(action: "take" | "resume" | "reply") {
    setBusy(true); setError("");
    try {
      const response = await fetchPanel("/api/painel/chatbot/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact, action, text: action === "reply" ? text : undefined }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível atualizar o atendimento.");
      setText(""); await refresh(); await open(contact);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao atualizar o atendimento."); }
    finally { setBusy(false); }
  }
  const selected = conversations.find((item) => item.contact === contact);
  return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    <h1 className="text-2xl font-bold">Conversas do atendente</h1>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
      <section aria-label="Contatos" className="max-h-[70vh] overflow-y-auto rounded-xl border bg-white p-3">
        {conversations.length === 0 && <p className="text-sm text-slate-600">Nenhuma conversa ainda.</p>}
        {conversations.map((item) => <button key={item.contact} type="button" onClick={() => void open(item.contact).catch((cause) => setError(String(cause)))} className="mb-2 block w-full rounded-lg border p-3 text-left focus-visible:outline-2 focus-visible:outline-emerald-700">
          <span className="block font-semibold">{item.contact}</span><span className="text-xs">{item.status === "human" ? "Atendimento humano" : "Bot ativo"}</span>
          <span className="block truncate text-sm text-slate-600">{item.last_message || "Sem mensagens"}</span>
        </button>)}
      </section>
      <section aria-label="Mensagens" className="min-h-96 rounded-xl border bg-white p-4">
        {!selected ? <p>Selecione uma conversa.</p> : <><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{contact}</h2><button type="button" disabled={busy} onClick={() => void act(selected.status === "human" ? "resume" : "take")} className="rounded-lg border px-3 py-2 font-medium">{selected.status === "human" ? "Devolver ao bot" : "Assumir atendimento"}</button></div>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">{messages.map((message, index) => <div key={index} className={`rounded-lg p-3 text-sm ${message.direction === "OUT" ? "ml-8 bg-emerald-50" : "mr-8 bg-slate-100"}`}><p className="whitespace-pre-wrap">{message.content}</p><span className="text-xs text-slate-600">{message.direction === "OUT" ? `Enviada: ${message.status}` : "Recebida"}</span></div>)}</div>
          {selected.status === "human" && <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); void act("reply"); }}><label className="sr-only" htmlFor="human-reply">Resposta</label><input id="human-reply" value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} className="min-w-0 flex-1 rounded-lg border px-3 py-2" placeholder="Escreva sua resposta" /><button disabled={busy || !text.trim()} className="rounded-lg bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Enviar</button></form>}</>}
      </section>
    </div>
  </main>;
}
