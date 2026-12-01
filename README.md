# FolhaAgenda

![Versão](https://img.shields.io/badge/vers%C3%A3o-1.4.0-16803c)
![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791)

Pequenos negócios de serviços ainda organizam horários por mensagens, planilhas e anotações. Isso espalha informações, dificulta confirmar a disponibilidade e aumenta o risco de conflitos na agenda. O FolhaAgenda foi criado para reunir agendamentos, equipe e relacionamento com clientes em um só lugar, com uma página de reservas para cada estabelecimento.

## Funcionalidades

- Agendamento público com seleção de serviço, profissional e horário; consulta, cancelamento e reagendamento.
- Painel para administrar agenda, clientes, serviços, equipe, expediente e bloqueios.
- Contas com acesso por estabelecimento e permissões para proprietário, recepção e profissionais.
- Comunicação por e-mail e WhatsApp via Evolution API, com processamento em segundo plano.
- Atendente secretário de IA no WhatsApp com *Tool-Calling* (LangChain + Gemini), RAG via `pgvector` (incluindo base de FAQ personalizada por estabelecimento), consulta de serviços, profissionais, próximos horários disponíveis, agendamento, cancelamento, remarcação e encaminhamento humano, sempre com confirmação explícita antes de alterações na agenda.
- Análises de negócio com IA implementadas; disponibilidade depende de ativação e validação no ambiente.
- Estabelecimentos de demonstração não podem acessar análises, chatbot ou outros recursos de IA.
- Assinaturas do SaaS e módulo de clubes com benefícios e pagamentos próprios por estabelecimento.
- Personalização da página pública conforme os recursos do plano.

Alguns recursos dependem de configuração externa e do plano contratado. A configuração de exemplo mantém as análises com IA e as compras de análises desativadas; não habilite cobrança sem validar o fluxo completo.

## Tecnologia

Next.js 16, React 19, TypeScript, PostgreSQL, Redis e BullMQ. O app, o worker e o serviço de IA têm configurações próprias de execução. O banco é inicializado pela migration base em `db/migrations/`; `schema.sql` contém o mesmo SQL para consulta e instalação isolada.

## Executar localmente

Requisitos: Node.js 22 e Docker Compose. Copie `.env.example` para `.env.local`, preencha as variáveis locais necessárias e execute:

```bash
docker compose --env-file .env.local up --build -d
docker compose --env-file .env.local ps
```

A aplicação fica em `http://localhost:3000`. Para verificações locais:

```bash
npm ci
npm run lint
npm run typecheck
npm test
```

Use `npm run db:migrate` apenas com um banco de desenvolvimento descartável ou após conferir o procedimento de migração do seu ambiente. Não publique arquivos `.env` nem dados de clientes.

## Documentação

- [CI/CD e publicação](docs/ci-cd.md)
- [Atendente por IA](docs/atendente-ia.md)
- [Configuração de exemplo](.env.example)

**Versão inicial:** `v1.0.0`.

**Versão atual:** `v1.4.0`.
