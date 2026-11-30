# Relatório inicial de viabilidade — FolhaAgenda

Gerado em 2026-10-12. Estado: **inconclusivo** · confiança global **baixa**.

> Este relatório não demonstra demanda ou intenção de compra. As 100 personas são sintéticas; a inspeção é estática; não houve teste em navegador nem entrevista real.

## Implementação encontrada

**REPO_IMPLEMENTATION** — evidência de código/documentação, não observação de runtime.

FolhaAgenda oferece reservas públicas por estabelecimento, serviços, profissionais, gestão de clientes, agenda, integrações/configurações de WhatsApp, divulgação QR/NFC, clubes de assinatura, métricas, ajuda e cobrança recorrente.

| Plano | Mensalidade | Profissionais | WhatsApp/mês |
|---|---:|---:|---:|
| Essencial | R$ 29 | até 1 | 300 |
| Profissional | R$ 69 | até 5 | 1.250 |
| Equipe | R$ 139 | até 15 | 3.750 |

Fontes internas principais: `lib/types.ts`, `lib/tenant-settings.ts`, `docs/planos-e-pagamentos.md`, `components/features/marketing/pricing-table/PricingTable.tsx`. Teste grátis indicado na página: 14 dias sem cartão e até 100 mensagens de WhatsApp. Confirmar a experiência atual na aplicação antes de publicar conclusões.

## Concorrentes: evidência pública

Acessado em 12/10/2026; valores são condições publicadas pelo fornecedor e podem mudar.

