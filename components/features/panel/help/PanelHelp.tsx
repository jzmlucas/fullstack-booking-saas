"use client";

import { usePanelPath } from "@/lib/panel-client";
import { ArrowUpRight, BookOpen, CircleHelp, Mail, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type Topic = { id: string; title: string; summary: string; path: string; steps: string[]; note?: string };
type Group = { id: string; title: string; intro: string; topics: Topic[] };

const groups: Group[] = [
  {
    id: "primeiros-passos", title: "Comece pelo básico", intro: "Estas tarefas deixam seu estabelecimento pronto para receber agendamentos.", topics: [
      { id: "visao-geral", title: "Entender os números do negócio", summary: "Veja atendimentos, clientes e resultados em um só lugar.", path: "/painel/metricas", steps: ["Abra Visão geral para acompanhar o período mostrado na tela.", "Compare os atendimentos de assinantes do clube com os de clientes sem assinatura.", "Use os dados para decidir quais horários, serviços e planos merecem atenção."] },
      { id: "agenda", title: "Organizar a agenda", summary: "Acompanhe e gerencie os horários de atendimento.", path: "/painel/agenda", steps: ["Escolha o estabelecimento no topo do painel, se você administra mais de um.", "Abra Agenda e selecione o dia para conferir os horários.", "Confira o serviço, o profissional e a situação de cada agendamento antes de fazer mudanças."] },
      { id: "servicos", title: "Cadastrar serviços", summary: "Os serviços devem existir antes de incluí-los em um clube.", path: "/painel/servicos", steps: ["Abra Serviços e cadastre nome, duração e preço de cada atendimento.", "Revise se o serviço aparece corretamente na página de agendamento.", "Depois, use o serviço ao definir os benefícios de um clube."] },
      { id: "profissionais", title: "Organizar a equipe", summary: "Defina quem atende e os horários disponíveis.", path: "/painel/profissionais", steps: ["Abra Profissionais e cadastre as pessoas da equipe.", "Associe os serviços que cada profissional realiza.", "Revise horários e disponibilidade antes de divulgar a agenda."] },
      { id: "clientes", title: "Encontrar clientes", summary: "Consulte o cadastro antes de fazer uma contratação assistida.", path: "/painel/clientes", steps: ["Abra Clientes e use a busca por nome ou contato.", "Confira os dados do cliente antes de alterar um cadastro.", "Para uma assinatura feita no balcão, selecione o cliente existente na contratação assistida."] },
    ],
  },
  {
    id: "clubes", title: "Clubes de assinatura", intro: "Siga a ordem abaixo para criar, publicar e acompanhar seu clube. As tarefas avançadas ficam dentro de “Mais opções” na área de clubes.", topics: [
      { id: "criar-clube", title: "1. Criar um clube", summary: "Comece com nome, valor e frequência da cobrança.", path: "/painel/clubes", steps: ["Abra Clubes e escolha um nome que o cliente reconheça facilmente.", "Informe o valor em reais e se a cobrança será mensal, trimestral, semestral ou anual.", "Se o plano incluir mais pessoas, abra Mais opções e informe quantas.", "Clique em Criar rascunho. O clube ainda não ficará visível ao cliente."], note: "Todos os planos permitem clubes. O Essencial permite criar até 1; os limites dos demais planos aparecem na página de planos." },
      { id: "beneficios-clube", title: "2. Definir os benefícios", summary: "Diga o que o assinante pode usar em cada período.", path: "/painel/clubes", steps: ["No clube em rascunho, clique em Definir benefícios.", "Escolha um serviço cadastrado ou a opção Todos os serviços.", "Informe quantos créditos o assinante recebe e clique em Adicionar benefício.", "Revise a lista antes de publicar. Depois da publicação, os benefícios do plano não podem ser editados por esta tela."], note: "Cada crédito representa uma utilização conforme as regras do serviço e do clube." },
      { id: "pagamentos-clube", title: "3. Preparar os pagamentos", summary: "A cobrança do clube usa uma conta Asaas do estabelecimento.", path: "/painel/clubes/integracoes", steps: ["Abra Configuração de pagamentos em Mais opções da área de clubes.", "Escolha se quer apenas testar ou receber pagamentos reais e informe os dados de acesso da sua conta Asaas.", "Valide a conexão antes de divulgar um plano pago.", "Se não souber onde encontrar a chave de acesso ou o código de segurança, peça ajuda ao suporte."], note: "Nunca envie chaves ou códigos de segurança por e-mail ou mensagem de suporte. Cadastre-os apenas no campo protegido do painel." },
      { id: "publicar-clube", title: "4. Publicar o clube", summary: "Revise o plano antes de colocá-lo no ar.", path: "/painel/clubes", steps: ["Confira nome, preço, frequência, pessoas incluídas e benefícios.", "Se quiser ajustar regras de cancelamento e faltas, faça isso enquanto o clube ainda está em rascunho.", "Clique em Publicar clube. A página pública passa a exibir o plano.", "Para mudar condições de um plano já publicado, crie outro plano e oriente os clientes sobre a mudança."], note: "Não publique antes de conferir tudo: algumas regras só podem ser alteradas no rascunho." },
      { id: "divulgar-clube", title: "5. Divulgar por link, QR Code ou NFC", summary: "Leve o cliente direto à página do clube.", path: "/painel/clubes/divulgar", steps: ["Abra Divulgar clube e confira o endereço que o cliente conseguirá abrir.", "Copie o link para enviar pelo WhatsApp ou pelas redes sociais.", "Baixe o QR Code para imprimir no balcão. Você também pode divulgar um plano específico.", "Para uma etiqueta NFC, use um celular compatível ou copie o link para um aplicativo de gravação."], note: "Antes de divulgar, abra o link no celular e confirme que a página funciona." },
      { id: "portal-cliente", title: "O que o cliente faz", summary: "Cadastro, escolha do plano e acompanhamento pelo celular.", path: "/painel/clubes/divulgar", steps: ["O cliente abre o link ou lê o QR Code do estabelecimento.", "Ele cria uma conta com nome, CPF, WhatsApp e senha, ou entra na conta que já possui.", "Na página do clube, escolhe o plano e conclui a solicitação de pagamento.", "Depois, acompanha assinatura, datas, valor, créditos e benefícios no portal do cliente.", "Com o pagamento confirmado, pode tocar em Agendar usando meus créditos, escolher um serviço coberto e confirmar o horário com o mesmo WhatsApp da assinatura."], note: "O QR Code de divulgação é público. O QR Code da carteirinha é pessoal e temporário para conferência presencial; nenhum deles é obrigatório para agendar usando créditos." },
      { id: "assinantes", title: "Acompanhar assinantes", summary: "Pesquise por cliente, clube ou situação da assinatura.", path: "/painel/clubes/assinantes", steps: ["Abra Assinantes e digite o nome do cliente ou do clube na busca.", "Use o filtro Situação para encontrar assinaturas ativas, aguardando pagamento ou encerradas.", "Confira valor, fim do período e pessoas incluídas antes de orientar o cliente.", "Se um cadastro antigo precisa aparecer no perfil do cliente, confirme a identidade e o WhatsApp antes de vincular o perfil."], note: "A assinatura só libera benefícios após a confirmação financeira." },
      { id: "carteirinha", title: "Conferir a carteirinha no atendimento", summary: "Valide o código apresentado pelo assinante.", path: "/painel/clubes/leitor", steps: ["Peça ao cliente para abrir a carteirinha no próprio celular.", "Abra Conferir carteirinha e informe ou leia o código apresentado.", "Escolha o tipo de leitura e clique em Validar acesso.", "Confira a resposta na tela antes de conceder o benefício."], note: "O QR pessoal expira e só pode ser usado uma vez. Não use o QR público de divulgação para validar atendimento." },
      { id: "relatorios-clube", title: "Ver resultados do clube", summary: "Acompanhe assinaturas, pagamentos e entradas.", path: "/painel/clubes/relatorios", steps: ["Abra Resultados do clube.", "Selecione a data inicial e final e clique em Gerar relatório.", "Confira assinaturas ativas, pagamentos confirmados, valor registrado e entradas aceitas.", "Se precisar trabalhar os números fora do painel, use Baixar planilha."], note: "A Visão geral do painel também mostra a participação de assinantes nos atendimentos." },
      { id: "contratacao-assistida", title: "Fazer uma contratação no balcão", summary: "Ajude um cliente a solicitar o clube presencialmente.", path: "/painel/clubes/contratar", steps: ["Confirme a autorização do cliente para fazer a solicitação.", "Selecione o clube e procure o cadastro do cliente pelo nome ou contato.", "Informe CPF ou CNPJ para cobrança e escolha Pix ou boleto.", "Envie a solicitação e aguarde a confirmação do pagamento."], note: "Quando possível, prefira que o próprio cliente se cadastre pelo link ou QR Code do clube." },
      { id: "dependentes", title: "Adicionar pessoas ao plano", summary: "Use quando o clube permite mais de uma pessoa.", path: "/painel/clubes/dependentes", steps: ["Busque a assinatura pelo nome do titular ou do clube.", "Carregue as pessoas incluídas e selecione o cliente que será dependente.", "Marque se essa pessoa pode usar os benefícios e clique em Adicionar dependente.", "Revise a lista e altere a permissão ou remova alguém quando necessário."], note: "A quantidade permitida depende das regras definidas no clube." },
      { id: "creditos", title: "Ajustar créditos manualmente", summary: "Uma operação excepcional para casos de atendimento ou correção.", path: "/painel/clubes/creditos", steps: ["Busque e selecione a assinatura correta.", "Escolha o benefício e o agendamento relacionado.", "Selecione Reservar, Consumir ou Liberar reserva de acordo com o que aconteceu.", "Confira os dados antes de registrar. Se tiver dúvida, fale com o suporte."], note: "Não ajuste créditos manualmente para simular um pagamento ainda não confirmado." },
      { id: "politicas", title: "Definir cancelamentos e faltas", summary: "Regras do clube que devem ser combinadas antes da publicação.", path: "/painel/clubes/politicas", steps: ["Na área de Clubes, abra Mais opções e escolha Regras do clube.", "Selecione um clube que ainda esteja em rascunho e carregue as regras.", "Escolha o que acontece com créditos em cancelamentos e faltas.", "Salve e confira o texto com sua equipe antes de publicar."], note: "As regras só podem ser alteradas enquanto o clube está em rascunho." },
      { id: "reconciliacao", title: "Conferir diferenças em pagamentos", summary: "Uma análise avançada para quando algum valor parece errado.", path: "/painel/clubes/reconciliacao", steps: ["Abra Conferir pagamentos em Mais opções.", "Atualize a conferência e observe se existem diferenças entre pagamentos e assinaturas.", "Anote o cliente e a cobrança afetada e procure o suporte antes de fazer ajustes manuais."], note: "Esta tela não confirma pagamentos por conta própria; ela mostra ocorrências para análise." },
      { id: "auditoria", title: "Consultar o histórico de ações", summary: "Veja alterações importantes feitas no clube.", path: "/painel/clubes/auditoria", steps: ["Abra Histórico de ações em Mais opções.", "Confira o tipo de ação e a data em cada registro.", "Use Baixar histórico se precisar compartilhar o histórico com a equipe de suporte."], note: "Não inclua informações pessoais do cliente em mensagens abertas; use apenas os dados necessários para explicar o caso." },
    ],
  },
  {
    id: "outras-areas", title: "Outras áreas do painel", intro: "Guias rápidos para as funções que você usa fora da área de clubes.", topics: [
      { id: "divulgacao", title: "Divulgar a página de agendamento", summary: "Compartilhe o endereço público do estabelecimento.", path: "/painel/divulgacao", steps: ["Abra Divulgar minha página e confira o endereço público.", "Copie o link ou baixe o QR Code para suas redes sociais e balcão.", "Faça uma leitura no celular para confirmar que a página abre corretamente."] },
      { id: "whatsapp", title: "Preparar mensagens de WhatsApp", summary: "Revise o que o cliente recebe antes do atendimento.", path: "/painel/whatsapp", steps: ["Abra WhatsApp e confira a conexão disponível para o estabelecimento.", "Revise os textos de confirmação e lembrete com uma linguagem clara.", "Salve as alterações e acompanhe se as mensagens estão sendo enviadas."], note: "Se a conexão exigir chaves ou credenciais que você não conhece, peça ajuda ao suporte." },
      { id: "plano", title: "Entender o plano FolhaAgenda", summary: "Veja assinatura do sistema e dados de cobrança do estabelecimento.", path: "/painel/plano", steps: ["Abra Plano e cobrança para consultar seu plano FolhaAgenda.", "Confira limites, valor e próxima cobrança do sistema.", "Use esta área para atualizar os dados de cobrança quando necessário."], note: "A cobrança do FolhaAgenda e a cobrança dos assinantes do seu clube são assuntos diferentes." },
      { id: "configuracoes", title: "Ajustar informações do estabelecimento", summary: "Mantenha dados públicos e horários atualizados.", path: "/painel/configuracoes", steps: ["Abra Configurações e revise nome, contato, endereço e horários.", "Confira como essas informações aparecem na página pública.", "Salve e atualize a página para confirmar que os dados foram mantidos."] },
    ],
  },
];

export default function PanelHelp() {
  const panelPath = usePanelPath();
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase("pt-BR");
  const visibleGroups = groups.map((group) => ({
    ...group,
    topics: group.topics.filter((topic) => !search || [topic.title, topic.summary, ...topic.steps].join(" ").toLocaleLowerCase("pt-BR").includes(search)),
  })).filter((group) => group.topics.length);

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-2 sm:p-4">
      <header className="rounded-3xl bg-gradient-to-br from-brand-soft via-white to-white p-6 sm:p-9">
        <h1 className="text-3xl font-extrabold text-ink sm:text-4xl">Como usar o seu painel</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-muted sm:text-base">Tutoriais para configurar seu estabelecimento, criar clubes de assinatura e acompanhar os clientes. Escolha um assunto ou pesquise o que precisa fazer.</p>
        <label className="relative mt-6 block max-w-xl"><span className="sr-only">Buscar assunto na ajuda</span><Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-ink" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Ex.: criar clube, QR Code, pagamento" className="min-h-12 w-full rounded-xl border border-line bg-white pl-12 pr-4 text-base outline-none focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>
      </header>

      {!search && <nav aria-label="Assuntos da ajuda" className="flex flex-wrap gap-x-6 gap-y-2 border-b border-line pb-4 text-sm font-semibold text-ink">{groups.map((group) => <a key={group.id} href={`#${group.id}`} className="underline decoration-brand/30 underline-offset-4 transition hover:text-brand-ink hover:decoration-brand">{group.title}</a>)}</nav>}
      {visibleGroups.length ? visibleGroups.map((group) => (
        <section key={group.id} id={group.id} className="scroll-mt-24 space-y-5">
          <div><h2 className="text-2xl font-extrabold text-ink">{group.title}</h2><p className="mt-1 text-sm text-muted">{group.intro}</p></div>
          <div className="grid gap-4 md:grid-cols-2">
            {group.topics.map((topic) => <article key={topic.id} id={topic.id} className="scroll-mt-24 rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand-ink"><CircleHelp className="h-5 w-5" /></span><div><h3 className="text-lg font-extrabold text-ink">{topic.title}</h3><p className="mt-1 text-sm leading-6 text-muted">{topic.summary}</p></div></div>
              <ol className="mt-5 space-y-3 border-t border-line pt-5">{topic.steps.map((step, index) => <li key={step} className="flex gap-3 text-sm leading-6 text-ink"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-extrabold text-brand-ink">{index + 1}</span><span>{step}</span></li>)}</ol>
              {topic.note && <p className="mt-5 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">{topic.note}</p>}
              <Link href={panelPath(topic.path)} className="mt-5 inline-flex items-center gap-1.5 text-sm font-extrabold text-brand-ink hover:underline">Abrir esta área <ArrowUpRight className="h-4 w-4" /></Link>
            </article>)}
          </div>
        </section>
      )) : <p role="status" className="rounded-2xl border border-line bg-white p-6 text-sm text-muted">Não encontramos esse assunto. Tente outra palavra ou fale com o suporte.</p>}

      <aside className="rounded-2xl border border-brand/20 bg-brand-soft/50 p-6 sm:p-8">
        <h2 className="text-xl font-extrabold text-ink">Precisa de ajuda de uma pessoa?</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">Conte qual tela você está usando e o que tentou fazer. A equipe pode ajudar com pagamentos, integrações e casos que não estejam explicados aqui. Não envie senhas, chaves de acesso nem dados completos de documentos.</p>
        <a href="mailto:contato@folhaagenda.com.br?subject=Ajuda%20com%20o%20painel%20FolhaAgenda" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 py-2 text-sm font-extrabold text-white hover:bg-brand-dark"><Mail className="h-4 w-4" /> Falar com o suporte</a>
      </aside>
    </div>
  );
}
