"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Building2, CalendarClock, CheckCircle2, ChevronRight, Clock3, LayoutDashboard, LogOut, Search, ShieldCheck, TriangleAlert } from "lucide-react";

type Establishment = { id: string; slug: string; name: string; address_city: string | null; address_state: string | null; plan: string; subscription_status: string; created_at: string; trial_ends_at?: string | null; paid_until?: string | null; promotional_access_until?: string | null; current_period_end?: string | null };
type Summary = { total: number; active: number; suspended: number; expiring: number };

export default function AdminPage() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(false);
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Establishment[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Summary>({ total: 0, active: 0, suspended: 0, expiring: 0 });

  const loadEstablishments = async (search = query, nextPage = 1, append = false) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/establishments?q=${encodeURIComponent(search)}&page=${nextPage}`, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) { setAuthenticated(false); return; }
      if (!response.ok) throw new Error(data.error || "Falha ao buscar estabelecimentos.");
      setItems((current) => append ? [...current, ...(data.establishments || [])] : (data.establishments || []));
      setHasMore(Boolean(data.hasMore));
      setPage(nextPage);
      const summaryResponse = await fetch("/api/admin/establishments?summary=1", { cache: "no-store" });
      if (summaryResponse.ok) setSummary((await summaryResponse.json()).summary);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha de conexão."); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/admin/auth", { cache: "no-store" }).then((response) => response.json()).then((data) => {
      if (!active) return;
      if (data.authenticated) { setAuthenticated(true); void loadEstablishments("", 1); }
    }).catch(() => {}).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const login = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Não foi possível entrar.");
      setPassword(""); setAuthenticated(true); await loadEstablishments("", 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha de conexão."); }
    finally { setBusy(false); }
  };

  const logout = async () => { await fetch("/api/admin/auth", { method: "DELETE" }); setAuthenticated(false); setItems([]); router.refresh(); };

  if (loading) return <main className="grid min-h-screen place-items-center bg-[#f4f6f8] text-sm text-slate-600">Carregando acesso administrativo…</main>;
  if (!authenticated) return <main className="grid min-h-screen place-items-center bg-[#f4f6f8] p-4"><form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-lg"><div className="flex items-center gap-2 text-slate-800"><ShieldCheck /><h1 className="text-xl font-bold">FolhaAgenda · Operações</h1></div><p className="text-sm text-slate-600">Console administrativo protegido.</p><label className="block text-sm font-semibold">Usuário<input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" required /></label><label className="block text-sm font-semibold">Senha<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3" required /></label>{error && <p role="alert" className="text-sm text-red-700">{error}</p>}<button disabled={busy} className="min-h-11 w-full rounded-lg bg-slate-900 px-4 font-bold text-white disabled:opacity-50">{busy ? "Verificando…" : "Entrar"}</button></form></main>;

  const cards = [{ label: "Estabelecimentos", value: summary.total, icon: Building2, tone: "text-slate-700 bg-slate-100" }, { label: "Acessos ativos", value: summary.active, icon: CheckCircle2, tone: "text-emerald-700 bg-emerald-50" }, { label: "Suspensos", value: summary.suspended, icon: TriangleAlert, tone: "text-rose-700 bg-rose-50" }, { label: "Vencem em 7 dias", value: summary.expiring, icon: CalendarClock, tone: "text-amber-700 bg-amber-50" }];
  return <main className="min-h-screen bg-[#f4f6f8] text-slate-900"><aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex"><div className="flex h-16 items-center gap-3 border-b border-slate-200 px-6"><span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-900 text-white"><Activity size={18}/></span><span className="font-bold">FA <span className="font-medium text-slate-500">Operations</span></span></div><nav aria-label="Menu administrativo" className="space-y-1 p-4"><p className="px-3 pb-2 pt-3 text-[11px] font-bold uppercase tracking-widest text-slate-400">Workspace</p><a href="#overview" className="flex min-h-11 items-center gap-3 rounded-lg bg-slate-100 px-3 text-sm font-semibold text-slate-900"><LayoutDashboard size={17}/>Visão geral</a><a href="#estabelecimentos" className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-50"><Building2 size={17}/>Estabelecimentos</a></nav><div className="mt-auto border-t border-slate-200 p-4"><button onClick={() => void logout()} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-50"><LogOut size={17}/>Encerrar sessão</button></div></aside><div className="lg:pl-64"><header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8"><div className="flex items-center gap-2 text-sm text-slate-500"><span className="lg:hidden font-bold text-slate-900">FA Operations</span><span className="hidden lg:inline">Workspace</span><ChevronRight size={14}/><span className="font-semibold text-slate-800">Visão geral</span></div><div className="flex items-center gap-3"><span className="hidden text-xs text-slate-500 sm:inline">Acesso proprietário</span><button onClick={() => void logout()} className="min-h-10 rounded-lg border border-slate-200 px-3 text-sm font-semibold lg:hidden">Sair</button><span className="grid h-9 w-9 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white">AD</span></div></header><div className="mx-auto max-w-[1440px] space-y-7 p-5 sm:p-8"><section id="overview"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-slate-500">Operações da plataforma</p><h1 className="mt-2 text-2xl font-bold tracking-tight">Visão geral</h1><p className="mt-1 text-sm text-slate-500">Acompanhe acessos e gerencie estabelecimentos.</p></div><span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600"><span className="h-2 w-2 rounded-full bg-emerald-500"/>Sistema operacional</span></div><div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({label,value,icon:Icon,tone})=><article key={label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">{label}</span><span className={`grid h-9 w-9 place-items-center rounded-lg ${tone}`}><Icon size={17}/></span></div><p className="mt-4 text-3xl font-bold tracking-tight">{value}</p><p className="mt-1 text-xs text-slate-400">Dados atualizados agora</p></article>)}</div></section><section id="estabelecimentos" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5 sm:px-6"><div><h2 className="text-base font-bold">Estabelecimentos</h2><p className="mt-1 text-sm text-slate-500">Pesquise contas e abra os detalhes operacionais.</p></div><span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{summary.total} contas</span></div><form className="flex gap-2 border-b border-slate-100 p-4 sm:px-6" onSubmit={(event) => { event.preventDefault(); void loadEstablishments(query, 1); }}><label className="relative min-w-0 flex-1"><span className="sr-only">Buscar por nome, slug ou cidade</span><Search className="absolute left-3 top-3.5 text-slate-400" size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nome, slug ou cidade" className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200" /></label><button disabled={busy} className="min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50">Buscar</button></form>{error && <p role="alert" className="p-4 text-sm text-rose-700">{error}</p>}<div className="divide-y divide-slate-100">{items.map((item) => <a key={item.id} href={`/admin/establishments/${item.id}`} className="grid gap-3 px-5 py-4 transition hover:bg-slate-50 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:px-6"><div className="min-w-0"><h3 className="truncate text-sm font-semibold">{item.name}</h3><p className="mt-1 truncate text-xs text-slate-500">/{item.slug}{item.address_city ? ` · ${item.address_city}${item.address_state ? `, ${item.address_state}` : ""}` : ""}</p></div><span className="w-fit rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{item.plan}</span><div className="flex items-center justify-between gap-4 sm:justify-end"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${item.promotional_access_until && new Date(item.promotional_access_until)>new Date()?"bg-blue-50 text-blue-700":item.subscription_status==='active'||item.subscription_status==='trialing'?"bg-emerald-50 text-emerald-700":item.subscription_status==='suspended'?"bg-rose-50 text-rose-700":"bg-slate-100 text-slate-600"}`}>{item.promotional_access_until&&new Date(item.promotional_access_until)>new Date()?"promocional":item.subscription_status}</span><ChevronRight size={16} className="text-slate-400"/></div></a>)}</div>{!items.length && !busy && <p className="px-6 py-12 text-center text-sm text-slate-500">Nenhum estabelecimento encontrado.</p>}{hasMore && <div className="border-t border-slate-100 p-4"><button disabled={busy} onClick={() => void loadEstablishments(query, page + 1, true)} className="min-h-11 w-full rounded-lg border border-slate-300 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">{busy ? "Carregando…" : "Carregar mais"}</button></div>}</section></div></div></main>;
}
