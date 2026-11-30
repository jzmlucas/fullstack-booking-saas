import type { Metadata } from "next";
import Link from "next/link";
import { CookiePreferencesButton } from "@/components/features/consent/cookie-preferences-button";
import { Cookie, ExternalLink, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Política de cookies e armazenamento | FolhaAgenda",
  description: "Saiba quais cookies e dados locais o FolhaAgenda usa, para que servem e como alterar suas preferências.",
  alternates: { canonical: "/cookies" },
};

const cookieRows = [
  { name: "__Host-hdm_session (produção) · hdm_session (desenvolvimento)", purpose: "Manter a sessão autenticada do painel do negócio.", category: "Necessário", duration: "8 horas; até 30 dias quando a opção de sessão prolongada é marcada. Sessões de demonstração: 1 hora." },
  { name: "hdm_booking_actor", purpose: "Reconhecer de forma segura o navegador em operações públicas de agendamento e ajudar a prevenir abuso.", category: "Necessário", duration: "Até 1 ano, conforme o prazo definido no código." },
  { name: "folhaagenda_club_portal", purpose: "Manter a sessão no portal de clientes de clubes.", category: "Necessário", duration: "Até 7 dias." },
  { name: "folhaagenda_club_customer", purpose: "Manter a sessão da conta do cliente de clube.", category: "Necessário", duration: "Até 30 dias; o prazo efetivo também depende da sessão criada para a conta." },
  { name: "club_mp_oauth_state", purpose: "Validar a etapa de conexão OAuth do Mercado Pago no painel do negócio.", category: "Necessário", duration: "10 minutos; limitado ao caminho de conexão correspondente." },
];

const localRows = [
  ["E-mail lembrado no acesso", "Preencher o e-mail de login no próximo acesso."],
  ["Preferência do menu do painel", "Manter o menu lateral aberto ou recolhido."],
  ["Progresso do guia do painel", "Lembrar a etapa, conclusão ou dispensa do guia."],
  ["Exemplos da prévia de WhatsApp", "Manter os valores de demonstração editados pelo usuário."],
];

