import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  BellRing,
  CalendarDays,
  Check,
  Repeat2,
  UserRound,
  UsersRound,
} from "lucide-react";

const featureItems = [
  { icon: CalendarDays, eyebrow: "Agendamento", title: "O cliente escolhe. A agenda atualiza.", body: "Apresente serviços, preços e horários disponíveis em uma página que pode ser compartilhada por link." },
  { icon: UsersRound, eyebrow: "Equipe", title: "Cada pessoa vê sua rotina com clareza.", body: "Organize a agenda por profissional e gerencie os acessos da equipe de acordo com as funções do painel." },
  { icon: UserRound, eyebrow: "Clientes", title: "O histórico acompanha cada atendimento.", body: "Consulte cadastros e atendimentos anteriores para manter as informações da operação reunidas." },
  { icon: BellRing, eyebrow: "Relacionamento", title: "Mensagens no momento certo.", body: "Configure lembretes e ações de retorno pelo WhatsApp, conforme a integração, as configurações e os limites do plano." },
];

export function LandingExperience() {
  return (
    <>
      <section id="recursos" className="landing-section relative overflow-hidden bg-white py-16 sm:py-24 lg:py-28" aria-labelledby="overview-title">
        <div className="mx-auto grid max-w-[1240px] items-center gap-8 px-4 sm:px-8 lg:grid-cols-[1.12fr_.88fr] lg:gap-16 lg:px-10">
          <Image
            src="/images/folhaagenda-dashboard-visao-geral.png"
            alt="Dashboard FolhaAgenda com indicadores de agendamentos, serviços, valores e comissões"
            width={1536}
            height={1024}
            sizes="(max-width: 1023px) 92vw, 56vw"
            className="h-auto w-full"
          />
          <div className="max-w-[500px] lg:justify-self-end">
            <h2 id="overview-title" className="landing-heading">Acompanhe sua operação em um só painel.</h2>
            <p className="landing-lead mt-4">Na Visão geral, consulte os agendamentos do período, os serviços mais procurados e os resultados da equipe. Os indicadores acompanham os filtros selecionados.</p>
            <ul className="mt-7 space-y-3.5">
              {["Agendamentos confirmados e concluídos por período", "Serviços mais procurados e atendimentos por serviço", "Valores concluídos e estimativa de comissões por profissional"].map((item) => <li key={item} className="flex items-start gap-2.5 text-sm font-semibold leading-6 text-ink"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink"><Check className="h-3 w-3" /></span>{item}</li>)}
            </ul>
            <Link href="/cadastro" className="landing-text-link mt-7">Criar minha agenda <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </div>
      </section>

      <section className="bg-[#FBFDFC] py-16 sm:py-20 lg:py-24" aria-labelledby="routine-title">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-8 lg:px-10">
          <div className="grid gap-5 md:grid-cols-[.78fr_1.22fr] md:items-end md:gap-10">
            <div><h2 id="routine-title" className="landing-heading">Do primeiro horário ao próximo retorno.</h2></div>
            <p className="landing-lead max-w-2xl md:pb-1">A agenda é o ponto de partida. A equipe, os clientes e as conversas ficam organizados junto com ela.</p>
          </div>

          <div className="mt-9 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {featureItems.map(({ icon: Icon, eyebrow, title, body }, index) => <article key={eyebrow} className="landing-feature-card">
              <div className="flex items-center justify-between gap-3"><span className={`landing-feature-icon ${index === 1 ? "landing-feature-icon-solid" : ""}`}><Icon className="h-5 w-5" aria-hidden="true" /></span><span className="text-[10px] font-bold uppercase tracking-[.12em] text-muted">0{index + 1}</span></div>
              <p className="mt-5 text-xs font-extrabold uppercase tracking-[.14em] text-brand-ink">{eyebrow}</p>
              <h3 className="mt-2 text-lg font-bold leading-snug tracking-[-.04em] text-ink">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted">{body}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="equipe" className="landing-section relative isolate overflow-hidden bg-brand-dark py-16 text-white sm:py-24 lg:py-28" aria-labelledby="team-title">
        <div aria-hidden="true" className="absolute -right-32 top-[-12rem] -z-10 h-[34rem] w-[34rem] rounded-full border border-white/[0.08]" />
        <div aria-hidden="true" className="absolute -right-20 top-[-9rem] -z-10 h-[28rem] w-[28rem] rounded-full border border-white/[0.08]" />
        <div className="mx-auto grid max-w-[1240px] items-center gap-9 px-4 sm:px-8 lg:grid-cols-[1fr_1fr] lg:gap-16 lg:px-10">
          <div className="max-w-[520px]">
            <h2 id="team-title" className="landing-heading landing-heading-light">Cada horário no lugar certo. Cada pessoa por dentro.</h2>
            <p className="mt-4 max-w-[48ch] text-sm leading-7 text-white/70 sm:text-base sm:leading-8">Organize disponibilidades por profissional e acompanhe os compromissos da operação em uma visão central.</p>
            <Link href="/funcionalidades#funcionalidades" className="landing-text-link landing-text-link-light mt-7">Ver recursos de gestão <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <Image
            src="/images/folhaagenda-dashboard-hero.png"
            alt="Painel FolhaAgenda aberto em um computador, com agenda semanal e horários organizados por profissional"
            width={1536}
            height={1024}
            sizes="(max-width: 1023px) 92vw, 48vw"
            className="h-auto w-full"
          />
        </div>
      </section>

      <section id="automacoes" className="landing-section overflow-hidden bg-white py-16 sm:py-24 lg:py-28" aria-labelledby="messages-title">
        <div className="mx-auto grid max-w-[1240px] items-center gap-10 px-4 sm:px-8 lg:grid-cols-[.9fr_1.1fr] lg:gap-16 lg:px-10">
          <div className="order-2 min-w-0 lg:order-1">
            <Image
              src="/images/folhaagenda-whatsapp-lembretes.png"
              alt="Conversa pelo WhatsApp com confirmação do agendamento e lembrete para o dia seguinte, com opções de resposta"
              width={1145}
              height={1374}
              sizes="(max-width: 1023px) 82vw, 38vw"
              className="mx-auto h-auto w-full max-w-[480px]"
            />
          </div>
          <div className="order-1 max-w-[540px] lg:order-2">
            <h2 id="messages-title" className="landing-heading">Lembretes que ajudam cada cliente a lembrar do horário.</h2>
            <p className="landing-lead mt-4">O FolhaAgenda envia a confirmação e os lembretes com os detalhes do atendimento. Pelo WhatsApp, o cliente pode confirmar, solicitar reagendamento ou cancelar.</p>
            <div className="mt-6 grid gap-3 min-[520px]:grid-cols-2">
              {[{ icon: BellRing, title: "Avisos programados", text: "Configure quando os lembretes são enviados antes do atendimento." }, { icon: Repeat2, title: "Respostas pelo WhatsApp", text: "O cliente pode confirmar, pedir para reagendar ou cancelar." }].map(({ icon: Icon, title, text }) => <div key={title} className="flex gap-3 rounded-2xl border border-line p-3.5"><span className="landing-feature-icon h-9 w-9 shrink-0"><Icon className="h-4 w-4" /></span><span><span className="block text-sm font-extrabold text-ink">{title}</span><span className="mt-1 block text-xs leading-5 text-muted">{text}</span></span></div>)}
            </div>
            <p className="mt-4 text-xs leading-5 text-muted">Os envios dependem da integração do WhatsApp, das configurações do estabelecimento e da cota de mensagens do plano.</p>
          </div>
        </div>
      </section>

      <section id="clubes" className="landing-section overflow-hidden bg-brand-soft py-16 sm:py-24 lg:py-28" aria-labelledby="clubs-title">
        <div className="mx-auto grid max-w-[1240px] items-center gap-9 px-4 sm:px-8 lg:grid-cols-[1fr_.9fr] lg:gap-16 lg:px-10">
          <div className="max-w-[560px]">
            <h2 id="clubs-title" className="landing-heading">Planos de assinatura também cabem na sua rotina.</h2>
            <p className="landing-lead mt-4">Crie clubes, organize benefícios e acompanhe assinantes e créditos no fluxo de atendimento.</p>
            <ul className="mt-6 space-y-3">
              {["Configure os benefícios de cada plano", "Consulte assinaturas e créditos", "Acompanhe a utilização no painel"].map((item) => <li key={item} className="flex items-start gap-2.5 text-sm font-semibold leading-6 text-ink"><span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-brand-ink"><Check className="h-3 w-3" /></span>{item}</li>)}
            </ul>
            <Link href="/clubes-para-negocios" className="landing-text-link mt-7">Conhecer clubes de assinatura <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="relative mx-auto w-full max-w-[520px]">
            <div aria-hidden="true" className="absolute inset-5 rounded-[3rem] bg-white/80 blur-3xl" />
            <div className="relative rotate-[1.5deg] rounded-[1.75rem] border border-white bg-white p-4 shadow-[0_35px_85px_-50px_rgba(8,127,102,.42)] sm:rounded-[2rem] sm:p-6">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-4"><div><p className="text-[10px] font-extrabold uppercase tracking-[.12em] text-brand-ink">Área de assinaturas</p><p className="mt-1 text-sm font-bold text-ink">Clube de benefícios</p></div><span className="grid h-10 w-10 place-items-center rounded-2xl bg-brand-soft text-brand-ink"><Repeat2 className="h-5 w-5" /></span></div>
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3">
                {[{ icon: Repeat2, title: "Planos", text: "Benefícios organizados" }, { icon: UserRound, title: "Assinantes", text: "Cadastro e situação" }, { icon: CreditCardIcon, title: "Créditos", text: "Consulta no painel" }, { icon: Check, title: "Utilização", text: "Acompanhamento" }].map(({ icon: Icon, title, text }) => <div key={title} className="min-w-0 rounded-2xl bg-brand-soft/60 p-3 sm:p-4"><Icon className="h-4 w-4 text-brand-ink" aria-hidden="true" /><p className="mt-3 truncate text-xs font-extrabold text-ink">{title}</p><p className="mt-1 text-xs leading-4 text-muted">{text}</p></div>)}
              </div>
              <p className="mt-4 rounded-xl border border-brand/15 bg-white px-3 py-2.5 text-xs leading-5 text-muted">A cobrança online depende da configuração disponível no painel e dos limites do plano.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function CreditCardIcon({ className }: { className?: string }) {
  return <svg aria-hidden="true" className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h2" /></svg>;
}
