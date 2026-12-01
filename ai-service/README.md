# Atendimento do chatbot

O worker recebe a mensagem do WhatsApp pela Evolution API e chama `POST /internal/chat`. O serviço de IA identifica a intenção e aciona as tools em `app/chatbot_tools.py`. As operações de agenda passam pela rota interna `POST /api/internal/chatbot/actions`, que consulta o motor de agendamento e valida o estabelecimento e o telefone do cliente.

Estabelecimentos marcados como demo (`tenants.is_demo = true`) não podem usar IA. O serviço recusa chat e sincronização de conhecimento para esses estabelecimentos; o app, webhook e worker também fazem verificações próprias antes de iniciar o fluxo.

## Fluxo de atendimento

1. O atendente responde à saudação e usa `get_establishment_catalog` e `search_knowledge_base` (RAG) para dúvidas sobre o estabelecimento, serviços, preços e FAQ (`knowledge_notes`).
2. Para disponibilidade, resolve datas e dias da semana no fuso do estabelecimento e consulta `check_available_slots` ou `find_next_available_slots`.
3. Os horários retornados são mostrados com número e hora local. A escolha é vinculada à lista devolvida pela tool e expira após cinco minutos. O nome do cliente é reutilizado do cadastro ou solicitado antes de `prepare_booking`.
4. Para consultar, cancelar ou remarcar, `get_customer_appointments` lista apenas agendamentos futuros associados ao telefone recebido e verifica as políticas do estabelecimento. `prepare_cancellation` e `prepare_reschedule` preparam a operação com confirmação numérica.
5. `book`, `cancel` e `reschedule` exigem um “sim” explícito via portão determinístico (`claim_pending_action`). Só após a resposta bem sucedida da rota interna o atendente confirma a operação ao cliente. Se o resultado de uma escrita for incerto, `handoff_to_human` passa o atendimento para a equipe.

As tools ligam `tenantId` e telefone ao contexto validado pelo serviço; campos do modelo não podem substituir esses valores. O backend confere novamente disponibilidade, propriedade do agendamento e políticas do estabelecimento. A memória da conversa é limitada a sete dias. O teste local usa mocks e não envia mensagens reais.

## Validação local

No diretório `ai-service`, use um banco de teste fictício apenas para importar as configurações e execute os testes sem conectar a ele:

```powershell
$env:DATABASE_URL='postgresql://test:test@localhost:5432/disposable'
$env:CHATBOT_INTERNAL_TOKEN='xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

Para validar o atendimento real, ainda é necessário testar em ambiente isolado com PostgreSQL, Gemini, worker e Evolution API configurados, usando um número de teste.
