"use client";

import { usePanelFetch, usePanelPath } from "@/lib/panel-client";
import { useParams } from "next/navigation";
import { CircleHelp } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";

type Plan = { id: string; name: string; slug: string; description: string | null; price_cents: number; cycle_months: number; status: string };
type NfcWindow = Window & { NDEFReader?: new () => { write(message: { records: Array<{ recordType: "url"; data: string }> }): Promise<void> } };
const period = (months: number) => months === 1 ? "por mês" : months === 12 ? "por ano" : `a cada ${months} meses`;
const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const button = "min-h-11 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-slate-50";

function ShareCard({ title, description, url, fileName }: { title: string; description: string; url: string; fileName: string }) {
  const [qr, setQr] = useState("");
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (!url) return;
    let active = true;
    void QRCode.toDataURL(url, { width: 300, margin: 3, errorCorrectionLevel: "H" })
      .then((value) => { if (active) setQr(value); })
      .catch(() => { if (active) setMessage("Não foi possível gerar o QR Code."); });
    return () => { active = false; };
  }, [url]);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage("Link copiado."); }
    catch { setMessage("Não foi possível copiar. Selecione o link abaixo."); }
  }
  async function download() {
    try {
      const image = await QRCode.toDataURL(url, { width: 1200, margin: 4, errorCorrectionLevel: "H" });
      const anchor = document.createElement("a");
      anchor.href = image; anchor.download = fileName + ".png"; anchor.click();
      setMessage("QR Code pronto para compartilhar ou imprimir.");
    } catch { setMessage("Não foi possível baixar o QR Code."); }
  }
  async function writeNfc() {
    const Reader = (window as NfcWindow).NDEFReader;
    if (!Reader || !window.isSecureContext) {
      setMessage("Este navegador não grava NFC. Copie o link e grave-o como URL em um aplicativo de etiquetas NFC.");
      return;
    }
    setWriting(true); setMessage("Aproxime uma etiqueta NFC do celular.");
    try {
      await new Reader().write({ records: [{ recordType: "url", data: url }] });
      setMessage("Etiqueta NFC gravada. Faça uma leitura para conferir o destino.");
    } catch { setMessage("Não foi possível gravar a etiqueta. Confira as permissões e tente novamente."); }
    finally { setWriting(false); }
  }
  const shareText = `Conheça ${title}: ${url}`;
  return <article className="rounded-2xl border border-line bg-white p-5">
    <h2 className="text-lg font-bold text-ink">{title}</h2>
    <p className="mt-1 text-sm text-muted">{description}</p>
    <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center">
      {qr && <img src={qr} width={180} height={180} alt={`QR Code para ${title}`} className="rounded-xl border border-line p-2" />}
      <div className="min-w-0 flex-1">
        <label className="text-xs font-semibold text-muted">Link para enviar ao cliente
          <input readOnly onFocus={(event) => event.target.select()} value={url} className="mt-2 w-full rounded-xl border border-line bg-slate-50 p-3 text-sm text-ink" />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => void copy()}>Copiar link</button>
          <a className={button} href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer">Enviar pelo WhatsApp</a>
          <button type="button" className={button} onClick={() => void download()}>Baixar QR Code</button>
        </div>
        <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-brand-ink">Também quer usar uma etiqueta NFC?</summary><p className="mt-2 text-muted">Um celular compatível pode gravar o mesmo link na etiqueta. Esta opção é útil para divulgação no balcão.</p><button type="button" disabled={writing} className={`${button} mt-2`} onClick={() => void writeNfc()}>{writing ? "Aguardando etiqueta…" : "Gravar NFC"}</button></details>
      </div>
    </div>
    {message && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
  </article>;
}

