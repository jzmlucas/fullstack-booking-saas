# Atendente por IA

O atendimento por WhatsApp usa a Evolution API, o serviço `ai-service` e a rota interna `POST /api/internal/chatbot/actions`. O identificador do estabelecimento e o contato são fixados pelo servidor. O modelo só escolhe entre ações permitidas; os campos são validados pela rota antes de qualquer acesso ao banco.

## Disponibilidade em demonstrações

Estabelecimentos de demonstração (`tenants.is_demo = true`) não podem usar recursos de IA. As rotas do painel bloqueiam configuração, consulta e gerenciamento de conversas do chatbot; o webhook não enfileira mensagens de demonstração; jobs já pendentes são descartados pelo worker; e o serviço de IA recusa chat e sincronização da base de conhecimento. A rota interna de ações também verifica a marcação do estabelecimento antes de consultar ou alterar dados.

Essa regra é aplicada no servidor e não depende de ocultar controles na interface. Para análises de negócio, leitura de relatórios, geração e compras também são bloqueadas para demos, com resposta HTTP 403.

## Fluxo de agenda

1. `get_establishment_catalog` consulta serviços (incluindo vínculos e preços por profissional), profissionais, expediente, endereço e políticas atuais. `get_customer_appointments` consulta apenas agendamentos futuros confirmados associados ao telefone no estabelecimento.
2. `check_available_slots` e `find_next_available_slots` usam o motor de disponibilidade (`slots` e `next_available`). O atendente mostra até oito horários e registra somente esses horários por cinco minutos.
3. `prepare_booking` exige nome (ou usa o nome já cadastrado do cliente), horário oferecido válido e cria uma pendência para confirmação posterior (`sim`/`não`). Após o `sim`, a rota interna consulta a disponibilidade novamente, cria um hold e confirma a reserva pelo motor transacional.
4. `prepare_reschedule` exige um agendamento do contato e um horário oferecido para o mesmo serviço e profissional. `prepare_cancellation` exige um agendamento do contato. Ambas as ações respeitam as políticas (`allow_customer_cancellation` e `allow_customer_reschedule`) e aguardam confirmação posterior (`sim`/`não`).

O agente executa um loop de *Tool-Calling* (LangChain + Gemini) com ferramentas vinculadas por closure ao `tenantId` e ao `contact` validados no servidor. Para dúvidas complementares (FAQ, formas de pagamento, estacionamento, preparo), a ferramenta `search_knowledge_base` consulta trechos RAG (`chatbot_knowledge_chunks`, incluindo o campo `knowledge_notes` do painel) limitados ao estabelecimento e ao modelo de embeddings configurado. O modelo de LLM gera a resposta final no estilo configurado pelo estabelecimento, passando por sanitização de saída (remoção de UUIDs e segredos).

## Memória

As mensagens são persistidas no PostgreSQL por estabelecimento e número de telefone. A consulta de histórico ignora imediatamente mensagens com mais de sete dias. O serviço de IA e o worker apagam mensagens antigas individualmente e removem conversas sem interação por sete dias. Até 12 trocas recentes dentro dessa janela entram no contexto do modelo. A memória não é prova de identidade nem autoriza ações.

A migration `002_chatbot_seven_day_memory.sql` ajusta o valor persistido das configurações para sete dias. A migration `003_chatbot_knowledge_notes.sql` adiciona a coluna `knowledge_notes` em `chatbot_settings` para indexação de FAQ e regras extras do estabelecimento no RAG. Em produção, aplicar após backup verificável e com as versões novas de app, worker e serviço de IA disponíveis. O retorno de código anterior não recupera mensagens já eliminadas; recuperação exige restauração do backup conforme a política de dados aplicável.

## Limites de segurança

Pedidos explícitos para trocar o papel do atendente ou revelar instruções e credenciais recebem recusa imediata. Dados do banco, RAG e histórico são enviados separadamente das regras de sistema. O agente recusa educadamente assuntos alheios ao estabelecimento e ao atendimento, e o sanitizador de saída remove eventuais UUIDs e padrões de segredos antes do envio. Escritas exigem confirmação explícita (`sim`/`não`), identidade vinculada ao contato, escopo do estabelecimento, verificação de políticas e validação final no motor de reservas. Essas barreiras reduzem riscos de instruções maliciosas, mas não garantem que um modelo generativo jamais produza uma resposta inadequada. Monitorar conversas reais e corrigir falhas observadas continua necessário.

Não usar dados de clientes reais em testes. A suíte Python usa mocks; a validação ponta a ponta requer PostgreSQL isolado, Gemini configurado e uma instância Evolution de teste.
