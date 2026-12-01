# Atendente por IA

Documentação técnica e operacional do agente secretário de IA do **FolhaAgenda** (`v1.4.1` / `ai-service v0.3.0`).

---

## 1. O que ele é

O Atendente por IA é um **secretário virtual multi-tenant para WhatsApp** que atende clientes de forma natural, no estilo configurado pelo estabelecimento (`acolhedor`, `direto` ou `formal`), exclusivamente sobre assuntos do estabelecimento e seus agendamentos.

Sua arquitetura combina:

- **Canal e fila (Next.js + BullMQ)**: recebimento de mensagens via Evolution API em `POST /api/whatsapp/webhook` e enfileiramento assíncrono na fila `chatbot-inbound` (`worker/index.ts`).
- **Orquestrador de IA (`ai-service` — FastAPI + LangChain + Gemini)**: serviço Python dedicado que executa o loop de *Tool-Calling* com `gemini-2.5-flash` (configurável via `CHATBOT_GEMINI_MODEL`), busca semântica RAG e guardrails de entrada/saída.
- **Execução transacional (Next.js)**: rota interna autenticada `POST /api/internal/chatbot/actions`, que revalida o estabelecimento, a identidade do cliente pelo telefone e executa reservas, cancelamentos e remarcações pelo `BookingEngine`.

Estabelecimentos de demonstração (`tenants.is_demo = true`) são bloqueados em todas as camadas (painel, webhook, worker, rota interna e `ai-service`).

---

## 2. O que ele faz

O agente opera com **9 ferramentas (`StructuredTool`)** vinculadas por *closure* no servidor ao `tenantId` e ao `contact` da conversa:

| Ferramenta | Finalidade |
|---|---|
| `get_establishment_catalog` | Consulta serviços ativos (incluindo vínculos e preços/durações de `professional_services`), profissionais, expediente, endereço, telefone e políticas do estabelecimento. |
| `search_knowledge_base` | Executa busca semântica (RAG) na base vetorial do estabelecimento para responder dúvidas gerais, formas de pagamento, preparo, estacionamento e FAQ. |
| `check_available_slots` | Resolve datas e dias da semana em português (`hoje`, `amanhã`, `sexta`, `próxima segunda`, `dia 15`, `DD/MM`) no fuso do estabelecimento e consulta horários livres via `slots`, registrando até 8 opções por 5 minutos. |
| `find_next_available_slots` | Busca a próxima data com horários livres (via `next_available`, até 30 dias à frente) quando o cliente pergunta *"quando tem vaga?"* ou quando a data pedida está lotada. |
| `get_customer_appointments` | Lista agendamentos futuros confirmados associados ao telefone do cliente, reutiliza o `customerName` se já cadastrado e informa as políticas de cancelamento e remarcação. |
| `prepare_booking` | Valida a escolha contra `offered_slots` vigente e o nome do cliente, criando uma pendência (`pending_action`) que aguarda confirmação explícita (`sim`/`não`). |
| `prepare_cancellation` | Verifica `allow_customer_cancellation`, identifica o agendamento do contato e cria `pending_action` para confirmação explícita (`sim`/`não`). |
| `prepare_reschedule` | Verifica `allow_customer_reschedule`, valida que o novo horário em `offered_slots` pertence ao mesmo serviço e profissional do agendamento e cria `pending_action` para confirmação explícita. |
| `handoff_to_human` | Transfere a conversa para a equipe humana (`status = 'human'`), pausando respostas automáticas para aquele contato. |

---

## 3. O fluxo que ele segue

```mermaid
flowchart TD
    IN["Mensagem WhatsApp (Evolution API)"] --> WH["POST /api/whatsapp/webhook"]
    WH --> Q["Fila BullMQ: chatbot-inbound"]
    Q --> AI["ai-service: POST /internal/chat"]

    AI --> G1["Guardrails iniciais: token interno, is_demo, rate limit, status='human', prompt injection"]
    G1 --> PA{"Há pending_action ativo?"}
    PA -- "Sim (sim / não)" --> CLAIM["claim_pending_action() atômico -> BookingEngine"]
    CLAIM --> OUT["Resposta confirmada + gravação no histórico"]
    PA -- "Não" --> LOOP["Loop Tool-Calling (até 5 iterações) com Gemini + 9 ferramentas"]
    LOOP --> LLM["LLM gera resposta final no estilo do estabelecimento"]
    LLM --> SAN["sanitize_reply() remove UUIDs e segredos"]
    SAN --> MEM["store_exchange() persiste troca (janela 7 dias)"]
```

