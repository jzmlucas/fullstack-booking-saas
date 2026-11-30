"use client";
import { CLUB_CATEGORIES, CLUB_CATEGORY_LABELS } from "@/lib/club-categories";


import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import { ArrowRight, BookOpen, CircleHelp, ClipboardCheck, CreditCard, ExternalLink, Mail, QrCode, Search, UsersRound } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useState } from "react";

type Flow = "inicio" | "divulgar" | "contratar" | "assinantes" | "creditos" | "dependentes" | "leitor" | "reconciliacao" | "relatorios" | "integracoes" | "auditoria" | "politicas";
type Row = Record<string, any>;
const paths: Array<[Flow, string, string]> = [
  ["inicio", "", "Seus clubes"], ["divulgar", "/divulgar", "Divulgar clube"], ["contratar", "/contratar", "Ajudar cliente a assinar"],
  ["assinantes", "/assinantes", "Assinantes"], ["creditos", "/creditos", "Ajustar créditos"],
  ["dependentes", "/dependentes", "Pessoas do plano"], ["leitor", "/leitor", "Conferir carteirinha"],
  ["reconciliacao", "/reconciliacao", "Conferir pagamentos"], ["relatorios", "/relatorios", "Resultados do clube"],
  ["integracoes", "/integracoes", "Configurar pagamentos"], ["auditoria", "/auditoria", "Histórico de ações"],
  ["politicas", "/politicas", "Regras do clube"],
];
const everydayFlows: Flow[] = ["inicio", "divulgar", "assinantes", "leitor", "relatorios"];
const extraFlows: Flow[] = ["contratar", "dependentes", "creditos"];
const advancedFlows: Flow[] = ["integracoes", "politicas", "reconciliacao", "auditoria"];
const flowDescriptions: Record<Flow, string> = {
  inicio: "Crie planos, acompanhe o que já foi publicado e encontre as tarefas do dia a dia.",
  divulgar: "Compartilhe o link ou QR Code para que o cliente conheça e assine o clube.",
  contratar: "Faça uma solicitação junto com o cliente quando ele precisar de ajuda no balcão.",
  assinantes: "Encontre pessoas, confira pagamentos pendentes e acompanhe cada assinatura.",
  creditos: "Faça ajustes manuais apenas quando precisar corrigir um atendimento.",
  dependentes: "Inclua ou remova pessoas de uma assinatura que permite dependentes.",
  leitor: "Confira a carteirinha apresentada pelo cliente antes de liberar um benefício.",
  reconciliacao: "Veja diferenças entre cobranças e assinaturas para pedir ajuda com a correção.",
  relatorios: "Veja quantas assinaturas, pagamentos e entradas seu clube teve no período.",
  integracoes: "Conecte a conta de pagamentos do estabelecimento para receber assinaturas.",
  auditoria: "Consulte quando uma ação importante foi registrada no clube.",
  politicas: "Defina como créditos funcionam em cancelamentos e faltas antes da publicação.",
};
const flowHelpTopics: Record<Flow, string> = {
  inicio: "criar-clube", divulgar: "divulgar-clube", contratar: "contratacao-assistida",
  assinantes: "assinantes", creditos: "creditos", dependentes: "dependentes",
  leitor: "carteirinha", reconciliacao: "reconciliacao", relatorios: "relatorios-clube",
  integracoes: "pagamentos-clube", auditoria: "auditoria", politicas: "politicas",
};
const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const today = () => localDate(new Date());
const lastMonth = () => { const date = new Date(); date.setDate(date.getDate() - 29); return localDate(date); };
const inputClass = "min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-4 focus:ring-brand/10";
const buttonClass = "inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 py-2 text-sm font-bold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50";
const secondaryClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:border-brand/40 hover:bg-brand-soft disabled:opacity-50";
const money = (cents: number) => (Number(cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const clubStatus: Record<string, string> = { draft: "Rascunho", published: "Publicado", archived: "Arquivado", pending: "Aguardando pagamento", active: "Ativa", grace: "Em carência", suspended: "Suspensa", cancel_at_period_end: "Cancelamento agendado", canceled: "Cancelada", expired: "Encerrada" };
const appointmentStatus: Record<string, string> = { confirmed: "Confirmado", completed: "Concluído", no_show: "Falta registrada", cancelled: "Cancelado", hold: "Aguardando confirmação" };
function useDebounced(value: string) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(value), 300); return () => window.clearTimeout(timer); }, [value]);
  return debounced;
}