| Concorrente | Preço público | Condições e posicionamento | Fonte |
|---|---:|---|---|
| Booksy Biz | R$ 99.99/mês (referência publicada) | + impostos; +R$ 20/mês por agenda adicional; 7 dias de teste; sem fidelidade; gestão de agenda/clientes e marketplace; recursos incluídos no plano | [página oficial de preços](https://biz.booksy.com/pt-br/precos) |
| Trinks | R$ 76.00/mês (referência publicada) | página apresenta R$ 76 para 1–2 profissionais; grupos maiores sob consulta; 5 dias de teste; plano por tamanho da equipe, agenda online, treinamento e suporte via WhatsApp para grupos maiores | [página oficial de planos](https://negocios.trinks.com/planos/) |
| Simples Agenda | R$ 39.90/mês (referência publicada) | página mostra equivalentes mensais de R$ 39,90 (1), R$ 69,90 (3), R$ 89,90 (5) e R$ 119,90 (10); mensal/semestral/anual selecionáveis; 35 dias de teste; agenda, WhatsApp, pacotes, anamnese e financeiro para estética; migração gratuita anunciada | [página oficial de produto](https://www.simplesagenda.com.br/site/novo-sistema-clinica-de-estetica.php) |

Comparação não normalizada: Booksy cobra imposto e usuário adicional; Trinks apresenta faixa por equipe e tem condições selecionáveis; Simples Agenda divulga o preço inicial anual. Não concluir que um é mais barato sem comparar mesmo tamanho de equipe, periodicidade, impostos e complementos. Claims de fornecedor não são evidência independente de resultados.

## Comparação de planos e candidatos a diferenciação

Os preços FolhaAgenda vêm de `lib/types.ts`; concorrentes vêm das páginas oficiais citadas acima. A comparação de recursos é parcial e não prova superioridade:

| Alternativa | Referência mensal | Equipe | WhatsApp | Observação |
|---|---:|---|---|---|
| FolhaAgenda Essencial | R$ 29.00 | 1 profissional | 300 mensagens/mês | agenda pública, WhatsApp, QR/NFC básico |
| FolhaAgenda Profissional | R$ 69.00 | até 5 | 1.250 mensagens/mês | branding, retorno, mensagem pós-atendimento, clubes e divulgação ampliada |
| FolhaAgenda Equipe | R$ 139.00 | até 15 | 3.750 mensagens/mês | branding, e-mail obrigatório, pontos ilimitados, mais planos de clube |
| Booksy Biz | R$ 99.99 | base + R$ 20 por agenda adicional | não equiparado nesta coleta | marketplace e recursos de gestão incluídos segundo fornecedor |
| Trinks | R$ 76.00 | 1–2 profissionais; maiores sob consulta | suporte via WhatsApp anunciado para algumas faixas; automação não equiparada | agenda online, estoque, relatórios, app profissional; prazos podem implicar fidelidade/multa |
| Simples Agenda | R$ 39.90 | R$39,90 (1), R$69,90 (3), R$89,90 (5), R$119,90 (10); valores mensais equivalentes publicados | automação anunciada | foco em estética, pacotes, anamnese, finanças e importação de dados anunciada |

Candidatos a diferenciação: integração com WhatsApp e cotas, clubes de assinatura, divulgação QR/NFC e branding da página pública. São capacidades encontradas no produto, mas exclusividade e preferência de clientes não foram demonstradas. Booksy também anuncia marketplace e assinaturas/pacotes; o FolhaAgenda não teve marketplace de descoberta confirmado nesta inspeção.

## Exploração sintética

Foram gerados 100 perfis fictícios. Esta distribuição serve para amplitude de cenários, não para estimar mercado:

- `churn_risk`: 7
- `competitor_customer`: 12
- `growth_seeking`: 7
- `multi_unit_operator`: 5
- `potential_buyer`: 15
- `price_sensitive`: 10
- `small_team_owner`: 12
- `solo_professional`: 12
- `technology_resistant`: 12
- `whatsapp_dependent`: 8

Cada perfil tem roteiro de descoberta, objeção, pergunta de preço e tarefa de usabilidade; consulte o JSON em `simulations.interview_runs`. Nenhuma fala representa cliente real. `purchase_intent` e `conversion` permanecem nulos.

## Síntese de viabilidade

**Veredito:** Não há evidência suficiente para concluir viabilidade comercial; há um produto implementado com proposta plausível e pesquisa de mercado ainda incompleta. Confiança: baixa.

Oportunidades a validar: plano de entrada acessível a profissional solo; teste de 14 dias sem cartão conforme página; link público com capacidade de reserva e compartilhamento em canal próprio; recursos adicionais para equipe: automação de retorno, branding, clubes e QR/NFC.

Riscos prioritários: sem marketplace de descoberta de clientes confirmado: aquisição pode depender de divulgação do estabelecimento; valor diferencial em relação a concorrentes que também anunciam reserva, WhatsApp, clubes/pacotes e branding ainda não demonstrado; muitas capacidades e limites de plano podem aumentar custo de compreensão e suporte; WhatsApp depende de integração e cota; cobrança depende de ciclos, estados e regras que usuário precisa entender; não há dados fornecidos sobre aquisição, ativação, uso, churn, CAC, margem ou receita.

## Usabilidade e teste

**Inspeção estática (não é teste de usuário):** o seletor mensal/anual apresenta valor anual equivalente a 12 meses sem desconto e avisa que a cobrança permanece mensal. A palavra 'Anual' merece teste de compreensão. O agendamento permite escolher serviço, profissional e horário; configuração, erros e acessibilidade precisam ser observados em dispositivo real.

Status da automação de navegador: **não executada** — nenhum ambiente não produtivo foi informado. Não foram efetuados cadastros, envios ou pagamentos.

## Hipóteses de crescimento, preço e churn

- **acquisition — HYPOTHESIS:** Link de agenda compartilhável por WhatsApp/Instagram facilita aquisição por indicação e canais próprios. Medir: visitas identificadas por canal -> cadastros elegíveis.
- **activation — HYPOTHESIS:** A ativação acontece quando estabelecimento publica link, cadastra serviço e habilita primeiro horário. Medir: tempo até primeiro link ativo e primeiro agendamento de teste.
- **retention — HYPOTHESIS:** Lembretes, retorno de clientes e clubes podem criar uso recorrente. Medir: uso semanal das funcionalidades e retenção por coorte.
- **churn — HYPOTHESIS:** Dificuldade inicial, interrupção de WhatsApp, baixo volume de agendamentos online ou limites de plano podem anteceder cancelamento. Medir: motivo de cancelamento declarado + atividade e falhas anteriores.
- **Preço — P-01 (HYPOTHESIS):** A segmentação por número de profissionais pode ser um critério claro de escolha para autônomas e equipes pequenas. Validação: teste de compreensão com preços e limites reais, sem pergunta de intenção; observar plano escolhido e justificativa.
- **Preço — P-02 (HYPOTHESIS):** As cotas mensais de WhatsApp podem gerar dúvidas sobre o que conta e sobre o comportamento ao atingir o limite. Validação: teste moderado de interpretação da página de preços e painel de consumo.
- **Preço — P-03 (HYPOTHESIS):** O valor anual sem desconto pode ser confundido com faturamento anual antecipado. Validação: teste de compreensão da tabela de planos com participantes reais.

## Plano de validação real

- **E-01:** Como foi a última vez que organizou ou perdeu um horário? entrevista de 30 minutos sobre fluxo passado, sem pitch no primeiro bloco. Participantes: recrutar 8–12 profissionais em atividade, intencionalmente misturando autônomos e equipe; registrar amostra real. Sinal observável: descrição independente de problema recente e alternativa em uso. Critério: revisar hipótese se problema não surgir espontaneamente em pelo menos 4 conversas; isso é regra de pesquisa, não previsão de aceitação.
- **E-02:** A pessoa consegue configurar serviço, disponibilidade e compartilhar link? teste moderado em staging com dados fictícios. Participantes: 6 participantes reais, distintos dos simulados. Sinal observável: conclusão sem ajuda, erros, desistências e tempo observado. Critério: tratar qualquer bloqueio crítico como necessário para corrigir antes de aumentar aquisição; é um critério de teste formativo, não meta de conversão.
- **E-03:** Como potenciais usuários entendem preço, limites e cobrança? teste de compreensão com plano/condições atuais visíveis; depois escolha qualitativa e justificativa. Participantes: 8 profissionais; diversificar porte e ferramenta atual. Sinal observável: capacidade de repetir preço, periodicidade, limite de profissionais e WhatsApp. Critério: revisar copy se 2 ou mais de 8 participantes não explicarem corretamente preço, periodicidade e cota depois da leitura; limiar definido para teste de clareza, não aceitação do produto.
- **E-04:** Qual é o motivo real de abandono após início do trial? entrevista e análise agregada de eventos consentidos. Participantes: convidar usuários reais com consentimento, inclusive ativados e não ativados. Sinal observável: etapa de abandono e motivo declarado, com denominadores e período. Critério: só priorizar padrão recorrente que tenha evidência triangulada; não inferir causalidade de correlação.

## Roadmap priorizado

| Prioridade | Trabalho | Justificativa | Como decidir |
|---|---|---|---|
| P0 | Testar compreensão do seletor mensal/anual e preço exibido | a visualização anual informa que a cobrança continua mensal; verificar se isso fica claro | pelo menos 7 de 8 explicam preço, periodicidade e cobrança corretamente; se não, revisar a copy |
| P0 | Observar onboarding até link público pronto | ativação não medida | taxa e tempo observados com denominador em ambiente de teste |
| P1 | Tornar estado e cota de WhatsApp fáceis de entender | recurso sujeito a conexão e limites | usuário entende estado, cota e próximo passo sem ajuda |
| P1 | Investigar migração e confiança frente ao concorrente atual | custo de troca pode bloquear aquisição | tarefas de migração/objeções observadas com prospects reais |
| P2 | Validar diferenciação de clubes, divulgação QR/NFC e automações | capacidades implementadas, valor diferencial não comprovado | uso e importância relatados/observados em contexto real |

## Decisão e limitações

**Não é possível declarar viabilidade comercial ainda.** Faltam comportamento de clientes reais, funil, retenção, churn, custos de aquisição, margem e teste de disposição a pagar. Use esta rodada como mapa de riscos e desenho de pesquisa, não como estimativa de aceitação.

Confiança global: **baixa**. A comparação reflete páginas oficiais de fornecedores; o inventário reflete o repositório; os problemas de usabilidade são inspeções e hipóteses sem teste de navegador.