1. **Recepção e fila**: o webhook registra a mensagem e, se o chatbot estiver ativo para o tenant e a conversa não estiver em `status = 'human'`, enfileira o processamento no worker.
2. **Saudação e confirmação pendente**: saudações simples sem pendência recebem `welcome_message`. Se houver `pending_action` válido (até 5 minutos), respostas positivas (`sim`, `confirmo`, etc.) executam a operação atomicamente via `claim_pending_action` e `BookingEngine`; respostas negativas (`não`, `cancela`, etc.) descartam a pendência.
3. **Raciocínio com ferramentas (*Tool-Calling*)**: o modelo recebe o prompt de secretário, o histórico recente e as 9 ferramentas. Ele consulta catálogo, RAG, horários ou agendamentos quantas vezes precisar (até `MAX_TOOL_ITERATIONS = 5`) e redige a resposta final em português brasileiro.
4. **Retorno ao WhatsApp**: a resposta sanitizada é enfileirada para envio pela Evolution API e salva na memória da conversa.

---

## 4. RAG (Base de Conhecimento)

A recuperação aumentada por geração (RAG) permite responder dúvidas que não estão apenas na grade de horários:

- **Armazenamento vetorial**: tabela `chatbot_knowledge_chunks` no PostgreSQL com extensão `pgvector` (`vector(768)`, índice HNSW `vector_cosine_ops`).
- **Embeddings**: gerados via Gemini (`gemini-embedding-001`, dimensão fixa `768`).
- **Fontes indexadas (`syncChatbotKnowledge` em `lib/chatbot-ai.ts`)**:
  1. `tenant:profile` — nome, descrição, endereço e telefone do estabelecimento.
  2. `tenant:services` — serviços, preços, durações e profissionais habilitados (`professional_services`).
  3. `tenant:professionals` — profissionais ativos e suas apresentações.
  4. `tenant:hours` — expediente semanal e intervalos.
  5. `tenant:policies` — regras de agendamento online, cancelamento e remarcação.
  6. `tenant:faq` — conteúdo livre cadastrado pelo dono em **Base de conhecimento e FAQ do estabelecimento** (`chatbot_settings.knowledge_notes`, migration `003_chatbot_knowledge_notes.sql`).
- **Isolamento**: tanto a sincronização (`/internal/knowledge/sync`) quanto a consulta (`search_knowledge_base`) filtram estritamente por `tenant_id` e `embedding_model`. O conteúdo é quebrado em chunks (`chunk_size = 900`, `chunk_overlap = 120`) e deduplicado por hash SHA-256.

---

## 5. Memória

- **Retenção de 7 dias**: mensagens (`chatbot_messages`) e conversas (`chatbot_conversations`) têm janela fixa de retenção de **7 dias** (`db/migrations/002_chatbot_seven_day_memory.sql`), com limpeza periódica executada tanto pelo `retention_loop` do `ai-service` quanto pelo worker.
- **Janela de contexto**: até **12 trocas recentes** (`CHATBOT_MEMORY_TURNS = 12`, ou seja, até 24 mensagens) dentro dos últimos 7 dias são enviadas como histórico para o modelo.
- **Estado operacional temporário**:
  - `offered_slots`: lista de até 8 horários oferecidos ao cliente, válida por **5 minutos** (`300s`).
  - `pending_action`: operação preparada aguardando `"sim"`/`"não"`, válida por **5 minutos** (`300s`).
- **Idempotência**: cada mensagem recebida usa `provider_event_id` único por tenant, evitando respostas ou gravações duplicadas em retentativas do webhook.
- **Memória não é autenticação**: o histórico nunca autentica o cliente nem autoriza alterações na agenda; toda operação de escrita valida o vínculo real do telefone na tabela `customers`.

---

## 6. Guardrails

- **Escopo estrito e anti-alucinação**: o prompt de sistema restringe o agente exclusivamente a assuntos do estabelecimento e atendimentos. Perguntas fora do escopo recebem recusa educada; se não houver dado no catálogo nem no RAG, o agente informa que não encontrou confirmação e oferece encaminhamento humano.
- **Proteção contra *Prompt Injection***: `is_instruction_attack` bloqueia tentativas explícitas de alterar o papel do assistente ou revelar prompts/credenciais. Dados do banco, RAG e histórico são tratados como entradas não confiáveis.
- **Isolamento multi-tenant nas ferramentas**: o LLM nunca informa `tenantId` nem `contact`. Esses identificadores são injetados nas *closures* das ferramentas e revalidados no backend Next.js.
- **Confirmação explícita e atomicidade**: `prepare_booking`, `prepare_cancellation` e `prepare_reschedule` nunca executam escritas diretamente. A execução só ocorre após `"sim"` explícito do cliente, com trava atômica no PostgreSQL (`claim_pending_action`) e validação final no `BookingEngine`.
- **Sanitização de saída (`sanitize_reply`)**: remove eventuais UUIDs, referências internas (`service_ref`, `professional_ref`) e padrões de chaves/segredos (`AIza...`, `sk-...`, `-----BEGIN...`), limitando a resposta a `1200` caracteres.
- **Rate limit e controle humano**: limite de **20 mensagens por minuto** por `(tenant_id, contact)` em `chatbot_rate_limits`. Quando a conversa entra em `status = 'human'` (via `handoff_to_human`, intervenção manual no painel ou resposta manual no WhatsApp), o bot é pausado automaticamente para aquele contato.