export default async function CookiesPage({ searchParams }: { searchParams: Promise<{ origem?: string }> }) {
  const { origem } = await searchParams;
  const businessJourney = origem === "negocios";
  const returnHref = businessJourney ? "/" : "/clubes/portal";
  const returnLabel = businessJourney ? "← Voltar ao FolhaAgenda" : "← Voltar ao portal de clubes";

  return (
    <main className="min-h-screen bg-canvas px-4 py-10 text-ink sm:px-6 sm:py-16">
      <article className="mx-auto max-w-5xl overflow-hidden rounded-[2rem] border border-line bg-white shadow-sm">
        <header className="bg-gradient-to-br from-brand-soft via-white to-white px-6 py-8 sm:px-10 sm:py-11">
          <Link href={returnHref} className="text-sm font-bold text-brand-ink hover:underline">{returnLabel}</Link>
          <div className="mt-8 flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white text-brand-dark shadow-sm"><Cookie aria-hidden="true" className="h-6 w-6" /></span>
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Cookies e armazenamento local</h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">Explicamos o que fica no seu navegador, por que usamos esses recursos e como mudar sua escolha. Não usamos a palavra “cookie” para esconder preferências que são armazenadas de outra forma.</p>
              <p className="mt-3 text-xs font-semibold text-muted">Atualizada em 13 de outubro de 2026.</p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <CookiePreferencesButton className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-ink transition hover:bg-brand-dark hover:text-white" />
            <Link href="/legal#privacidade" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-bold text-ink hover:border-brand/40">Ver privacidade e LGPD</Link>
          </div>
        </header>

        <div className="space-y-10 px-6 py-8 sm:px-10 sm:py-10">
          <section aria-labelledby="what-we-use">
            <div className="flex items-center gap-2"><ShieldCheck aria-hidden="true" className="h-5 w-5 text-brand-dark" /><h2 id="what-we-use" className="text-xl font-extrabold">O que usamos hoje</h2></div>
            <p className="mt-3 max-w-4xl text-sm leading-6 text-muted">O FolhaAgenda usa cookies técnicos para autenticação, segurança e sessões. Também pode usar armazenamento local do navegador para preferências funcionais, somente quando essa categoria estiver autorizada. No código atual não encontramos ferramentas de análise de audiência nem tags de publicidade.</p>
            <p className="mt-3 max-w-4xl text-sm leading-6 text-muted">O widget Turnstile da Cloudflare pode ser carregado durante o cadastro ou em uma etapa de agendamento sinalizada como suspeita, quando configurado. Ele é usado para proteção contra bots e abuso. Como serviço externo, eventual armazenamento criado pelo widget pode depender da configuração e do navegador e não está listado como cookie próprio do FolhaAgenda. A Cloudflare pode tratar dados técnicos conforme sua própria documentação e política de privacidade; consulte o <a className="font-bold text-brand-ink underline underline-offset-4" href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noreferrer">aviso de privacidade da Cloudflare <ExternalLink aria-hidden="true" className="inline h-3.5 w-3.5" /></a>.</p>
          </section>

          <section aria-labelledby="cookie-inventory">
            <h2 id="cookie-inventory" className="text-xl font-extrabold">Cookies usados pelo serviço</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Os prazos abaixo refletem os valores definidos no código. Sessões podem terminar antes por logout, expiração ou outras regras de segurança.</p>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-line">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead className="bg-canvas text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-3 font-extrabold">Nome</th><th className="px-4 py-3 font-extrabold">Finalidade</th><th className="px-4 py-3 font-extrabold">Categoria</th><th className="px-4 py-3 font-extrabold">Prazo</th></tr></thead>
                <tbody>{cookieRows.map((row) => <tr key={row.name} className="border-t border-line align-top"><td className="px-4 py-4 font-semibold text-ink">{row.name}</td><td className="px-4 py-4 leading-5 text-muted">{row.purpose}</td><td className="px-4 py-4 text-muted">{row.category}</td><td className="px-4 py-4 leading-5 text-muted">{row.duration}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">Cookies de sessão são removidos ao encerrar a sessão do navegador quando não têm prazo persistente configurado. A aplicação também pode removê-los antes.</p>
          </section>

          <section aria-labelledby="local-storage">
            <h2 id="local-storage" className="text-xl font-extrabold">Preferências guardadas neste navegador</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Essas informações usam o armazenamento local do navegador, não são cookies e não são enviadas ao servidor como parte do próprio armazenamento. A categoria “Preferências funcionais” controla se elas podem permanecer salvas entre acessos.</p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">{localRows.map(([title, description]) => <li key={title} className="rounded-2xl border border-line bg-white p-4"><h3 className="font-bold text-ink">{title}</h3><p className="mt-1 text-sm leading-5 text-muted">{description}</p></li>)}</ul>
            <p className="mt-3 text-xs leading-5 text-muted">O projeto não define uma data de expiração individual para esses valores. Se você desativar a categoria funcional no painel, os dados locais identificados por essa categoria serão removidos. Limpar os dados do navegador também os apaga.</p>
          </section>

          <section aria-labelledby="choices" className="rounded-3xl border border-brand/20 bg-brand-soft/60 p-5 sm:p-6">
            <h2 id="choices" className="text-xl font-extrabold">Suas opções</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-white p-4"><h3 className="font-bold">Somente essenciais</h3><p className="mt-1 text-sm leading-5 text-muted">Mantém os cookies necessários e desativa preferências funcionais salvas no navegador.</p></div>
              <div className="rounded-2xl bg-white p-4"><h3 className="font-bold">Recomendados</h3><p className="mt-1 text-sm leading-5 text-muted">Inclui os necessários e as preferências funcionais atualmente disponíveis.</p></div>
              <div className="rounded-2xl bg-white p-4"><h3 className="font-bold">Todos</h3><p className="mt-1 text-sm leading-5 text-muted">Ativa todas as categorias atualmente disponíveis. Hoje, análise e publicidade não estão ativadas.</p></div>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted">“Todos” e “recomendados” têm o mesmo efeito enquanto as únicas opções não essenciais disponíveis forem funcionais. Você pode mudar ou revogar sua escolha a qualquer momento por este painel. A preferência fica neste navegador; não há registro de consentimento associado à sua conta no código atual.</p>
            <div className="mt-4"><CookiePreferencesButton className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-extrabold text-ink hover:bg-brand-dark hover:text-white" /></div>
          </section>

          <section aria-labelledby="external-controls">
            <h2 id="external-controls" className="text-xl font-extrabold">Como controlar pelo navegador</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Você também pode bloquear ou apagar cookies nas configurações do navegador. Isso pode encerrar sessões e impedir recursos que dependem de autenticação. A remoção de cookies pelo navegador não altera, por si só, a preferência registrada no armazenamento local do FolhaAgenda.</p>
          </section>

          <section aria-labelledby="legal-references">
            <h2 id="legal-references" className="text-xl font-extrabold">Referências e contato</h2>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-muted">
              <li><a className="font-bold text-brand-ink underline underline-offset-4" href="https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_orientativo_cookies_e_protecao_de_dados_pessoais" target="_blank" rel="noreferrer">Guia orientativo da ANPD sobre cookies e proteção de dados pessoais <ExternalLink aria-hidden="true" className="inline h-3.5 w-3.5" /></a></li>
              <li><a className="font-bold text-brand-ink underline underline-offset-4" href="https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-emite-recomendacoes-para-adequacao-da-pratica-de-coleta-de-cookies-do-portal-gov.br" target="_blank" rel="noreferrer">Recomendações da ANPD sobre escolhas de cookies <ExternalLink aria-hidden="true" className="inline h-3.5 w-3.5" /></a></li>
              <li><a className="font-bold text-brand-ink underline underline-offset-4" href="https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm" target="_blank" rel="noreferrer">Lei Geral de Proteção de Dados Pessoais — texto oficial <ExternalLink aria-hidden="true" className="inline h-3.5 w-3.5" /></a></li>
              <li><Link href="/legal#privacidade" className="font-bold text-brand-ink underline underline-offset-4">Política de Privacidade do FolhaAgenda</Link></li>
            </ul>
            <p className="mt-4 text-sm leading-6 text-muted">Dúvidas ou solicitações de privacidade: <a className="font-bold text-brand-ink underline underline-offset-4" href="mailto:contato@folhaagenda.com.br?subject=Privacidade%20e%20cookies">contato@folhaagenda.com.br</a>.</p>
            <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">Esta página descreve o comportamento observado no código do FolhaAgenda. Configurações de produção e serviços contratados podem influenciar o comportamento efetivo. A publicação desta política deve passar por revisão jurídica e conferência das configurações de produção.</p>
          </section>
        </div>
      </article>
    </main>
  );
}
