# Desenvolvimento

Arquitetura, execução local, testes e deploy. Visão geral do produto no [README](../README.md).

## Arquitetura

```text
WhatsApp (Z-API) ──> api (NestJS) ──> PostgreSQL ◀── worker (NestJS/BullMQ) ──> ai (FastAPI) ──> OpenAI
                        │   ▲                              ▲      │
web (React SPA) ────────┘   └────────── Redis ─────────────┘      └──> bucket S3 (MinIO local)
```

- **IA interpreta; domínio decide.** O serviço `ai` não acessa o banco; devolve propostas tipadas que o NestJS valida.
- **Webhook rápido.** A api só normaliza, deduplica por `(provider, instância, messageId)`, grava e enfileira. Se o enfileiramento falhar, a reconciliação do worker reenvia.
- **Outbox.** Notificações são gravadas em `notification_deliveries` na mesma transação da mudança; o worker envia com `FOR UPDATE SKIP LOCKED`, backoff exponencial e dead-letter.

## Rodando localmente

Pré-requisitos: Node ≥ 20.17 (o build do `site` pede Node ≥ 22: `pnpm --filter @coxia/site dev` roda o site em http://localhost:3100), pnpm 10, Docker, Python 3.12+ e [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env          # ajuste POSTGRES_PORT se já houver um Postgres na 5432
pnpm install

# Opção A — tudo no Docker, com hot reload (migrations e seed rodam no serviço `migrate`)
docker compose up --build
#   web http://localhost:5173 · api http://localhost:3000 · ai http://localhost:8000 · MinIO console http://localhost:9001

# Opção B — só infraestrutura no Docker, apps no host
docker compose up -d postgres redis minio minio-init
pnpm db:deploy && pnpm db:seed   # com as variáveis do .env exportadas
pnpm dev
(cd apps/ai && uv sync && uv run uvicorn coxia_ai.main:app_factory --factory --reload)
```

O seed cria a organização Casa Kaju, as três salas, as contas fixas padrão, a instância de WhatsApp e — se `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` estiverem definidos — a primeira administradora. Horários de funcionamento e dias de vencimento do seed são **placeholders**.

Para simular uma mensagem recebida (provider `fake`, aceita payloads no formato Z-API):

```bash
curl -X POST http://localhost:3000/webhooks/zapi/dev-webhook-secret-change-me \
  -H 'content-type: application/json' -d @tests/fixtures/zapi/text-group-first-message.json
```

## Testes

| Comando | O que roda |
|---|---|
| `pnpm test` | unitários + golden (normalizador Z-API, regras de data, contratos, roteamento, web) |
| `pnpm test:integration` | sobe `docker-compose.test.yml` (tmpfs, portas 55432/56379/59000), aplica migrations e roda as suítes de integração de database, api e worker |
| `pnpm test:ai` | pytest do FastAPI (contratos espelhados do zod, autenticação, fixtures determinísticas) |
| `pnpm test:visual` | Playwright no container Linux oficial: 390/1440px × light/dark, estados vazio/carregando/erro, interação por teclado |

### Golden tests

- Entradas em `tests/fixtures/`, saídas aprovadas em `tests/golden/` e `apps/web/e2e/__screenshots__/`.
- **Mudança de golden exige revisão**: os testes nunca regravam sozinhos. Para aprovar uma mudança intencional:
  - normalizador: `UPDATE_GOLDEN=1 pnpm --filter @coxia/shared test`
  - domínio (briefing, mensagens de projeto, política de eventos): `UPDATE_GOLDEN=1 pnpm --filter @coxia/domain test`
  - visual: `pnpm --filter @coxia/web test:visual:docker:update` (sempre no container, nunca no host)
  - e revise o diff no PR.
- Contratos API↔IA: depois de alterar `packages/contracts`, rode `pnpm contracts:export`; o CI falha se `packages/contracts/schemas` estiver desatualizado, e o pytest compara os campos obrigatórios com os modelos Pydantic.
- A IA real (OpenAI) não roda no CI; os testes usam `AI_PROVIDER=fixture` com respostas de `tests/fixtures/ai`.

## Deploy (Railway)

Infraestrutura declarada em [.railway/railway.ts](../.railway/railway.ts): `api`, `worker`, `ai`, `web` (painel, coxia.casakaju.com), `site` (público, casakaju.com), PostgreSQL, Redis e bucket.

O `site` é gerado no build com `NEXT_PUBLIC_API_URL` (a api); a api precisa ter `https://casakaju.com` e `https://www.casakaju.com` em `CORS_ORIGINS`. Com mais de uma organização, defina `SITE_ORGANIZATION_SLUG` na api (qual recebe os orçamentos).

1. Crie as variáveis compartilhadas do ambiente: `AI_SERVICE_TOKEN`, `ZAPI_INSTANCE_ID`, `ZAPI_INSTANCE_TOKEN`, `ZAPI_CLIENT_TOKEN`, `ZAPI_WEBHOOK_SECRET`; e os segredos por serviço `JWT_SECRET` (api) e `OPENAI_API_KEY` (ai).
2. Confirme `BUCKET_REGION` no arquivo.
3. `railway config plan` → revisar → `railway config apply`.
4. Configure o callback "ao receber" da Z-API para `https://<domínio da api>/webhooks/zapi/<ZAPI_WEBHOOK_SECRET>`.

Itens marcados "A CONFIRMAR" no topo do arquivo dependem da saída do primeiro `plan`.

## Estrutura

```text
apps/
  api/        NestJS — REST, webhooks, auth/RBAC, idempotência, auditoria
  worker/     NestJS — BullMQ: mensagens recebidas, outbox, reconciliação, conexão
  ai/         FastAPI — transcrição, extração estruturada, interpretação de comandos
  web/        React + Vite + Tailwind v4 (tokens do design system) — painel da equipe
  resident/   React + Vite — workspace do residente (saldo de horas, reservas, check-in, pagamentos)
  site/       Next.js (standalone + ISR) — site público casakaju.com, páginas das salas e orçamento
packages/
  config/     validação de variáveis de ambiente (zod)
  contracts/  schemas compartilhados (InboundMessage, contratos API↔IA, filas) + JSON Schema
  database/   Prisma schema, migrations, seed, outbox
  domain/     regras de negócio: salas, reservas, contas, lembretes, briefing, avisos, comandos
  shared/     regras de tempo, normalizador e provedores de WhatsApp, cliente da IA
tests/
  fixtures/   payloads Z-API, exemplos de contrato, respostas determinísticas de IA
  golden/     saídas aprovadas
scripts/      execução de testes de integração e visuais
```
