# Atendente por IA

O atendimento por WhatsApp usa a Evolution API, o serviço `ai-service` e a rota interna `POST /api/internal/chatbot/actions`. O identificador do estabelecimento e o contato são fixados pelo servidor. O modelo só escolhe entre ações permitidas; os campos são validados pela rota antes de qualquer acesso ao banco.

## Disponibilidade em demonstrações

Estabelecimentos de demonstração (`tenants.is_demo = true`) não podem usar recursos de IA. As rotas do painel bloqueiam configuração, consulta e gerenciamento de conversas do chatbot; o webhook não enfileira mensagens de demonstração; jobs já pendentes são descartados pelo worker; e o serviço de IA recusa chat e sincronização da base de conhecimento. A rota interna de ações também verifica a marcação do estabelecimento antes de consultar ou alterar dados.

Essa regra é aplicada no servidor e não depende de ocultar controles na interface. Para análises de negócio, leitura de relatórios, geração e compras também são bloqueadas para demos, com resposta HTTP 403.

## Fluxo de agenda

1. `catalog` consulta serviços, profissionais e expediente atuais. `appointments` consulta apenas agendamentos futuros confirmados associados ao telefone no estabelecimento.
2. `slots` usa o motor de disponibilidade. O atendente mostra até oito horários e registra somente esses horários por cinco minutos.
3. `book` exige nome, serviço, profissional, horário oferecido e uma confirmação posterior. A rota consulta a disponibilidade novamente, cria um hold e confirma a reserva pelo motor transacional.
4. `reschedule` exige um agendamento do contato e um horário oferecido para o mesmo serviço e profissional. `cancel` exige um agendamento do contato. Ambas as ações aguardam confirmação posterior; a rota e o motor aplicam as políticas do estabelecimento.

As respostas de catálogo, agenda e horários são montadas com dados retornados pelas ferramentas. Para perguntas complementares, o serviço consulta trechos RAG limitados ao estabelecimento e ao modelo de embeddings configurado. O RAG ajuda a localizar o assunto, mas a resposta informativa precisa ser uma citação literal de um dado atual consultado no banco; sem esse trecho verificável, o atendente informa que não encontrou confirmação. O RAG pode estar temporariamente indisponível; nesse caso, os dados atuais ainda podem responder à pergunta.

## Memória

As mensagens são persistidas no PostgreSQL por estabelecimento e número de telefone. A consulta de histórico ignora imediatamente mensagens com mais de sete dias. O serviço de IA e o worker apagam mensagens antigas individualmente e removem conversas sem interação por sete dias. Até 12 trocas recentes dentro dessa janela entram no contexto do modelo. A memória não é prova de identidade nem autoriza ações.

A migration `002_chatbot_seven_day_memory.sql` ajusta o valor persistido das configurações para sete dias. Em produção, aplicar após backup verificável e com as versões novas de app, worker e serviço de IA disponíveis. O retorno de código anterior não recupera mensagens já eliminadas; recuperação exige restauração do backup conforme a política de dados aplicável.

## Limites de segurança

Pedidos explícitos para trocar o papel do atendente ou revelar instruções e credenciais recebem recusa. Dados do banco, RAG e histórico são enviados separadamente das regras de sistema. O classificador deve marcar assuntos alheios ao estabelecimento como `off_topic`. Escritas exigem confirmação, identidade vinculada ao contato, escopo do estabelecimento e validação final no motor de reservas. Essas barreiras reduzem riscos de instruções maliciosas, mas não garantem que um modelo generativo jamais produza uma resposta inadequada. Monitorar conversas reais e corrigir falhas observadas continua necessário.

Não usar dados de clientes reais em testes. A suíte Python usa mocks; a validação ponta a ponta requer PostgreSQL isolado, Gemini configurado e uma instância Evolution de teste.
