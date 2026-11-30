import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/layout/site-footer";
import { Header } from "@/components/layout/site-header";

export const metadata: Metadata = {
  title: "Sobre o FolhaAgenda | Agenda e gestão para serviços",
  description: "Conheça as ferramentas do FolhaAgenda para organizar agendamentos, clientes, equipes e serviços em um só painel.",
  alternates: { canonical: "/sobre" },
};

const recursos = [
  { title: "Agendamentos e equipe", text: "Organize horários, serviços, profissionais e a disponibilidade do estabelecimento em um só painel." },
  { title: "Clubes de assinatura", text: "Estruture planos, benefícios, créditos e cobranças recorrentes conforme as integrações e configurações habilitadas." },
  { title: "Comunicação automatizada", text: "Configure lembretes e confirmações via WhatsApp quando a integração estiver conectada." },
  { title: "Sua marca, sua experiência", text: "Personalize a presença digital e a experiência de agendamento oferecida aos seus clientes." },
];

export default function SobrePage() {
  return <div className="marketing-site min-h-screen bg-white text-ink">
    <Header />
    <main className="mx-auto max-w-6xl px-5 pb-20 pt-36 sm:px-8">
      <h1 className="max-w-4xl text-4xl font-extrabold tracking-tight sm:text-6xl">Um caminho simples do interesse do cliente ao horário na agenda.</h1>
      <p className="mt-7 max-w-3xl text-lg leading-8 text-muted">O FolhaAgenda reúne uma página para apresentar serviços e horários e ferramentas para organizar a rotina da equipe. Pelo link, o cliente escolhe um horário disponível e confirma o agendamento; você acompanha a operação no painel. Recursos de WhatsApp, personalização e clubes variam conforme o plano e as configurações habilitadas.</p>
      <section aria-labelledby="recursos" className="mt-16">
        <h2 id="recursos" className="text-2xl font-bold sm:text-3xl">O que você pode organizar com o FolhaAgenda</h2>
        <div className="mt-7 grid gap-5 md:grid-cols-2">{recursos.map(item => <article key={item.title} className="rounded-3xl border border-black/10 bg-[#E8F8F3] p-7"><h3 className="text-xl font-bold">{item.title}</h3><p className="mt-3 leading-7 text-muted">{item.text}</p></article>)}</div>
      </section>
      <section aria-labelledby="transparencia" className="mt-16 rounded-3xl bg-brand-soft p-7 sm:p-10">
        <h2 id="transparencia" className="text-2xl font-bold">Transparência e contato</h2>
        <p className="mt-3 max-w-3xl leading-7">Conheça as condições de utilização e as informações de privacidade antes de contratar. A disponibilidade de recursos e integrações pode variar conforme o plano e a configuração do estabelecimento.</p>
        <div className="mt-5 flex flex-wrap gap-5 text-sm font-semibold"><a className="underline" href="mailto:contato@folhaagenda.com.br">contato@folhaagenda.com.br</a><Link className="underline" href="/legal?origem=negocios">Termos de uso</Link><Link className="underline" href="/cookies?origem=negocios">Privacidade e cookies</Link></div>
      </section>
      <div className="mt-12 flex flex-wrap gap-4"><Link href="/cadastro" className="rounded-full bg-brand px-7 py-3 font-bold text-white">Testar por 14 dias, sem cartão</Link><Link href="/clubes-para-negocios" className="rounded-full border border-black/10 px-7 py-3 font-bold">Avaliar planos recorrentes</Link></div>
    </main><Footer />
  </div>;
}
