import type { Metadata } from "next";
import Link from "next/link";
import { CookiePreferencesButton } from "@/components/features/consent/cookie-preferences-button";

export const metadata: Metadata = {
  title: "Termos, Privacidade e LGPD",
  description: "Termos de Uso, Política de Privacidade, LGPD, cookies e regras de comunicação do FolhaAgenda.",
  alternates: { canonical: "/legal" },
};

const lastUpdated = "20 de outubro de 2026";
const termsVersion = "2026.10.1";
const privacyVersion = "2026.10.1";

export default async function LegalPage({ searchParams }: { searchParams: Promise<{ origem?: string }> }) {
  const { origem } = await searchParams;
  const customerJourney = origem !== "negocios";
  const returnHref = customerJourney ? "/clubes/portal" : "/";
  const returnLabel = customerJourney ? "← Voltar ao portal de clubes" : "← Voltar ao FolhaAgenda";
  const cookiesHref = `/cookies?origem=${customerJourney ? "clubes" : "negocios"}`;
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-ink sm:px-6 sm:py-16">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link href={returnHref} className="text-sm font-bold text-brand-ink hover:underline">{returnLabel}</Link>
            <h1 className="mt-7 text-3xl font-extrabold tracking-tight sm:text-5xl">Termos, Privacidade e LGPD</h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-600">Reunimos nesta página as regras de uso do FolhaAgenda, o tratamento de dados pessoais, cookies, comunicações pelo WhatsApp e informações sobre assinaturas.</p>
            <p className="mt-3 text-xs font-semibold text-slate-500">Última atualização: {lastUpdated} · Termos {termsVersion} · Privacidade {privacyVersion}</p>
          </div>
        </header>

        <nav aria-label="Documentos legais" className="mb-8 grid gap-2 sm:grid-cols-4">
          {[["#termos","Termos de Uso"],["#privacidade","Privacidade e LGPD"],["#cookies","Cookies"],["#comunicacoes","WhatsApp e comunicações"]].map(([href,label]) => <a key={href} href={href} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm hover:border-brand/40 hover:text-brand-ink">{label}</a>)}
        </nav>

        <article className="space-y-6">
          <section id="termos" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">1. Termos de Uso</h2>
            <div className="mt-6 space-y-5 text-sm leading-7 text-slate-600">
              <div><h3 className="font-extrabold text-ink">1.1. O serviço</h3><p>O FolhaAgenda oferece ferramentas para gestão de agenda, clientes, profissionais, serviços, página pública de agendamento e automações de comunicação. O estabelecimento é responsável pelas informações que cadastra e pelas decisões tomadas a partir delas.</p></div>
              <div><h3 className="font-extrabold text-ink">1.2. Conta e segurança</h3><p>O responsável pela conta deve fornecer informações verdadeiras, manter suas credenciais em segurança e comunicar uso indevido da conta. O acesso pode ser limitado quando houver risco de segurança, inadimplência ou violação destes termos.</p></div>
              <div><h3 className="font-extrabold text-ink">1.3. Período de teste</h3><p>Novos estabelecimentos podem utilizar o período de teste informado na página de cadastro. Ao final do teste, é necessária uma assinatura válida para continuar utilizando os recursos pagos. Não há cobrança durante o teste quando a oferta informar que não é necessário cartão.</p></div>
              <div><h3 className="font-extrabold text-ink">1.4. Assinaturas, upgrades e downgrades</h3><p>Os preços e limites são apresentados no momento da contratação. Upgrades podem produzir cobrança proporcional conforme as regras exibidas no painel. Downgrades podem ser aplicados no próximo ciclo para preservar o período já pago. O cancelamento interrompe cobranças futuras, sem retirar automaticamente o acesso ao período já pago.</p></div>
              <div><h3 className="font-extrabold text-ink">1.5. Limites de uso</h3><p>Os limites comerciais fazem parte do plano exibido na contratação e no painel e podem abranger recursos, usuários, estabelecimentos e volume de mensagens. Na configuração atualmente prevista para mensagens automáticas de WhatsApp, a franquia mensal é de 300 mensagens no Essencial, 1.250 no Profissional e 3.750 no Equipe; durante o período de teste, o teto é de 100 mensagens no ciclo. O ciclo, o consumo e eventuais reservas de envio são apresentados no painel. Mensagens não utilizadas não se acumulam para ciclos seguintes, salvo indicação expressa em contrário no painel.</p><p className="mt-2">Cada conta pode manter até 3 estabelecimentos incluídos; vagas adicionais dependem de contratação e disponibilidade mostradas na conta. O teste é concedido conforme a elegibilidade registrada para a conta e não se renova pela criação de outro estabelecimento. Para proteger a estabilidade e prevenir abuso, requisições técnicas também estão sujeitas a limites por tipo de operação e janela de tempo, que podem variar conforme risco e configuração e não constituem franquia comercial. Ao atingir uma franquia, a função correspondente pode ser pausada ou recusada até a renovação do ciclo, upgrade ou ajuste indicado no painel. Esses limites não autorizam o envio de mensagens sem base legal ou fora das regras da plataforma.</p></div>
              <div><h3 className="font-extrabold text-ink">1.6. Inadimplência</h3><p>Em caso de pagamento vencido, o FolhaAgenda poderá conceder o período de tolerância informado no painel e, posteriormente, suspender recursos e cancelar a assinatura conforme as regras de cobrança. A reativação depende da regularização e das condições disponíveis no momento.</p></div>
              <div><h3 className="font-extrabold text-ink">1.7. Uso aceitável</h3><p>Não é permitido utilizar o serviço para fraude, spam, mensagens não autorizadas, conteúdo ilícito, tentativa de invasão, exploração de vulnerabilidades ou qualquer atividade que prejudique outros usuários, clientes ou a infraestrutura.</p></div>
              <div><h3 className="font-extrabold text-ink">1.8. Disponibilidade</h3><p>Buscamos manter o serviço disponível e seguro, mas manutenções, falhas de terceiros, internet, serviços de pagamento e provedores de mensagens podem causar indisponibilidades. O FolhaAgenda não garante disponibilidade ininterrupta.</p></div>
              <div><h3 className="font-extrabold text-ink">1.9. Encerramento</h3><p>O estabelecimento pode cancelar sua assinatura pelo painel. O FolhaAgenda pode restringir ou encerrar contas que violem estes termos, a legislação aplicável ou representem risco relevante de segurança.</p></div>
            </div>
          </section>

          <section id="privacidade" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">2. Política de Privacidade e LGPD</h2>
            <div className="mt-6 space-y-5 text-sm leading-7 text-slate-600">
              <div><h3 className="font-extrabold text-ink">2.1. Quem trata os dados</h3><p>Na relação com o estabelecimento, o FolhaAgenda atua como provedor da plataforma e trata dados necessários para prestar o serviço. O estabelecimento também é responsável pelas informações de seus próprios clientes e deve definir suas práticas de tratamento de acordo com a legislação aplicável. Dependendo da operação, o estabelecimento pode atuar como controlador e o FolhaAgenda como operador.</p></div>
              <div><h3 className="font-extrabold text-ink">2.2. Dados pessoais tratados</h3><p>Os dados dependem dos recursos utilizados e do que o estabelecimento ou o titular informa. Para transparência, as categorias observadas na plataforma são:</p><ul className="mt-2 list-disc space-y-1 pl-5"><li><strong>Conta e acesso do negócio:</strong> nome, e-mail, telefone quando fornecido, senha armazenada em formato de hash, estado de verificação do e-mail, sessões e registros de acesso; identificador da conta e dos estabelecimentos associados.</li><li><strong>Cadastro empresarial e cobrança SaaS:</strong> nome e dados do estabelecimento, CPF ou CNPJ do responsável pagador, endereço e dados de cobrança quando solicitados pelo provedor, identificadores de cliente/assinatura/fatura, plano, situação e eventos de pagamento. Dados completos de cartão são tratados pelo provedor de pagamento quando aplicável, não devendo ser inseridos em campos livres do FolhaAgenda.</li><li><strong>Equipe e operação do estabelecimento:</strong> nome, e-mail, telefone, função/perfil de acesso e vínculo com conta/estabelecimento; dados profissionais, serviços, horários e disponibilidade definidos pelo negócio.</li><li><strong>Clientes, agendamentos e clubes:</strong> nome, telefone/WhatsApp, e-mail quando solicitado ou configurado, serviço, profissional, data e horário, status, observações fornecidas, preferência de comunicação; em clubes, dados de conta e autenticação, CPF protegido para identificação, assinatura, benefícios, créditos, check-ins e histórico financeiro relacionado. O estabelecimento deve evitar inserir dados sensíveis em observações sem necessidade e base legal apropriada.</li><li><strong>Comunicações:</strong> número/endereço de destino, canal, modelo e variáveis da mensagem (que podem incluir nome, serviço e horário), estado de envio/entrega e preferência aplicável. Mensagens recebidas pelo WhatsApp podem ser processadas quando a integração e os recursos correspondentes estiverem ativados.</li><li><strong>Segurança e funcionamento:</strong> endereço IP e informações técnicas derivadas da conexão, navegador/dispositivo quando disponíveis, identificadores de sessão e tokens armazenados de forma protegida, registros de autenticação, auditoria e alterações, tentativas e contagens de requisições, sinais de prevenção a abuso, erros operacionais e metadados técnicos. Tokens de links e autenticação são armazenados protegidos ou em forma de hash sempre que previsto no fluxo.</li><li><strong>Navegação e preferências:</strong> cookies estritamente necessários e, se escolhidas, preferências funcionais no armazenamento local do navegador; respostas técnicas do Cloudflare Turnstile quando habilitado. Consulte a seção de cookies para nomes e prazos definidos no código.</li></ul><p className="mt-2">Não buscamos coletar dados sensíveis ou de crianças para fins próprios. O estabelecimento pode inserir conteúdo em campos livres; cabe-lhe limitar esse conteúdo, informar os titulares e definir base legal e salvaguardas adequadas. A plataforma não usa, segundo a inspeção do código, ferramentas próprias de publicidade ou análise de audiência; configurações de produção e terceiros podem alterar esse cenário.</p></div>
              <div><h3 className="font-extrabold text-ink">2.3. Finalidades</h3><p>Os dados são utilizados para criar e manter contas, processar agendamentos, enviar comunicações solicitadas ou autorizadas, processar assinaturas, prevenir fraude, proteger a infraestrutura, prestar suporte, cumprir obrigações legais e melhorar a confiabilidade do serviço.</p></div>
              <div><h3 className="font-extrabold text-ink">2.4. Bases legais</h3><p>Conforme a finalidade e o contexto, o tratamento pode se apoiar em bases legais previstas na LGPD, como execução de contrato, cumprimento de obrigação legal ou regulatória, exercício regular de direitos, legítimo interesse e consentimento quando este for apropriado e necessário.</p></div>
              <div><h3 className="font-extrabold text-ink">2.5. WhatsApp e mensagens</h3><p>O estabelecimento deve utilizar os recursos de comunicação somente quando houver base legal e autorização adequada para o contato. O cliente pode receber lembretes de agendamento e mensagens de retorno quando a configuração e a autorização aplicáveis permitirem. O sistema registra a preferência de comunicação para ajudar a respeitar essa escolha.</p></div>
              <div><h3 className="font-extrabold text-ink">2.6. Compartilhamento e fornecedores</h3><p>Os dados estritamente necessários podem ser tratados por infraestrutura de hospedagem e banco de dados, processamento de filas, envio de e-mail (Resend), proteção contra abuso (Cloudflare Turnstile), envio/recebimento de WhatsApp (Evolution API, se configurada) e pagamentos (Asaas para assinatura do FolhaAgenda; Asaas ou Mercado Pago para clubes de estabelecimentos, conforme integração habilitada). Esses fornecedores podem receber identificadores, contatos, conteúdo de mensagens ou dados de cobrança necessários à operação correspondente. A disponibilidade de uma integração no código não significa que esteja ativa para toda conta. Fornecedores podem operar fora do Brasil ou utilizar subprocessadores; as informações de localização, transferência internacional e retenção devem ser confirmadas nos contratos e configurações vigentes. O estabelecimento também pode compartilhar dados com seus próprios prestadores.</p></div>
              <div><h3 className="font-extrabold text-ink">2.7. Segurança e retenção</h3><p>Adotamos medidas técnicas e organizacionais para reduzir riscos de acesso indevido, alteração, perda e divulgação. Mantemos dados enquanto necessários para prestar o serviço, cumprir obrigações legais/regulatórias, exercer direitos e proteger a plataforma. Prazos variam por categoria e fornecedor; dados de conta, agendamento, cobrança, auditoria e segurança podem seguir prazos legais, contratuais ou de prevenção a fraude. Encerrar uma conta não apaga automaticamente registros que devam ser preservados, cópias de segurança ainda não rotacionadas ou dados mantidos por fornecedores conforme suas políticas. A aplicação não publica uma tabela completa de prazos de retenção por categoria; essa informação precisa ser confirmada com a operação e os fornecedores.</p></div>
              <div><h3 className="font-extrabold text-ink">2.8. Direitos do titular e canal</h3><p>Nos limites da LGPD, o titular pode solicitar confirmação e acesso, correção, anonimização, bloqueio ou eliminação quando cabíveis, portabilidade nos termos da regulamentação, informação sobre compartilhamento, revisão de decisões automatizadas quando aplicável e revogação de consentimento. Para dados tratados pelo FolhaAgenda, escreva para <a className="font-bold text-brand-ink underline" href="mailto:contato@folhaagenda.com.br?subject=Privacidade%20e%20LGPD">contato@folhaagenda.com.br</a>, informando o pedido e dados suficientes para localizar a relação; poderemos confirmar identidade de modo proporcional. Para dados usados pelo estabelecimento em agendamentos ou clubes, o pedido também pode ser dirigido diretamente ao estabelecimento, que define finalidades e instruções dessas operações. Prazos e atendimento observarão a LGPD e a regulamentação aplicável.</p></div>
              <div><h3 className="font-extrabold text-ink">2.9. Dados de crianças e adolescentes</h3><p>O serviço não é destinado à coleta deliberada de dados de crianças. O estabelecimento deve avaliar a legitimidade e os cuidados necessários antes de inserir dados de clientes menores de idade.</p></div>
              <div><h3 className="font-extrabold text-ink">2.10. Atualizações</h3><p>Esta política pode ser atualizada para refletir mudanças no serviço, na legislação ou nas práticas de tratamento. Alterações relevantes serão comunicadas pelos canais disponíveis quando necessário.</p></div>
            </div>
          </section>

          <section id="cookies" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">3. Política de Cookies</h2>
            <div className="mt-6 space-y-4 text-sm leading-7 text-slate-600">
              <p>Utilizamos cookies necessários para autenticação, segurança e sessões. Com autorização, também guardamos algumas preferências no armazenamento local do navegador — como o e-mail lembrado, a visualização do menu, o guia do painel e os exemplos da prévia de mensagens. No código atual não encontramos ferramentas de análise de audiência ou publicidade ativadas.</p>
              <p>O Turnstile da Cloudflare pode ser carregado no cadastro e em etapas de agendamento para reduzir abuso, conforme a configuração. Ele é um serviço externo de proteção e pode tratar dados técnicos de acordo com as regras da Cloudflare.</p>
              <p><Link href={cookiesHref} className="font-bold text-brand-ink hover:underline">Ver cookies, finalidades e prazos →</Link></p>
              <p><CookiePreferencesButton className="font-bold text-brand-ink underline underline-offset-4 hover:text-brand-dark" /></p>
            </div>
          </section>

          <section id="comunicacoes" className="scroll-mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9">
            <h2 className="text-2xl font-extrabold">4. WhatsApp e comunicações</h2>
            <div className="mt-6 space-y-4 text-sm leading-7 text-slate-600">
              <p>As mensagens automáticas do FolhaAgenda existem para apoiar o relacionamento entre o estabelecimento e seus clientes, como lembretes de agendamento, confirmação, cancelamento, reagendamento e lembretes de retorno.</p>
              <p>O estabelecimento é responsável por configurar mensagens de maneira compatível com a finalidade do contato e por possuir base legal adequada para tratar os dados dos clientes. A plataforma não deve ser usada para disparos abusivos ou não solicitados.</p>
              <p>O cliente pode utilizar os mecanismos de cancelamento ou gerenciamento oferecidos nas mensagens e pode solicitar ao estabelecimento que interrompa comunicações quando aplicável.</p>
            </div>
          </section>

          <section className="rounded-3xl border border-brand/20 bg-brand-soft p-6 sm:p-9">
            <h2 className="text-xl font-extrabold">5. Contato e solicitações de privacidade</h2>
            <p className="mt-3 text-sm leading-7 text-slate-700">Para dúvidas, solicitações relacionadas a dados pessoais, segurança ou exercício de direitos, utilize o canal oficial de suporte disponibilizado pelo FolhaAgenda. Pedidos podem exigir confirmação de identidade para proteger os dados do titular.</p>
            <p className="mt-3 text-xs font-semibold text-slate-600">Este documento é informativo e deve ser revisado pelo responsável jurídico do negócio antes de ser usado como documento jurídico definitivo.</p>
          </section>
        </article>
      </div>
    </main>
  );
}
