"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { useCallback, useEffect, useState } from "react";
import { UserCheck, Pencil, Download, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { formatPhone } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";

type Customer = {
  id: string;
  name: string;
  phone: string;
  email?: string | null;
  notes?: string | null;
  consent_messages: boolean;
  completedCount: number;
  noShowCount: number;
  totalAppointments: number;
  lastVisit?: string | null;
};

type CustomerForm = Pick<Customer, "id" | "name" | "phone" | "consent_messages"> & {
  email: string;
  notes: string;
};

const PAGE_SIZE = 100;

export default function ClientesPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [plan, setPlan] = useState("essencial");
  const [hasMore, setHasMore] = useState(false);
  const [editing, setEditing] = useState<CustomerForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState("");

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), q: search.trim() });
      const response = await panelFetch(`/api/painel/customers?${params}`, { cache: "no-store", headers: { Accept: "application/json" } });
      if (response.status === 401) { window.location.assign(panelPath("/painel/login")); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível carregar os clientes.");
      setCustomers(data.customers || []);
      setPlan(data.plan || "essencial");
      setTotal(data.pagination?.total ?? 0);
      setHasMore(Boolean(data.pagination?.hasMore));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar os clientes.");
    } finally { setLoading(false); }
  }, [offset, search, panelFetch, panelPath]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCustomers(); }, 250);
    return () => window.clearTimeout(timer);
  }, [loadCustomers]);

  const editCustomer = (customer: Customer) => {
    setMessage("");
    setEditing({
      id: customer.id,
      name: customer.name || "",
      phone: customer.phone || "",
      email: customer.email || "",
      notes: customer.notes || "",
      consent_messages: Boolean(customer.consent_messages),
    });
  };

  const saveCustomer = async () => {
    if (!editing || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await panelFetch("/api/painel/customers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar o cliente.");
      setEditing(null);
      setMessage("Dados do cliente atualizados.");
      await loadCustomers();
    } catch (saveError) {
      setMessage(saveError instanceof Error ? saveError.message : "Não foi possível salvar o cliente.");
    } finally { setSaving(false); }
  };

  const exportAllCustomers = async () => {
    if (exporting) return;
    setExporting(true);
    setMessage("");
    try {
      const response = await panelFetch("/api/painel/customers/export", { cache: "no-store", headers: { Accept: "text/csv" } });
      if (response.status === 401) { window.location.assign(panelPath("/painel/login")); return; }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Não foi possível exportar os clientes.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `clientes-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage("A lista completa de clientes foi exportada.");
    } catch (exportError) {
      setMessage(exportError instanceof Error ? exportError.message : "Não foi possível exportar os clientes.");
    } finally { setExporting(false); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink tracking-tight">Clientes</h1>
          <p className="text-xs text-muted">Encontre contatos e consulte o histórico de atendimentos. Os dados enviados pelos clientes ficam disponíveis aqui.</p>
        </div>
        {plan === "essencial" ? <p className="max-w-sm text-xs leading-5 text-muted">A exportação do histórico de clientes e serviços está disponível a partir do plano Profissional.</p> : <button type="button" onClick={() => void exportAllCustomers()} disabled={exporting} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-ink disabled:opacity-60">
          <Download className="h-4 w-4" />{exporting ? "Preparando lista…" : "Exportar lista completa"}
        </button>}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="relative block w-full sm:max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0); }} placeholder="Buscar por nome, telefone ou e-mail" className="min-h-11 w-full rounded-xl border border-line bg-white pl-10 pr-3 text-sm text-ink" />
        </label>
        <p className="text-xs text-muted">{loading ? "Atualizando lista…" : `${total.toLocaleString("pt-BR")} clientes`}</p>
      </div>

      {message && <p role="status" className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink">{message}</p>}
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-danger"><p>{error}</p><button onClick={() => void loadCustomers()} className="mt-2 font-semibold underline">Tentar novamente</button></div>}

      {loading ? (
        <div className="rounded-3xl border border-line bg-white p-16 text-center"><div className="mx-auto h-8 w-8 animate-spin rounded-full border-t-2 border-brand" /></div>
      ) : customers.length === 0 ? (
        <div className="rounded-3xl border border-line bg-white p-16 text-center">
          <UserCheck className="mx-auto mb-3 h-10 w-10 text-disabled" />
          <h3 className="text-base font-semibold text-ink">{search ? "Não encontramos esse cliente" : "Seus clientes aparecerão aqui"}</h3>
          <p className="mt-1 text-xs text-muted">{search ? "Confira a escrita ou tente buscar pelo telefone ou e-mail." : "Quando alguém agendar pela sua página pública, o contato será registrado nesta lista."}</p>
        </div>
      ) : (
        <>
        <div className="space-y-3 lg:hidden">
          {customers.map((customer) => (
            <article key={customer.id} className="rounded-2xl border border-line bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words text-sm font-bold text-ink">{customer.name}</h2>
                  {customer.email && <p className="mt-1 break-all text-xs text-muted">{customer.email}</p>}
                  <p className="mt-1 font-mono text-xs text-muted">{formatPhone(customer.phone)}</p>
                </div>
                <button type="button" onClick={() => editCustomer(customer)} aria-label={`Editar ${customer.name}`} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-slate-50"><Pencil className="h-3.5 w-3.5" />Editar</button>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs">
                <div><dt className="text-muted">Atendimentos concluídos</dt><dd className="mt-1 font-bold text-brand-ink">{customer.completedCount || 0}</dd></div>
                <div><dt className="text-muted">Faltas registradas</dt><dd className={`mt-1 font-bold ${customer.noShowCount > 0 ? "text-danger" : "text-ink"}`}>{customer.noShowCount || 0}</dd></div>
                <div className="col-span-2"><dt className="text-muted">Último atendimento</dt><dd className="mt-1 font-semibold text-ink">{customer.lastVisit ? new Date(customer.lastVisit).toLocaleDateString("pt-BR") : "—"}</dd></div>
              </dl>
            </article>
          ))}
        </div>
        <div className="hidden overflow-hidden rounded-2xl border border-line bg-white lg:block">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs text-muted">
              <thead className="border-b border-line bg-canvas font-semibold uppercase text-muted">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3 sm:px-6">Cliente</th>
                  <th className="whitespace-nowrap px-4 py-3 sm:px-6">Telefone do cliente</th>
                  <th className="px-4 py-3 text-center sm:px-6">Atendimentos concluídos</th>
                  <th className="px-4 py-3 text-center sm:px-6">Faltas registradas</th>
                  <th className="whitespace-nowrap px-4 py-3 sm:px-6">Último atendimento</th>
                  <th className="px-4 py-3 text-right sm:px-6">Editar cadastro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {customers.map((customer) => (
                  <tr key={customer.id} className="transition hover:bg-slate-100/40">
                    <td className="px-4 py-3 font-semibold text-ink sm:px-6 sm:py-4">{customer.name}{customer.email && <div className="font-normal text-[11px] text-disabled">{customer.email}</div>}</td>
                    <td className="px-4 py-3 font-mono text-muted sm:px-6 sm:py-4">{formatPhone(customer.phone)}</td>
                    <td className="px-4 py-3 text-center sm:px-6 sm:py-4"><span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand-ink">{customer.completedCount || 0}</span></td>
                    <td className="px-4 py-3 text-center sm:px-6 sm:py-4"><span className={`rounded-full px-2 py-0.5 font-semibold ${customer.noShowCount > 0 ? "bg-red-50 text-danger" : "bg-slate-100 text-disabled"}`}>{customer.noShowCount || 0}</span></td>
                    <td className="px-4 py-3 text-muted sm:px-6 sm:py-4">{customer.lastVisit ? new Date(customer.lastVisit).toLocaleDateString("pt-BR") : "—"}</td>
                    <td className="px-4 py-3 text-right sm:px-6 sm:py-4"><button type="button" onClick={() => editCustomer(customer)} aria-label={`Editar ${customer.name}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-slate-50"><Pencil className="h-3.5 w-3.5" />Editar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3 sm:px-6">
          <p className="min-w-0 text-xs text-muted">Exibindo {offset + 1}–{Math.min(offset + customers.length, total)} de {total}</p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))} disabled={offset === 0} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40" aria-label="Página anterior"><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" onClick={() => setOffset((current) => current + PAGE_SIZE)} disabled={!hasMore} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40" aria-label="Próxima página"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
        </>
      )}

      <Modal isOpen={Boolean(editing)} onClose={() => !saving && setEditing(null)} title="Editar cliente" maxWidth="md">
        {editing && <div className="space-y-4">
          <label className="block text-sm font-semibold text-ink">Nome<input autoComplete="name" value={editing.name} onChange={(event) => setEditing((current) => current && ({ ...current, name: event.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-normal" /></label>
          <label className="block text-sm font-semibold text-ink">Telefone<input autoComplete="tel" type="tel" value={editing.phone} onChange={(event) => setEditing((current) => current && ({ ...current, phone: event.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-normal" /></label>
          <label className="block text-sm font-semibold text-ink">E-mail<input autoComplete="email" type="email" value={editing.email} onChange={(event) => setEditing((current) => current && ({ ...current, email: event.target.value }))} className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm font-normal" /></label>
          <label className="block text-sm font-semibold text-ink">Observações<textarea value={editing.notes} onChange={(event) => setEditing((current) => current && ({ ...current, notes: event.target.value }))} rows={3} className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm font-normal" /></label>
          <label className="flex items-start gap-3 rounded-xl border border-line bg-slate-50 p-3 text-sm text-ink"><input type="checkbox" checked={editing.consent_messages} onChange={(event) => setEditing((current) => current && ({ ...current, consent_messages: event.target.checked }))} className="mt-0.5 h-4 w-4" /><span><strong>Mensagens sobre agendamentos pelo WhatsApp</strong><span className="mt-1 block text-sm text-muted">Marque somente com confirmação do cliente. Desmarque para interromper futuras mensagens deste estabelecimento.</span></span></label>
          {message && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-danger">{message}</p>}
          <div className="flex gap-2"><button type="button" onClick={() => setEditing(null)} disabled={saving} className="min-h-11 flex-1 rounded-xl bg-slate-100 px-3 text-sm font-semibold">Cancelar</button><button type="button" onClick={() => void saveCustomer()} disabled={saving || editing.name.trim().length < 2 || editing.phone.trim().length < 8} className="min-h-11 flex-1 rounded-xl bg-brand px-3 text-sm font-bold disabled:opacity-50">{saving ? "Salvando…" : "Salvar alterações"}</button></div>
        </div>}
      </Modal>
    </div>
  );
}
