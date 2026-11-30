import {
  CalendarClock,
  CheckCircle2,
  MessageSquareText,
  ShieldCheck,
  Smartphone,
  UsersRound,
} from "lucide-react";

const features = [
  {
    icon: CalendarClock,
    title: "Abra horários para agendamento",
    description: "Defina a disponibilidade por profissional para o cliente consultar e escolher um horário livre.",
  },
  {
    icon: UsersRound,
    title: "Continue o relacionamento",
    description: "Consulte contatos, histórico e observações para dar contexto ao próximo atendimento e organizar o retorno.",
  },
  {
    icon: MessageSquareText,
    title: "Mantenha o cliente informado",
    description: "Configure confirmações, lembretes e mensagens de retorno pelo WhatsApp, conforme o plano e a cota contratados.",
  },
  {
    icon: Smartphone,
    title: "Um link para apresentar seus serviços",
    description: "Compartilhe a página pelo WhatsApp, Instagram ou outro canal. O cliente consulta sua oferta e confirma um horário disponível pelo navegador.",
  },
  {
    icon: ShieldCheck,
    title: "Organize a equipe e a operação",
    description: "Acompanhe horários por profissional e gerencie os acessos da equipe conforme as funções disponíveis no painel.",
  },
  {
    icon: CheckCircle2,
    title: "Clubes de assinatura",
    description: "Crie clubes e acompanhe assinantes, créditos e utilização dos benefícios em todos os planos, respeitando o limite de cada plano.",
  },
] as const;

export function FeatureGrid() {
  return (
    <section id="funcionalidades" className="scroll-mt-28 bg-[#E8F8F3] py-10 sm:py-14">
      <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
        <div className="max-w-3xl">
          <h2 className="text-3xl font-extrabold tracking-[-0.05em] text-ink sm:text-5xl">
            Dê ao cliente um caminho direto para agendar. Tenha a rotina do negócio no mesmo painel.
          </h2>

          <p className="mt-4 text-base text-muted sm:text-lg">
            Para profissionais e equipes de beleza, bem-estar e outros serviços com hora marcada. Compartilhe o link para o cliente agendar; organize horários e acompanhe o relacionamento com seus clientes.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => {
            const Icon = feature.icon;
            return (
              <article
                key={feature.title}
                className="group relative rounded-[2rem] border border-black/[0.06] bg-white p-7 shadow-[0_15px_45px_-35px_rgba(15,23,42,.18)] transition-all duration-300 hover:border-brand/30 hover:shadow-[0_25px_60px_-25px_rgba(13,184,141,.25)]"
              >
                <div>
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink transition-all duration-300 group-hover:bg-brand group-hover:text-white group-hover:scale-110">
                    <Icon className="h-5 w-5" />
                  </span>
                </div>

                <h3 className="mt-6 text-xl font-extrabold text-ink tracking-tight">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{feature.description}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