export default function ClubMarketing() {
  const api = usePanelFetch();
  const panelPath = usePanelPath();
  const params = useParams<{ tenantSlug?: string }>() ?? {};
  const [origin, setOrigin] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [establishment, setEstablishment] = useState("");
  const [tenantSlug, setTenantSlug] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const [clubsResponse, authResponse] = await Promise.all([api("/api/painel/clubes"), api("/api/painel/auth")]);
      const clubs = await clubsResponse.json();
      const auth = await authResponse.json();
      if (!clubsResponse.ok) throw new Error(clubs.error || "Não foi possível carregar os clubes.");
      setPlans((clubs.clubs || []).filter((plan: Plan) => plan.status === "published"));
      setEstablishment(auth.tenant?.name || "Seu estabelecimento");
      setTenantSlug(auth.tenant?.slug || "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar os clubes."); }
    finally { setLoading(false); }
  }, [api]);
  useEffect(() => { setOrigin(window.location.origin); void refresh(); }, [refresh]);
  const slug = tenantSlug || params.tenantSlug;
  let validOrigin = "";
  try {
    const candidate = new URL(origin);
    if (["http:", "https:"].includes(candidate.protocol) && !candidate.username && !candidate.password &&
        candidate.pathname === "/" && !candidate.search && !candidate.hash) validOrigin = candidate.origin;
  } catch { /* The owner can finish entering the address. */ }
  const generalUrl = validOrigin && slug ? `${validOrigin}/${encodeURIComponent(slug)}/clubes` : "";
  return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
    <header className="flex flex-wrap items-start justify-between gap-3"><div className="space-y-2"><Link className="text-sm font-semibold text-brand-ink underline" href={panelPath("/painel/clubes")}>Voltar para clubes</Link><h1 className="text-2xl font-bold text-ink">Divulgar clubes</h1><p className="text-sm text-muted">Compartilhe uma página pronta para o cliente conhecer os planos, cadastrar-se e acompanhar a assinatura pelo celular.</p></div><Link href={`${panelPath("/painel/ajuda")}#divulgar-clube`} aria-label="Ajuda para divulgar clubes" title="Como divulgar clubes" className="grid h-10 w-10 place-items-center rounded-full border border-brand/20 bg-brand-soft text-brand-ink"><CircleHelp className="h-5 w-5" /></Link></header>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    <label className="block rounded-xl border border-line bg-white p-4 text-sm font-semibold text-ink">Endereço que o cliente consegue abrir
      <input type="url" value={origin} onChange={(event) => setOrigin(event.target.value.trim())} className="mt-2 w-full rounded-xl border border-line p-3 text-base font-normal" placeholder="https://seusite.com.br" />
      <span className="mt-2 block font-normal text-muted">O link, o QR Code e a etiqueta NFC usarão este endereço. Se a página só abrir neste computador, use um endereço que também funcione no celular antes de compartilhar.</span>
    </label>
    {origin && !validOrigin && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Informe apenas o endereço do site, começando por http:// ou https://.</p>}
    {loading ? <p role="status">Carregando clubes…</p> : <>
      {generalUrl && <ShareCard title={`Clubes de ${establishment}`} description="Mostra todos os clubes publicados. Indicado para balcão, redes sociais e cartão NFC." url={generalUrl} fileName={`clubes-${slug}`} />}
      {generalUrl && (plans.length ? <section className="space-y-4"><h2 className="text-lg font-bold text-ink">Divulgar um clube específico</h2>{plans.map((plan) => <ShareCard key={plan.id} title={plan.name} description={`${money(plan.price_cents)} ${period(plan.cycle_months)}. ${plan.description || "Veja todos os detalhes e participe pelo celular."}`} url={`${generalUrl}?plano=${encodeURIComponent(plan.slug)}`} fileName={`clube-${slug}-${plan.slug}`} />)}</section> : <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Publique um clube para divulgar o plano individualmente. A página geral já pode ser compartilhada.</p>)}
    </>}
    <section className="rounded-xl border border-line bg-white p-4 text-sm text-muted"><h2 className="font-semibold text-ink">Como usar no estabelecimento</h2><p className="mt-2">Imprima o QR Code no balcão ou envie o link. O cliente abre a página pública e cria uma conta com nome, CPF, WhatsApp e senha, ou entra com CPF e senha. Depois, escolhe o clube para assinar.</p></section>
  </main>;
}
