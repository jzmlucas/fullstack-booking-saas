# Histórico de versões

## 1.4.1 - 2026-12-01

- Remove o símbolo gráfico da marca das interfaces, notificações e metadados de ícone do navegador e instalação.
- Simplifica os textos da página inicial para destacar dores e benefícios da agenda e do atendimento.
- Atualiza o FAQ para explicar o chatbot no WhatsApp e as condições de ativação.
- Sincroniza versões do aplicativo, documentação e badges para `1.4.1`.

## 1.4.0 - 2026-11-30

- Evolui o chatbot para um agente secretário de IA completo com *Tool-Calling* (LangChain + Gemini) e respostas naturais geradas pelo modelo de LLM no estilo do estabelecimento.
- Adiciona 9 ferramentas vinculadas ao tenant e contato (`get_establishment_catalog`, `search_knowledge_base`, `check_available_slots`, `find_next_available_slots`, `get_customer_appointments`, `prepare_booking`, `prepare_cancellation`, `prepare_reschedule` e `handoff_to_human`), além de suporte a dias da semana em português.
- Adiciona a ação `next_available` e enriquecimento de `catalog` e `appointments` em `POST /api/internal/chatbot/actions`.
- Adiciona `knowledge_notes` (`003_chatbot_knowledge_notes.sql`) e campo de FAQ personalizado no painel para indexação no RAG via `pgvector`.
- Atualiza o serviço de IA (`ai-service`) para `0.3.0` com sanitização de saída contra vazamento de UUIDs/segredos e portão determinístico de confirmação.

## 1.3.0 - 2026-11-30

- Aprimora o atendimento do chatbot para consultas de agenda, escolha de horários e confirmação de operações.
- Atualiza o serviço do chatbot para `0.2.0`.
- Impede que estabelecimentos de demonstração usem chatbot, análises ou outros fluxos de IA, inclusive por chamadas internas e jobs já enfileirados.
- Documenta os limites de disponibilidade de IA para demonstrações.