export default function ClubesWorkspace({ flow }: { flow: Flow }) {
  const api = usePanelFetch();
  const panelPath = usePanelPath();
  const [data, setData] = useState<Row>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [validationResult, setValidationResult] = useState<Row | null>(null);
  const [fields, setFields] = useState<Row>({ start: lastMonth(), end: today(), cycle: 1, billingType: "PIX", environment: "sandbox", action: "reserve" });
  const subscriberStatus = String(fields.status || "");
  const subscriberQuery = useDebounced(String(fields.subscriberQuery || ""));
  const customerQuery = useDebounced(String(fields.customerQuery || ""));
  const subscriptionSearch = useDebounced(String(fields.subscriptionSearch || ""));
  const subscriberPage = Number(fields.page || 1);

  const request = useCallback(async (url: string, init?: RequestInit) => {
    const response = await api(url, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || body.reason || `Não foi possível concluir a operação (${response.status}).`);
    return body;
  }, [api]);
  const load = useCallback(async () => {
    setError("");
    const routes: Partial<Record<Flow, string>> = {
      contratar: "/api/painel/clubes", assinantes: `/api/painel/clubes/assinantes?page=${subscriberPage}&status=${encodeURIComponent(subscriberStatus)}&q=${encodeURIComponent(subscriberQuery)}`,
      dependentes: `/api/painel/clubes/assinantes?q=${encodeURIComponent(subscriptionSearch)}`, politicas: "/api/painel/clubes",
      integracoes: "/api/painel/clubes/asaas", auditoria: "/api/painel/clubes/auditoria?limit=100",
    };
    if (flow === "relatorios") return;
    if (flow === "inicio") {
      const [clubs, services, paymentConnection, session] = await Promise.all([
        request("/api/painel/clubes"),
        request("/api/painel/services?limit=100").catch(() => ({ services: [] })),
        request("/api/painel/clubes/asaas").catch(() => null),
        request("/api/painel/auth"),
      ]);
      setData((old) => ({ ...old, ...clubs, services: services.services || [], paymentConnection, role: session.user?.role }));
      return;
    }
    if (flow === "creditos") {
      const result = await request("/api/painel/clubes/creditos");
      setData((old) => ({ ...old, ...result })); return;
    }
    if (flow === "leitor") {
      const [listing, credentials] = await Promise.all([request(`/api/painel/clubes/assinantes?q=${encodeURIComponent(subscriptionSearch)}`), request("/api/painel/clubes/acesso/credenciais")]);
      setData({ ...listing, ...credentials }); return;
    }
    if (flow === "reconciliacao") {
      const [local, remote] = await Promise.all([
        request("/api/painel/clubes/reconciliacao?limit=50").catch((e) => ({ error: e.message })),
        request("/api/painel/clubes/reconciliacao/remota?limit=20").catch((e) => ({ error: e.message })),
      ]);
      setData({ local, remote }); return;
    }
    const url = routes[flow];
    if (!url) return;
    const result = await request(url);
    setData((old) => ({ ...old, ...result }));
    if (flow === "contratar") {
      const customers = await request(`/api/painel/customers?limit=100&q=${encodeURIComponent(customerQuery)}`);
      setData((old) => ({ ...old, ...result, customers: customers.customers || [] }));
    }
    if (flow === "dependentes") {
      const customers = await request(`/api/painel/customers?limit=100&q=${encodeURIComponent(customerQuery)}`);
      setData((old) => ({ ...old, ...result, customers: customers.customers || [] }));
    }
  }, [flow, request, subscriberPage, subscriberStatus, subscriberQuery, customerQuery, subscriptionSearch]);

  useEffect(() => { void load().catch((e) => setError(e instanceof Error ? e.message : "Falha ao carregar")); }, [load]);
  const set = (key: string, value: unknown) => setFields((old) => ({ ...old, ...(key === "subscriberQuery" || key === "status" ? { page: 1 } : {}), [key]: value }));
  async function run(action: () => Promise<unknown>, success: string, reload = true) {
    setBusy(true); setError(""); setMessage("");
    try { const result = await action(); if (result && typeof result === "object") setData((old) => ({ ...old, result })); setMessage(success); if (reload) await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha na operação"); }
    finally { setBusy(false); }
  }
  async function exportCsv(url: string, filename: string) {
    setBusy(true); setError("");
    try { const response = await api(url); if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || "Falha ao exportar"); }
      const href = URL.createObjectURL(await response.blob()); const a = document.createElement("a"); a.href = href; a.download = filename; a.click(); URL.revokeObjectURL(href);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao exportar"); } finally { setBusy(false); }
  }
  const title = paths.find(([key]) => key === flow)?.[2] || "Clubes";
  const helpHref = `${panelPath("/painel/ajuda")}#${flowHelpTopics[flow]}`;
  const tenantSlug = panelPath("/painel").split("/")[2] || "";
  const publicClubsHref = tenantSlug ? `/${encodeURIComponent(tenantSlug)}/clubes` : "/clubes/portal";
  const clubs: Row[] = data.clubs || [];
  const visibleClubs = clubs.filter((club) => !fields.clubQuery || String(club.name).toLocaleLowerCase("pt-BR").includes(String(fields.clubQuery).toLocaleLowerCase("pt-BR")));
  const subscribers: Row[] = data.subscribers || [];
  const customers: Row[] = data.customers || [];
  const selectedSubscription = fields.subscriptionId || subscribers[0]?.id || "";
  const visibleCustomers = customers.filter((c) => !customerQuery || `${c.name} ${c.phone} ${c.email || ""}`.toLocaleLowerCase("pt-BR").includes(customerQuery.toLocaleLowerCase("pt-BR")));
  const visibleSubscribers = subscribers.filter((s) => (flow !== "leitor" || ["active", "cancel_at_period_end"].includes(s.status)) && (!String(fields.subscriptionSearch || "") || `${s.customer_name} ${s.plan_name}`.toLocaleLowerCase("pt-BR").includes(String(fields.subscriptionSearch).toLocaleLowerCase("pt-BR"))));
  const reconciliationLabels: Record<string, string> = { webhook_unprocessed: "Confirmações aguardando processamento", payment_without_provider_id: "Pagamentos sem identificação na cobrança", confirmed_payment_unpaid_cycle: "Pagamento confirmado sem ciclo liberado", paid_cycle_without_confirmed_payment: "Ciclo liberado sem pagamento confirmado", stuck_checkout: "Contratações paradas", duplicate_provider_payment: "Pagamentos duplicados" };
  const auditLabels: Record<string, string> = { credential_issued: "Credencial emitida", credential_revoked: "Credencial revogada", member_added: "Dependente adicionado", member_removed: "Dependente removido", portal_account_linked: "Conta do cliente conectada" };
  const label = (text: string, key: string, placeholder = "", type = "text") => <label className="block space-y-1 text-sm"><span className="font-medium">{text}</span><input className={inputClass} type={type} value={fields[key] ?? ""} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} /></label>;
  const select = (text: string, key: string, options: Array<[string, string]>) => <label className="block space-y-1 text-sm"><span className="font-medium">{text}</span><select className={inputClass} value={fields[key] ?? ""} onChange={(e) => set(key, e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
  const submit = (text: string, action: () => Promise<unknown>, success: string, reload = true) => <button className={buttonClass} disabled={busy} onClick={() => void run(action, success, reload)}>{busy ? "Processando…" : text}</button>;
  const heading = <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-3xl font-extrabold text-ink">{title}</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{flowDescriptions[flow]}</p>{flow === "inicio" && <a className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-brand-ink hover:underline" href={publicClubsHref} target="_blank" rel="noopener noreferrer">Ver página do cliente <ExternalLink className="h-4 w-4" /></a>}</div><Link href={helpHref} aria-label={`Ajuda sobre ${title.toLocaleLowerCase("pt-BR")}`} title="Como usar esta página" className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-brand/20 bg-brand-soft text-brand-ink hover:bg-brand/15"><CircleHelp className="h-5 w-5" /></Link></header>;

  function createClub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(fields.name || "").trim();
    const slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const priceText = String(fields.price || "").trim().replace(/^R\$\s*/, "").replace(/\s/g, "");
    const price = Number(priceText.includes(",") ? priceText.replace(/\./g, "").replace(",", ".") : priceText);
    const maxMembers = Number(fields.max_members || 1);
    if (!CLUB_CATEGORIES.some(category => category === fields.category)) { setError("Selecione a categoria do clube."); return; }
    if (name.length < 3 || !slug) { setError("Dê ao clube um nome com pelo menos 3 letras."); return; }
    if (slug.length > 100) { setError("Escolha um nome mais curto para o clube."); return; }
    if (!Number.isFinite(price) || price < 5 || price > 1000000) { setError("Informe um valor entre R$ 5,00 e R$ 1.000.000,00."); return; }
    if (!Number.isInteger(maxMembers) || maxMembers < 1 || maxMembers > 21) { setError("O clube pode incluir de 1 a 21 pessoas."); return; }
    void run(async () => {
      const result = await request("/api/painel/clubes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        name, slug, category: fields.category || "outros", description: fields.description || null, price_cents: Math.round(price * 100),
        cycle_months: Number(fields.cycle || 1), max_members: maxMembers,
        branding: { primaryColor: "#0DB88D", headline: name },
        policies: { rollover: true, rolloverMonths: 1, cancellationHours: 24, graceDays: 3,
          allowDependents: fields.shareBenefits === true, maxDependents: fields.shareBenefits === true ? maxMembers - 1 : 0,
          share_benefits_with_dependents: fields.shareBenefits === true },
      }) });
      setData((old) => ({ ...old, selectedPlanId: result.club.id, selectedBenefits: [] }));
      setFields((old) => ({ ...old, name: "", price: "", description: "" }));
      return result;
    }, "Rascunho criado. Agora defina os benefícios antes de publicar.");
  }

  const navLink = (key: Flow) => {
    const item = paths.find(([pathKey]) => pathKey === key);
    if (!item) return null;
    return <Link key={key} href={panelPath(`/painel/clubes${item[1]}`)} aria-current={flow === key ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold transition ${flow === key ? "bg-brand text-white" : "bg-white text-ink hover:bg-brand-soft"}`}>{item[2]}</Link>;
  };

  let body: React.ReactNode = null;
  if (flow === "inicio") body = (
    <div className="space-y-7">
      <section className="rounded-3xl border border-brand/20 bg-gradient-to-br from-brand-soft via-white to-white p-5 sm:p-7">
        <h2 className="text-xl font-extrabold text-ink">Seu clube em quatro passos</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["1", "Crie o plano", "Escolha nome, valor e frequência."],
            ["2", "Defina os benefícios", "Diga o que o assinante recebe."],
            ["3", "Prepare a cobrança", "Conecte os pagamentos e publique."],
            ["4", "Divulgue", "Envie o link ou mostre o QR Code."],
          ].map(([number, step, description]) => <li key={number} className="rounded-2xl border border-brand/10 bg-white p-4"><span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-xs font-extrabold text-white">{number}</span><h3 className="mt-3 text-sm font-extrabold text-ink">{step}</h3><p className="mt-1 text-xs leading-5 text-muted">{description}</p></li>)}
        </ol>
        <Link href={`${panelPath("/painel/ajuda")}#clubes`} className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-brand-ink hover:underline"><BookOpen className="h-4 w-4" /> Ver o tutorial completo</Link>
      </section>

      <section aria-labelledby="tarefas-clube" className="space-y-3">
        <h2 id="tarefas-clube" className="text-lg font-extrabold text-ink">O que você quer fazer?</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/painel/clubes/divulgar", icon: QrCode, title: "Divulgar", description: "Copiar o link ou baixar o QR Code." },
            { href: "/painel/clubes/assinantes", icon: UsersRound, title: "Ver assinantes", description: "Pesquisar clientes e assinaturas." },
            { href: "/painel/clubes/leitor", icon: ClipboardCheck, title: "Conferir carteirinha", description: "Validar o código no atendimento." },
            { href: "/painel/clubes/relatorios", icon: CreditCard, title: "Ver resultados", description: "Acompanhar entradas e pagamentos." },
          ].map((task) => <Link key={task.title} href={panelPath(task.href)} className="group rounded-2xl border border-line bg-white p-4 transition hover:border-brand/40 hover:shadow-sm"><task.icon className="h-5 w-5 text-brand-ink" /><h3 className="mt-3 flex items-center gap-1 text-sm font-extrabold text-ink">{task.title}<ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></h3><p className="mt-1 text-xs leading-5 text-muted">{task.description}</p></Link>)}
        </div>
      </section>

      {data.paymentConnection?.paymentsEnabled !== true && <aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4"><div><h2 className="text-sm font-extrabold text-amber-950">Cobrança não configurada</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-amber-900">Você pode publicar o clube agora. Ele ficará visível para os clientes, mas não será possível contratar o plano nem receber pagamentos online até conectar uma conta.</p></div><Link href={panelPath("/painel/clubes/integracoes")} className="text-sm font-bold text-amber-950 underline">Configurar pagamentos</Link></aside>}

      {data.role === "owner" ? <section id="novo-clube" className="scroll-mt-24 rounded-3xl border border-line bg-white p-5 sm:p-7">
        <div><h2 className="text-xl font-extrabold text-ink">Criar um clube</h2><p className="mt-1 text-sm text-muted">Comece com o essencial. Você poderá definir benefícios antes de publicar.</p></div>
        <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={createClub}>
          <label className="block text-sm font-semibold text-ink">Nome do clube<input required minLength={3} maxLength={160} className={`${inputClass} mt-2`} value={fields.name || ""} onChange={(event) => set("name", event.target.value)} placeholder="Ex.: Clube Essencial" /></label>
          <label className="block text-sm font-semibold text-ink">Categoria do clube<select required className={`${inputClass} mt-2`} value={fields.category || ""} onChange={(event) => set("category", event.target.value)}><option value="" disabled>Selecione uma categoria</option>{CLUB_CATEGORIES.map(category => <option key={category} value={category}>{CLUB_CATEGORY_LABELS[category]}</option>)}</select></label>
          <label className="block text-sm font-semibold text-ink">Valor por período (R$)<input required inputMode="decimal" className={`${inputClass} mt-2`} value={fields.price || ""} onChange={(event) => set("price", event.target.value)} placeholder="Ex.: 89,90" /></label>
          <label className="block text-sm font-semibold text-ink sm:col-span-2">Frequência da cobrança<select className={`${inputClass} mt-2`} value={fields.cycle || 1} onChange={(event) => set("cycle", event.target.value)}><option value="1">Todo mês</option><option value="3">A cada 3 meses</option><option value="6">A cada 6 meses</option><option value="12">Todo ano</option></select></label>
          <details className="rounded-xl border border-line bg-slate-50 p-4 sm:col-span-2"><summary className="cursor-pointer text-sm font-bold text-ink">Mais opções do plano</summary><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold text-ink">Pessoas incluídas<input type="number" min="1" max="21" className={`${inputClass} mt-2`} value={fields.max_members || 1} onChange={(event) => set("max_members", event.target.value)} /></label><label className="flex items-center gap-2 self-end text-sm text-ink"><input type="checkbox" className="h-4 w-4 accent-brand" checked={fields.shareBenefits === true} onChange={(event) => set("shareBenefits", event.target.checked)} />Permitir que pessoas incluídas usem créditos</label><label className="block text-sm font-semibold text-ink sm:col-span-2">Descrição para o cliente<textarea maxLength={3000} className={`${inputClass} mt-2 min-h-24`} value={fields.description || ""} onChange={(event) => set("description", event.target.value)} placeholder="Explique por que vale a pena participar" /></label></div></details>
          <button className={`${buttonClass} sm:w-fit`} disabled={busy}>{busy ? "Criando…" : "Criar rascunho"}</button>
        </form>
      </section> : data.role ? <p className="rounded-2xl border border-line bg-white p-4 text-sm text-muted">A criação de novos clubes é feita pelo responsável do estabelecimento. Você pode usar as outras áreas para atender os assinantes.</p> : <p role="status" className="rounded-2xl border border-line bg-white p-4 text-sm text-muted">Carregando opções do clube…</p>}

      <section aria-labelledby="clubes-cadastrados" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="clubes-cadastrados" className="text-xl font-extrabold text-ink">Clubes cadastrados</h2><p className="mt-1 text-sm text-muted">{clubs.filter((club) => club.status === "published").length} publicados · {clubs.filter((club) => club.status === "draft").length} em preparação</p><p className="mt-1 text-xs leading-5 text-muted">A busca pública mostra apenas os publicados. Adicione benefícios para publicar; a cobrança é opcional, mas sem ela clientes não poderão contratar nem pagar online.</p></div><label className="relative block w-full max-w-xs"><span className="sr-only">Buscar clube pelo nome</span><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input type="search" className={`${inputClass} pl-9`} value={fields.clubQuery || ""} onChange={(event) => set("clubQuery", event.target.value)} placeholder="Buscar clube pelo nome" /></label></div>
        {visibleClubs.length ? <div className="grid gap-4 lg:grid-cols-2">{visibleClubs.map((club) => <article key={club.id} className="rounded-2xl border border-line bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-extrabold text-ink">{club.name}</h3><p className="mt-1 text-sm text-muted">{money(club.price_cents)} {Number(club.cycle_months) === 1 ? "por mês" : Number(club.cycle_months) === 12 ? "por ano" : `a cada ${club.cycle_months} meses`}{Number(club.max_members) > 1 ? ` · até ${club.max_members} pessoas` : ""}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold ${club.status === "published" ? "bg-brand-soft text-brand-ink" : club.status === "draft" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-muted"}`}>{clubStatus[club.status] || "Situação indisponível"}</span></div>
          {club.description && <p className="mt-3 text-sm leading-6 text-muted">{club.description}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {club.status !== "archived" && <button type="button" className={secondaryClass} disabled={busy} onClick={() => { void run(async () => { const result = await request(`/api/painel/clubes/${club.id}/beneficios`); setData((old) => ({ ...old, selectedPlanId: club.id, selectedBenefits: result.benefits || [] })); return result; }, "Benefícios carregados.", false); }}>{club.status === "draft" ? "Definir benefícios" : "Ver benefícios"}</button>}
            {club.status === "draft" && data.role === "owner" && <button type="button" className={buttonClass} disabled={busy} onClick={() => { const withoutBilling = data.paymentConnection?.paymentsEnabled !== true; const warning = withoutBilling ? "\n\nCOBRANÇA NÃO CONFIGURADA: o clube será exibido aos clientes, mas eles não poderão contratar o plano nem realizar pagamentos online até você conectar uma conta de cobrança." : ""; if (!window.confirm(`Confira valor, frequência, pessoas incluídas e benefícios. Depois de publicar, essas regras não poderão ser editadas nesta tela.${warning}\n\nPublicar agora?`)) return; void run(async () => { const benefits = await request(`/api/painel/clubes/${club.id}/beneficios`); if (!benefits.benefits?.length) throw new Error("Adicione pelo menos um benefício antes de publicar."); return request(`/api/painel/clubes/${club.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "published" }) }); }, withoutBilling ? "Clube publicado e visível. Cobrança não configurada: clientes não poderão contratar nem pagar online até você conectar uma conta." : "Clube publicado. Agora você pode divulgá-lo."); }}>Publicar clube</button>}
            {club.status === "published" && <><Link href={panelPath("/painel/clubes/divulgar")} className={secondaryClass}>Divulgar</Link><a href={`${publicClubsHref}?plano=${encodeURIComponent(club.slug)}`} target="_blank" rel="noopener noreferrer" className={secondaryClass}>Ver como o cliente vê <ExternalLink className="ml-1 h-3.5 w-3.5" /></a></>}
          </div>
          {club.status === "draft" && <p className="mt-3 text-xs leading-5 text-muted">Adicione benefícios para publicar. A conta de cobrança é opcional; sem ela, o clube fica visível, mas não aceita novas assinaturas ou pagamentos online.</p>}
          {club.status === "published" && data.paymentConnection?.paymentsEnabled !== true && <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-950">Publicado e visível · cobrança não configurada. Clientes não podem contratar nem pagar online. <Link href={panelPath("/painel/clubes/integracoes")} className="underline">Configurar cobrança</Link></p>}
          {data.selectedPlanId === club.id && <div className="mt-4 space-y-4 border-t border-line pt-4"><div><h4 className="text-sm font-extrabold text-ink">Benefícios deste clube</h4><p className="mt-1 text-xs text-muted">Cada crédito pode ser usado conforme as regras do plano.</p></div>{(data.selectedBenefits || []).length ? <ul className="space-y-2">{(data.selectedBenefits || []).map((benefit: Row) => <li key={benefit.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm"><span>{benefit.service_name || "Todos os serviços"} · {benefit.credits} {Number(benefit.credits) === 1 ? "crédito" : "créditos"}</span>{club.status === "draft" && data.role === "owner" && <button type="button" className="text-xs font-bold text-red-700 underline" disabled={busy} onClick={() => { if (!window.confirm("Remover este benefício do rascunho?")) return; void run(async () => { await request(`/api/painel/clubes/${club.id}/beneficios?benefitId=${encodeURIComponent(benefit.id)}`, { method: "DELETE" }); const result = await request(`/api/painel/clubes/${club.id}/beneficios`); setData((old) => ({ ...old, selectedBenefits: result.benefits || [] })); }, "Benefício removido.", false); }}>Remover</button>}</li>)}</ul> : <p className="text-sm text-muted">Nenhum benefício de crédito adicionado.</p>}
            {club.status === "draft" && data.role === "owner" && <form className="grid gap-3 sm:grid-cols-[1fr_100px_auto]" onSubmit={(event) => { event.preventDefault(); void run(async () => { await request(`/api/painel/clubes/${club.id}/beneficios`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ serviceId: fields.serviceId || null, credits: Number(fields.credits || 1) }) }); const result = await request(`/api/painel/clubes/${club.id}/beneficios`); setData((old) => ({ ...old, selectedBenefits: result.benefits || [] })); }, "Benefício adicionado.", false); }}><label className="text-xs font-semibold text-ink">Serviço<select className={`${inputClass} mt-1`} value={fields.serviceId || ""} onChange={(event) => set("serviceId", event.target.value)}><option value="">Todos os serviços</option>{(data.services || []).map((service: Row) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label><label className="text-xs font-semibold text-ink">Créditos<input type="number" min="1" max="10000" required className={`${inputClass} mt-1`} value={fields.credits || 1} onChange={(event) => set("credits", event.target.value)} /></label><button className={`${buttonClass} self-end`} disabled={busy}>Adicionar</button></form>}
          </div>}
          {club.status !== "archived" && data.role === "owner" && <details className="mt-4 border-t border-line pt-3"><summary className="cursor-pointer text-xs font-semibold text-muted">Mais opções deste clube</summary><button type="button" className="mt-3 text-xs font-bold text-red-700 underline" disabled={busy} onClick={() => { if (!window.confirm("Arquivar este clube? Ele deixará de aparecer para novos clientes.")) return; void run(() => request(`/api/painel/clubes/${club.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "archived" }) }), "Clube arquivado."); }}>Arquivar clube</button></details>}
        </article>)}</div> : <p className="rounded-2xl border border-line bg-white p-5 text-sm text-muted">{clubs.length ? "Nenhum clube corresponde à sua busca." : "Você ainda não criou um clube. Use o formulário acima para começar."}</p>}
      </section>
    </div>
  );

  if (flow === "contratar") body = <form className="grid max-w-2xl gap-4 rounded-xl border border-line bg-white p-4" onSubmit={(e) => { e.preventDefault(); const body = { planId: fields.planId, customerId: fields.customerId, billingType: fields.billingType, checkoutKey: crypto.randomUUID().replaceAll("-", "") + Date.now(), cpfCnpj: String(fields.cpfCnpj || "").replace(/\D/g, ""), termsAccepted: fields.termsAccepted === true }; void run(() => request("/api/painel/clubes/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), "Solicitação enviada. A ativação depende da confirmação financeira.", false); }}>
    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A contratação cria a solicitação no Asaas. O benefício só é liberado após confirmação financeira.</p>
    <select className={inputClass} value={fields.planId || ""} onChange={(e) => set("planId", e.target.value)}><option value="">Selecione o clube</option>{clubs.map((c) => <option key={c.id} value={c.id}>{c.name} · {money(c.price_cents)}</option>)}</select>
    {label("Buscar cliente por nome, telefone ou e-mail", "customerQuery", "Digite para filtrar")}
    <select className={inputClass} value={fields.customerId || ""} onChange={(e) => set("customerId", e.target.value)}><option value="">Selecione o cliente</option>{visibleCustomers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select>{data.canLinkPortalAccount && fields.customerId && <button type="button" disabled={busy} className={secondaryClass} onClick={() => { if (window.confirm("Confirme a identidade e o WhatsApp do cliente antes de vincular o perfil.")) void run(() => request("/api/painel/clubes/vincular-conta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: fields.customerId }) }), "Conta do cliente conectada.", false); }}>Vincular ao perfil de clubes</button>}
    {label("CPF/CNPJ do titular", "cpfCnpj", "Somente para identificação da cobrança")}{select("Forma de pagamento", "billingType", [["PIX", "Pix"], ["BOLETO", "Boleto"]])}
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={fields.termsAccepted === true} onChange={(e) => set("termsAccepted", e.target.checked)} />Confirmo que tenho autorização do cliente para solicitar a assinatura.</label>
    <button className={buttonClass} disabled={busy}>Solicitar contratação</button>
  </form>;
  if (flow === "assinantes") body = <div className="space-y-5">
    <section className="rounded-2xl border border-line bg-white p-4 sm:p-5">
      <h2 className="text-lg font-extrabold text-ink">Encontrar uma assinatura</h2>
      <p className="mt-1 text-sm text-muted">Busque pelo nome do cliente ou do clube e filtre pela situação do pagamento.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,240px)_auto] sm:items-end">
        {label("Nome do cliente ou clube", "subscriberQuery", "Digite para buscar")}
        {select("Situação da assinatura", "status", [["", "Todas"], ["active", "Ativa"], ["pending", "Aguardando pagamento"], ["grace", "Em carência"], ["suspended", "Suspensa"], ["cancel_at_period_end", "Cancelamento agendado"], ["canceled", "Cancelada"], ["expired", "Encerrada"]])}
        <button className={secondaryClass} onClick={() => void run(load, "Lista atualizada.", false)}>Atualizar</button>
      </div>
    </section>
    {subscribers.length ? <div className="grid gap-3 md:grid-cols-2">{subscribers.map((s) => <article key={s.id} className="rounded-2xl border border-line bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-extrabold text-ink">{s.customer_name}</h3><p className="mt-1 text-sm text-muted">{s.plan_name}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold ${["active", "cancel_at_period_end"].includes(s.status) ? "bg-brand-soft text-brand-ink" : "bg-amber-50 text-amber-900"}`}>{clubStatus[s.status] || "Situação indisponível"}</span></div>
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm"><div><dt className="text-muted">Valor da assinatura</dt><dd className="font-bold text-ink">{money(s.price_cents)} {Number(s.cycle_months) === 1 ? "por mês" : Number(s.cycle_months) === 12 ? "por ano" : `a cada ${s.cycle_months} meses`}</dd></div><div><dt className="text-muted">Período válido até</dt><dd className="font-bold text-ink">{s.period_end ? new Date(s.period_end).toLocaleDateString("pt-BR") : "Aguardando confirmação"}</dd></div><div><dt className="text-muted">Pessoas incluídas</dt><dd className="font-bold text-ink">{s.member_count}</dd></div><div><dt className="text-muted">Pagamentos confirmados</dt><dd className="font-bold text-ink">{s.paid_cycles}</dd></div></dl>
      {s.portal_account_linked ? <p className="mt-4 text-xs font-bold text-brand-ink">Conta do cliente conectada</p> : s.portal_account_available && data.canLinkPortalAccount ? <button type="button" disabled={busy} className={`${secondaryClass} mt-4`} onClick={() => { if (window.confirm("Confirme a identidade do cliente e o WhatsApp antes de vincular o perfil às assinaturas anteriores.")) void run(() => request("/api/painel/clubes/vincular-conta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customerId: s.customer_id }) }), "Perfil vinculado."); }}>Vincular ao perfil do cliente</button> : <p className="mt-4 text-xs text-muted">{s.portal_account_available ? "Peça ao responsável para vincular o perfil." : "O cliente ainda não criou uma conta."}</p>}
    </article>)}</div> : <p className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">Nenhuma assinatura encontrada. Experimente outra busca ou situação.</p>}
    <div className="flex items-center gap-3"><button className={secondaryClass} disabled={subscriberPage <= 1} onClick={() => set("page", subscriberPage - 1)}>Anterior</button><span className="text-sm">Página {subscriberPage}</span><button className={secondaryClass} disabled={!data.hasMore} onClick={() => set("page", subscriberPage + 1)}>Próxima</button></div>
  </div>;
  if (flow === "creditos") body = <div className="grid max-w-xl gap-3 rounded-xl border border-line bg-white p-4">{label("Buscar assinante", "subscriptionSearch", "Nome ou clube")}<select className={inputClass} value={fields.subscriptionId || ""} onChange={(e) => set("subscriptionId", e.target.value)}><option value="">Selecione uma assinatura</option>{(data.subscriptions || []).filter((s: Row) => !fields.subscriptionSearch || `${s.customer_name} ${s.plan_name}`.toLocaleLowerCase("pt-BR").includes(String(fields.subscriptionSearch).toLocaleLowerCase("pt-BR"))).map((s: Row) => <option key={s.id} value={s.id}>{s.customer_name} · {s.plan_name} · {clubStatus[s.status] || "Situação indisponível"}</option>)}</select><select className={inputClass} value={fields.benefitId || ""} onChange={(e) => set("benefitId", e.target.value)}><option value="">Selecione o benefício</option>{(data.benefits || []).map((b: Row) => <option key={b.id} value={b.id}>{b.plan_name} · {b.service_name || "Todos os serviços"} · {b.credits} crédito(s)</option>)}</select><select className={inputClass} value={fields.appointmentId || ""} onChange={(e) => set("appointmentId", e.target.value)}><option value="">Selecione o agendamento</option>{(data.appointments || []).map((a: Row) => <option key={a.id} value={a.id}>{a.service_name} · {new Date(a.start_at).toLocaleString("pt-BR")} · {appointmentStatus[a.status] || "Situação indisponível"}</option>)}</select>{select("Operação", "action", [["reserve", "Reservar crédito"], ["consume", "Consumir crédito"], ["release", "Liberar reserva"]])}{submit("Registrar operação", () => request("/api/painel/clubes/creditos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscriptionId: fields.subscriptionId, benefitId: fields.benefitId, appointmentId: fields.appointmentId, action: fields.action }) }), "Operação de crédito registrada.", false)}{data.result && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm">Operação concluída.</p>}</div>;
  if (flow === "dependentes") body = <div className="space-y-4">{label("Buscar assinatura", "subscriptionSearch", "Nome do titular ou clube")}{label("Buscar cliente", "customerQuery", "Nome, telefone ou e-mail")}<select className={inputClass} value={selectedSubscription} onChange={(e) => { set("subscriptionId", e.target.value); setData((old) => ({ ...old, members: [] })); }}><option value="">Selecione uma assinatura</option>{visibleSubscribers.map((s) => <option key={s.id} value={s.id}>{s.customer_name} · {s.plan_name} · {clubStatus[s.status] || "Situação indisponível"}</option>)}</select><button className={secondaryClass} onClick={() => void run(async () => { const result = await request(`/api/painel/clubes/membros?subscriptionId=${encodeURIComponent(selectedSubscription)}`); setData((old) => ({ ...old, ...result })); }, "Membros atualizados.", false)}>Carregar membros</button><select className={inputClass} value={fields.customerId || ""} onChange={(e) => set("customerId", e.target.value)}><option value="">Selecione o cliente dependente</option>{visibleCustomers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select>
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={fields.benefitsEnabled === true} onChange={(e) => set("benefitsEnabled", e.target.checked)} />Permitir uso dos benefícios</label>
    {submit("Adicionar dependente", async () => { await request("/api/painel/clubes/membros", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "add", subscriptionId: selectedSubscription, customerId: fields.customerId, benefitsEnabled: fields.benefitsEnabled === true }) }); const result = await request(`/api/painel/clubes/membros?subscriptionId=${encodeURIComponent(selectedSubscription)}`); setData((old) => ({ ...old, ...result })); }, "Dependente adicionado.", false)}
    {(data.members || []).length > 0 && <section className="space-y-2"><h2 className="font-semibold">Pessoas nesta assinatura</h2>{(data.members || []).map((member: Row) => <article key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3"><div><b>{member.name}</b><p className="text-sm text-muted">{member.role === "holder" ? "Titular" : "Dependente"} · {member.benefits_enabled ? "Pode usar benefícios" : "Sem uso de benefícios"}</p></div>{member.role === "dependent" && <div className="flex gap-2"><button className={secondaryClass} disabled={busy} onClick={() => void run(async () => { await request("/api/painel/clubes/membros", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "update", subscriptionId: selectedSubscription, memberId: member.id, benefitsEnabled: !member.benefits_enabled }) }); const result = await request(`/api/painel/clubes/membros?subscriptionId=${encodeURIComponent(selectedSubscription)}`); setData((old) => ({ ...old, ...result })); }, "Permissão atualizada.", false)}>{member.benefits_enabled ? "Bloquear benefícios" : "Permitir benefícios"}</button><button className={secondaryClass} disabled={busy} onClick={() => void run(async () => { await request("/api/painel/clubes/membros", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "remove", subscriptionId: selectedSubscription, memberId: member.id }) }); const result = await request(`/api/painel/clubes/membros?subscriptionId=${encodeURIComponent(selectedSubscription)}`); setData((old) => ({ ...old, ...result })); }, "Dependente removido.", false)}>Remover</button></div>}</article>)}</section>}</div>;
  if (flow === "leitor") body = <div className="max-w-2xl space-y-5">
    <section className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <h2 className="text-lg font-extrabold text-ink">Validar uma carteirinha</h2>
      <p className="mt-1 text-sm leading-6 text-muted">Peça ao cliente para abrir a carteirinha no celular. Leia ou cole o código apresentado e confira a resposta antes de liberar o benefício.</p>
      <form className="mt-5 grid gap-4" onSubmit={(event) => { event.preventDefault(); setValidationResult(null); if (!String(fields.token || "").trim()) { setError("Informe o código apresentado pelo cliente."); return; } void run(async () => { const result = await request("/api/painel/clubes/acesso/validar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: String(fields.token).trim(), method: fields.method || "qr" }) }); setValidationResult(result); set("token", ""); }, "Carteirinha válida. Confira o cliente e o clube abaixo.", false); }}>
        {label("Código apresentado pelo cliente", "token", "Leia ou cole o código da carteirinha")}
        {select("Tipo de carteirinha", "method", [["qr", "QR Code no celular"], ["nfc", "NFC"], ["printed", "Cartão impresso"]])}
        <button className={`${buttonClass} sm:w-fit`} disabled={busy}>{busy ? "Conferindo…" : "Conferir acesso"}</button>
      </form>
      {validationResult?.valid && <div role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"><p className="font-extrabold">Acesso permitido</p><p className="mt-1">{validationResult.customer} · {validationResult.club}</p></div>}
      <p className="mt-4 text-xs leading-5 text-muted">O QR Code pessoal expira e só pode ser usado uma vez. O QR Code de divulgação do clube não serve como carteirinha.</p>
    </section>
    <details className="rounded-2xl border border-line bg-white p-5 sm:p-6"><summary className="cursor-pointer text-sm font-extrabold text-ink">Emitir ou administrar uma carteirinha</summary>
      <div className="mt-4 grid gap-4"><p className="text-sm leading-6 text-muted">Use esta área se um cliente precisar de um cartão impresso, NFC ou novo código. Se tiver dúvida, consulte a ajuda antes de emitir.</p>
        {label("Buscar assinante", "subscriptionSearch", "Nome ou clube")}
        <select aria-label="Assinante" className={inputClass} value={fields.subscriptionId || ""} onChange={(e) => set("subscriptionId", e.target.value)}><option value="">Selecione o assinante</option>{visibleSubscribers.map((s) => <option key={s.id} value={s.id}>{s.customer_name} · {s.plan_name}</option>)}</select>
        {select("Tipo de carteirinha", "kind", [["qr", "QR temporário"], ["nfc_basic", "NFC"], ["printed", "Cartão impresso"]])}
        <button className={buttonClass} disabled={busy || !fields.subscriptionId} onClick={() => void run(() => request("/api/painel/clubes/acesso/emitir", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscriptionId: fields.subscriptionId, kind: fields.kind || "qr" }) }), "Carteirinha emitida.", false)}>Emitir carteirinha</button>
        {data.result?.token && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm">Código emitido: <code className="break-all select-all">{data.result.token}</code></p>}
        <h3 className="font-semibold text-ink">Cartões NFC e impressos ativos</h3>
        {(data.credentials || []).length === 0 ? <p className="text-sm text-muted">Nenhum cartão cadastrado.</p> : (data.credentials || []).map((credential: Row) => <article key={credential.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm"><span>{credential.customer_name} · {credential.plan_name} · {credential.kind === "printed" ? "Impresso" : "NFC"}</span><button className={secondaryClass} disabled={busy} onClick={() => void run(() => request("/api/painel/clubes/acesso/revogar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credentialId: credential.id }) }), "Cartão cancelado.")}>Cancelar cartão</button></article>)}
      </div>
    </details>
  </div>;
  if (flow === "reconciliacao") body = <><button className={secondaryClass} onClick={() => void load()}>Atualizar conferência</button><div className="grid gap-4 lg:grid-cols-2"><section className="space-y-3 rounded-xl border border-line bg-white p-4"><h2 className="font-semibold">Conferência interna</h2>{data.local?.error ? <p role="alert">{data.local.error}</p> : (data.local?.checks || []).map((check: Row) => <div key={check.code} className="flex justify-between gap-3 border-b border-line py-2 text-sm"><span>{reconciliationLabels[check.code] || "Ocorrências a revisar"}</span><b>{check.sampledCount || 0}</b></div>)}<p className="text-xs text-muted">Os números são uma amostra das ocorrências encontradas.</p></section><section className="space-y-3 rounded-xl border border-line bg-white p-4"><h2 className="font-semibold">Conferência com cobranças</h2>{data.remote?.error ? <p role="alert">{data.remote.error}</p> : <><p className="text-sm">Pagamentos consultados: <b>{data.remote?.checked || 0}</b></p><p className="text-sm">Com diferença para verificar: <b>{data.remote?.mismatched || 0}</b></p>{(data.remote?.items || []).filter((item: Row) => item.findings?.length).map((item: Row) => <p key={item.localPaymentId} className="rounded-lg bg-amber-50 p-3 text-sm">Pagamento de {money(Number(item.localAmountCents))}: conferir no Asaas.</p>)}</>}</section></div></>;
  if (flow === "relatorios") body = <div className="space-y-5">
    <section className="rounded-2xl border border-line bg-white p-5"><h2 className="text-lg font-extrabold text-ink">Escolha o período</h2><p className="mt-1 text-sm text-muted">Veja os pagamentos e acessos registrados entre as datas escolhidas. As assinaturas ativas mostram a situação atual.</p><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="space-y-1 text-sm"><span>Data inicial</span><input className={inputClass} type="date" value={fields.start || today()} max={fields.end || undefined} onChange={(e) => set("start", e.target.value)} /></label><label className="space-y-1 text-sm"><span>Data final</span><input className={inputClass} type="date" value={fields.end || today()} min={fields.start || undefined} onChange={(e) => set("end", e.target.value)} /></label><button className={`${buttonClass} self-end`} disabled={busy} onClick={() => void run(async () => { if (!fields.start || !fields.end || fields.start > fields.end) throw new Error("Confira as datas do período."); const result = await request(`/api/painel/clubes/relatorios?start=${fields.start}&end=${fields.end}`); setData(result); }, "Relatório atualizado.", false)}>Ver resultados</button></div></section>
    {data.period ? <section className="rounded-2xl border border-line bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-extrabold text-ink">Resultados do período</h2><p className="mt-1 text-xs text-muted">{new Date(`${data.period.start}T12:00:00`).toLocaleDateString("pt-BR")} a {new Date(`${data.period.end}T12:00:00`).toLocaleDateString("pt-BR")}</p></div><button className={secondaryClass} disabled={busy} onClick={() => void exportCsv(`/api/painel/clubes/relatorios?start=${data.period.start}&end=${data.period.end}&format=csv`, "clubes-relatorio.csv")}>Baixar planilha</button></div><dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Assinaturas ativas hoje", data.totals?.subscriptions?.active || 0], ["Pagamentos confirmados", data.totals?.payments?.confirmed_count || 0], ["Valor registrado", money(Number(data.totals?.payments?.confirmed_cents || 0))], ["Entradas aceitas", data.totals?.checkins?.accepted || 0]].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-brand-soft/40 p-4"><dt className="text-xs font-semibold text-muted">{label}</dt><dd className="mt-2 text-xl font-extrabold text-ink">{value}</dd></div>)}</dl><p className="mt-4 text-xs leading-5 text-muted">Os valores refletem os pagamentos registrados no sistema, conforme a data em que foram criados. Não representam necessariamente o valor já recebido na conta.</p></section> : <p className="rounded-2xl border border-line bg-white p-5 text-sm text-muted">Escolha o período e clique em Ver resultados para acompanhar seu clube.</p>}
  </div>;
  if (flow === "integracoes") body = <div className="max-w-2xl space-y-4">
    <section className="rounded-2xl border border-line bg-white p-5 sm:p-6 space-y-3"><h2 className="text-lg font-extrabold text-ink">Escolha como receber pelos clubes</h2><p className="text-sm text-muted">O dinheiro dos clubes vai diretamente para a conta do seu estabelecimento. A mensalidade do FolhaAgenda é separada. Configurar pagamentos é opcional para publicar, mas necessário para aceitar assinaturas e cobranças online.</p><div className="flex flex-wrap gap-2"><a className={secondaryClass} href={`/api/painel/clubes/mercadopago/conectar?estabelecimento=${encodeURIComponent(tenantSlug)}`}>Conectar Mercado Pago</a><button className={secondaryClass} onClick={() => document.getElementById("club-asaas-setup")?.scrollIntoView({behavior:"smooth"})}>Configurar Asaas</button></div><details className="rounded-lg bg-brand-soft/40 p-3 text-sm"><summary className="cursor-pointer font-bold">Tutorial: como conectar sua conta</summary><ol className="mt-2 list-decimal pl-5 space-y-1"><li>Escolha Mercado Pago ou Asaas.</li><li>No Mercado Pago, entre na sua conta e autorize a conexão.</li><li>No Asaas, obtenha a chave de acesso e o código de segurança para receber as confirmações de pagamento. Siga as instruções abaixo.</li><li>Confira se a conexão está ativa antes de aceitar assinaturas e pagamentos.</li></ol><p className="mt-2 text-amber-900">A conexão Mercado Pago está em preparação: cobranças de clubes permanecem disponíveis somente pelo Asaas até essa opção ser liberada para os clientes.</p></details></section>
    <section className="rounded-2xl border border-line bg-white p-5 space-y-3" aria-label="Status do Mercado Pago"><h3 className="font-extrabold text-ink">Mercado Pago — conexão simplificada</h3><p className="text-sm text-muted">Clique em Conectar Mercado Pago, entre na sua conta e autorize o FolhaAgenda. Seus recebimentos serão destinados à sua própria conta.</p><a className={secondaryClass} href={`/api/painel/clubes/mercadopago/conectar?estabelecimento=${encodeURIComponent(tenantSlug)}`}>Conectar minha conta Mercado Pago</a><details className="text-sm rounded-lg bg-brand-soft/40 p-3"><summary className="cursor-pointer font-bold">Ver tutorial passo a passo</summary><ol className="list-decimal pl-5 mt-2 space-y-2"><li>Tenha uma conta Mercado Pago do seu estabelecimento.</li><li>Clique em Conectar minha conta.</li><li>Faça login diretamente no Mercado Pago e autorize o acesso.</li><li>Você voltará automaticamente ao FolhaAgenda.</li><li>Aguarde a liberação dessa opção antes de oferecê-la aos clientes.</li></ol></details></section>
    <div id="club-asaas-setup" />
    <section className="rounded-2xl border border-line bg-white p-5 sm:p-6"><h2 className="text-lg font-extrabold text-ink">Receber pagamentos do clube</h2><p className="mt-2 text-sm leading-6 text-muted">Conecte a conta Asaas do estabelecimento. Assim, o cliente pode solicitar a assinatura e o sistema recebe a confirmação da cobrança.</p><p className={`mt-4 rounded-xl p-3 text-sm font-bold ${data.connected ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>{data.connected ? "Conta de pagamentos conectada" : "Conta de pagamentos ainda não conectada"}{data.environment ? ` · ${data.environment === "production" ? "Uso real" : "Teste"}` : ""}</p>
      <div className="mt-5 grid gap-4"><p className="text-xs leading-5 text-muted">Você precisará da chave de acesso da conta Asaas e do código de segurança usado nas confirmações de pagamento. Se não tiver esses dados, <Link href={`${panelPath("/painel/ajuda")}#pagamentos-clube`} className="font-bold text-brand-ink underline">veja o tutorial</Link> ou fale com o suporte. Nunca envie chaves por mensagem.</p>{select("Como deseja usar a conta?", "environment", [["sandbox", "Testar sem cobrar clientes"], ["production", "Receber pagamentos reais"]])}{label("Chave da conta Asaas", "apiKey", "Cole a chave aqui", "password")}{label("Código de segurança das confirmações", "webhookToken", "Pelo menos 32 caracteres", "password")}{submit("Conectar conta de pagamentos", () => request("/api/painel/clubes/asaas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ environment: fields.environment, apiKey: fields.apiKey, webhookToken: fields.webhookToken }) }), "Conta de pagamentos conectada.")}</div>
    </section>
    {data.connected && <details className="rounded-2xl border border-line bg-white p-5"><summary className="cursor-pointer text-sm font-bold text-ink">Mais opções da conexão</summary><p className="mt-3 text-xs leading-5 text-muted">Desconectar pode interromper novas cobranças e confirmações. Procure o suporte antes de usar esta opção se já houver assinantes.</p><div className="mt-3">{submit("Desconectar conta", () => request("/api/painel/clubes/asaas", { method: "DELETE" }), "Conta desconectada.")}</div></details>}
  </div>;
  if (flow === "auditoria") body = <><p className="text-sm text-muted">Veja as alterações recentes feitas nos clubes.</p><button className={secondaryClass} onClick={() => void exportCsv("/api/painel/clubes/auditoria?limit=500&format=csv", "clubes-auditoria.csv")}>Baixar histórico</button><div className="space-y-2">{(data.items || []).length === 0 ? <p className="text-sm text-muted">Nenhuma alteração recente.</p> : (data.items || []).map((item: Row) => <article key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-white p-3 text-sm"><span>{auditLabels[item.action] || "Outra alteração no clube"}</span><time className="text-muted">{new Date(item.created_at).toLocaleString("pt-BR")}</time></article>)}</div></>;
  if (flow === "politicas") body = <div className="space-y-3"><select className={inputClass} value={fields.planId || ""} onChange={(e) => set("planId", e.target.value)}><option value="">Selecione o clube</option>{clubs.map((c) => <option key={c.id} value={c.id}>{c.name} · {clubStatus[c.status] || "Situação indisponível"}</option>)}</select><button className={secondaryClass} onClick={() => void run(async () => { const result = await request(`/api/painel/clubes/${fields.planId}/politicas`); setData((old) => ({ ...old, ...result })); setFields((old) => ({ ...old, ...result.settings })); return result; }, "Regras carregadas.", false)}>Ver regras</button>{data.settings && <><p className="text-sm text-muted">As regras só podem ser alteradas enquanto o clube estiver em rascunho.</p>{select("Regra para cancelamentos", "cancellation_credit_policy", [["always_return", "Sempre devolver créditos"], ["return_before_deadline", "Devolver antes do prazo"], ["never_return", "Nunca devolver créditos"]])}{label("Prazo mínimo para devolução (horas)", "cancellation_deadline_hours")}{select("Regra para faltas", "no_show_credit_policy", [["consume", "Consumir crédito"], ["return", "Devolver crédito"]])}{submit("Salvar regras", () => request(`/api/painel/clubes/${fields.planId}/politicas`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cancellation_credit_policy: fields.cancellation_credit_policy, cancellation_deadline_hours: Number(fields.cancellation_deadline_hours), no_show_credit_policy: fields.no_show_credit_policy }) }), "Regras salvas.")}</>}</div>;

  return <div className="mx-auto max-w-6xl space-y-6 p-2 sm:p-4">{heading}
    <nav aria-label="Páginas do clube" className="space-y-3">
      <div className="flex flex-wrap gap-2 rounded-2xl border border-line bg-white/70 p-2">{everydayFlows.map(navLink)}</div>
      <div className="flex flex-wrap gap-3">
        <details className="rounded-xl border border-line bg-white px-3 py-2 text-sm text-muted"><summary className="cursor-pointer font-semibold text-ink">Outras tarefas</summary><div className="mt-3 flex flex-wrap gap-2">{extraFlows.map(navLink)}</div></details>
        <details className="rounded-xl border border-line bg-white px-3 py-2 text-sm text-muted"><summary className="cursor-pointer font-semibold text-ink">Configurações avançadas</summary><p className="mt-2 max-w-md text-xs leading-5">Pagamentos, regras e conferências. Se precisar, <a href="mailto:contato@folhaagenda.com.br?subject=Ajuda%20com%20clubes" className="font-bold text-brand-ink underline">fale com o suporte</a>.</p><div className="mt-3 flex flex-wrap gap-2">{advancedFlows.map(navLink)}</div></details>
      </div>
    </nav>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
    {body}
    {advancedFlows.includes(flow) && <aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/20 bg-brand-soft/40 p-4"><div><h2 className="text-sm font-extrabold text-ink">Precisa de ajuda nesta configuração?</h2><p className="mt-1 text-xs leading-5 text-muted">Consulte o passo a passo ou fale com a equipe antes de alterar pagamentos e regras.</p></div><div className="flex flex-wrap gap-3"><Link href={helpHref} className="text-sm font-bold text-brand-ink underline">Ver tutorial</Link><a href="mailto:contato@folhaagenda.com.br?subject=Ajuda%20com%20clubes" className="text-sm font-bold text-brand-ink underline">Falar com o suporte</a></div></aside>}
  </div>;
}
