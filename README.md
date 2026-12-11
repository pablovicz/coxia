<p align="center">
  <img src="assets/logo.png" alt="Coxia" width="120" />
</p>

<h1 align="center">Coxia</h1>

<p align="center">
  <strong>A inteligência por trás da cena.</strong><br />
  Assistente operacional com IA, WhatsApp-first, para casas culturais.<br />
  Projeto-piloto: <strong>Casa Kaju</strong>.
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" />
  <img alt="NestJS" src="https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React_19-20232A?logo=react&logoColor=61DAFB" />
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white" />
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white" />
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white" />
  <img alt="Redis" src="https://img.shields.io/badge/Redis_·_BullMQ-DC382D?logo=redis&logoColor=white" />
  <img alt="Python" src="https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white" />
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white" />
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white" />
</p>

![Visão geral do painel: reservas, contas, compromissos e lembretes do dia](apps/web/e2e/__screenshots__/desktop-1440-light/home.png)

> As imagens deste README são as próprias capturas dos testes visuais (Playwright), com dados fictícios.

---

## O problema

Uma casa cultural independente vive de muita coisa acontecendo ao mesmo tempo: salas alugadas por hora para ensaios e oficinas, residentes artísticos com mensalidade, feiras com feirantes, projetos com patrocínio e prazos, contas da casa para pagar. A equipe é pequena e **tudo isso é combinado no WhatsApp**: num áudio de briefing, num "paguei a gráfica, R$ 480", num "dá para reservar a sala grande sexta às 19h?".

O resultado é informação espalhada em conversas, planilhas e na cabeça das pessoas. Conflito de horário, conta esquecida e tarefa combinada que ninguém registrou.

## A solução

A **Coxia** é uma integrante a mais da equipe, dentro do próprio WhatsApp. Ela lê as conversas dos grupos de projeto e as mensagens diretas da administração, **transforma o que foi dito em dados estruturados** (tarefas, decisões, despesas, reservas, pagamentos) e responde quando tem algo relevante a dizer. Para revisar, configurar e consultar há um painel web, e os residentes têm um app próprio.

Princípios que guiaram o projeto:

- **WhatsApp primeiro.** A operação do dia a dia acontece onde a equipe já está. O painel serve para o que pede tela: revisão, histórico e configuração.
- **A IA interpreta; o domínio decide.** O modelo de linguagem só *propõe* (uma tarefa, uma despesa, um comando). Regras de negócio explícitas e tipadas decidem o que vale, o que vai para revisão humana e o que é recusado. Uma cotação nunca vira pagamento, e "pago" exige comprovante.
- **Automação silenciosa.** A Coxia só fala no grupo quando há algo relevante, uma ambiguidade ou um pedido direto.
- **Tudo auditável.** Cada lançamento guarda a mensagem de origem, o autor, o modelo e a versão do prompt.
- **Mobile-first.** O painel funciona inteiro no celular, em tema claro e escuro.

## Como funciona

```mermaid
flowchart LR
    WA[WhatsApp<br/>grupos e conversas] -->|webhook| API
    subgraph Backend
      API[api · NestJS<br/>REST, auth, webhooks] -->|fila| W[worker · NestJS + BullMQ<br/>mensagens, outbox, jobs]
      W -->|propostas tipadas| AI[ai · FastAPI<br/>transcrição e extração]
      API --- DB[(PostgreSQL)]
      W --- DB
      W --- S3[(Bucket S3<br/>mídia e comprovantes)]
    end
    AI --> LLM[OpenAI]
    W -->|avisos, briefing, respostas| WA
    WEB[Painel da equipe<br/>React] --> API
    RES[Workspace do residente<br/>React] --> API
    SITE[Site público<br/>Next.js] --> API
```

1. **Mensagem chega.** A API recebe o webhook do WhatsApp (Z-API), normaliza, descarta duplicatas, grava e enfileira, tudo em milissegundos.
2. **Worker processa.** Baixa a mídia (áudio, foto, PDF) para o bucket, roteia a mensagem (comando da administração, conversa de projeto, cartão de contato…) e chama o serviço de IA quando precisa.
3. **IA propõe.** O serviço FastAPI transcreve áudios e devolve **propostas estruturadas**, validadas por contrato (zod ⇄ Pydantic). Ele não acessa o banco.
4. **Domínio decide.** O pacote de domínio aplica a política: aceita, manda para revisão ou recusa. Conflitos de horário, saldo de horas e permissões são conferidos aqui.
5. **Coxia responde.** Notificações saem por um *outbox* transacional, com novas tentativas e *dead-letter*. Nada se perde e nada sai duas vezes.

## Funcionalidades

### Projetos: o grupo do WhatsApp vira workspace

Criar um grupo `PROJETO - Nome` com a Coxia (ou criar o projeto pelo painel, que monta o grupo sozinho) abre um workspace. Um **áudio de briefing** vira entregas, prazos, responsáveis e dúvidas em aberto. As mensagens seguintes viram **tarefas, decisões, cotações e despesas**, cada uma ligada à mensagem de origem e esperando aprovação na fila **"Para revisar"**. O projeto tem orçamento, entradas (patrocínio, bilheteria), documentos e encerramento com relatório.

![Projeto com tarefas, fila de revisão das sugestões da IA, briefing extraído do áudio, financeiro e documentos](apps/web/e2e/__screenshots__/desktop-1440-light/project-detail.png)

### Agenda de salas sem conflitos

Reservas avulsas e semanais (com horários diferentes por dia), horário de funcionamento, bloqueios e salas alugadas por mês. O **próprio banco impede sobreposição** (`EXCLUDE USING gist`), mesmo com pedidos simultâneos. Há visões de semana, mês, trimestre, semestre e ano, com uso por sala. Pelo WhatsApp, a administração pergunta a disponibilidade e reserva com uma frase ou um áudio. O responsável recebe o aviso na véspera.

<table>
  <tr>
    <td width="62%"><img src="apps/web/e2e/__screenshots__/desktop-1440-dark/agenda-month.png" alt="Agenda do mês em tema escuro, com cor e ícone por sala e uso no período" /></td>
    <td><img src="apps/web/e2e/__screenshots__/desktop-1440-light/booking-recurring.png" alt="Formulário de reserva semanal com dias, horário, responsável e valor" /></td>
  </tr>
</table>

### Financeiro da casa

Contas mensais e pontuais, com parcelas, multa por atraso, conta variável com estimativa, categorias de gasto e comprovantes (tipo conferido pelos bytes, o mesmo arquivo não vale para duas contas). Entradas previstas e recebidas: aluguel de sala, mensalidades de residentes, patrocínios, taxas de feirantes. Há visão do ano e de cada mês. A Coxia **avisa no WhatsApp** na véspera, no dia e no atraso, e entende "paguei a luz" com a foto do comprovante.

![Financeiro: próximas contas, resumo do mês e visão anual de entradas, saídas e saldo](apps/web/e2e/__screenshots__/desktop-1440-light/finance-overview.png)

### Residentes e contratos de horas

Artistas e coletivos residentes têm **contrato de horas por mês** numa sala, com mensalidade gerada automaticamente no Financeiro. Eles acessam um **workspace próprio**, onde veem o saldo de horas, reservam a sala dentro do saldo, fazem **check-in pelo QR code** da sala, recebem o convite `.ics` por e-mail e acompanham os pagamentos. A equipe acompanha a situação (regular, atenção, atrasado), ajusta o saldo e registra horas usadas sem reserva.

![Detalhe do residente com contratos, programação das salas, pagamentos e acesso ao workspace](apps/web/e2e/__screenshots__/desktop-1440-light/resident-detail.png)

### Eventos, público e site

Feiras e ocupações com feirantes (cada um com a taxa daquele evento, que vira entrada prevista), vendas do café e **QR code de check-in do público**: quem escaneia confirma presença e avalia o evento, sem login. O **site público** (Next.js com ISR e SEO) mostra as salas, gerado a partir do cadastro, e recebe **pedidos de orçamento**. Cada pedido vira contato, avisa a administração no WhatsApp e pode ser promovido a projeto com um clique.

![Evento com feirantes e taxas, café, público, check-ins e avaliações](apps/web/e2e/__screenshots__/desktop-1440-light/event-detail.png)

### Equipe, lembretes e briefing da manhã

Calendário da equipe com compromissos, reuniões e lembretes ("ligar para a Carla da iluminação"), com aviso no WhatsApp para quem participa. Toda manhã, quem está na lista recebe um **briefing** com as reservas, contas, compromissos e pendências de projeto do dia. Há também controle de presença da administração e perfis de acesso (dona, admin, equipe, leitura).

### Operação observável

Uma página de integração mostra a conexão do WhatsApp (com QR code para reconectar), mensagens com falha (reprocessar é seguro, nada é lançado duas vezes), envios que esgotaram as tentativas e **custo e latência da IA por operação**. A retenção apaga conteúdo antigo de mensagens e guarda os comprovantes.

![Página de integração: conexão, falhas, envios e uso da IA nas últimas 24 horas](apps/web/e2e/__screenshots__/desktop-1440-light/whatsapp.png)

### No celular

<table>
  <tr>
    <td align="center"><img src="apps/web/e2e/__screenshots__/mobile-390-light/projects.png" alt="Projetos no celular" width="240" /></td>
    <td align="center"><img src="apps/web/e2e/__screenshots__/mobile-390-dark/agenda-conflict.png" alt="Reserva com conflito de horário no celular, tema escuro" width="240" /></td>
    <td align="center"><img src="apps/web/e2e/__screenshots__/mobile-390-light/bill-details.png" alt="Detalhe de conta parcelada no celular" width="240" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Projetos em andamento</sub></td>
    <td align="center"><sub>Conflito explicado antes de reservar</sub></td>
    <td align="center"><sub>Conta parcelada com parcela atrasada</sub></td>
  </tr>
</table>

## Stack

| Camada | Tecnologias |
|---|---|
| **Backend** | Node.js, **NestJS 11**, TypeScript, **Prisma** + **PostgreSQL**, **Redis/BullMQ** (filas e jobs), zod |
| **Regras de negócio** | pacote `domain` em TypeScript puro, sem framework, compartilhado por API e worker e testável isoladamente; Luxon para fusos e recorrências |
| **IA** | **Python, FastAPI**, Pydantic, OpenAI (transcrição e extração estruturada), contratos espelhados do zod via JSON Schema, provedor determinístico para testes |
| **Frontend** | **React 19**, Vite, **Tailwind CSS v4**, TanStack Query, design system próprio com tokens claro/escuro, PWA |
| **Site público** | **Next.js** (standalone + ISR), SEO com Open Graph, sitemap e dados estruturados |
| **Integrações** | WhatsApp via Z-API, armazenamento S3 (MinIO em dev), e-mail com convite `.ics` |
| **Qualidade** | Vitest, **Playwright** (regressão visual em 2 tamanhos × 2 temas), pytest, Ruff, testes de integração com Postgres/Redis/MinIO reais |
| **Infra** | Monorepo **pnpm + Turborepo**, `uv` (Python), Docker Compose (dev e teste), **GitHub Actions**, Railway (infra como código) |

## Destaques de engenharia

- **Consistência garantida pelo banco.** Reservas sem sobreposição com `EXCLUDE USING gist`, `CHECK`s nas regras críticas e testes de concorrência com Postgres real: pagamentos simultâneos, conta quitada duas vezes, mesmo comprovante em duas contas.
- **Idempotência ponta a ponta.** O webhook deduplica por mensagem, a API aceita `Idempotency-Key`, os jobs podem rodar quantas vezes for (concessões de horas, mensalidades, séries) e uma mensagem reenviada não gera tarefa nem despesa duplicada.
- **Outbox transacional.** A notificação é gravada na mesma transação da mudança e enviada com `FOR UPDATE SKIP LOCKED`, backoff exponencial e *dead-letter*. Com o WhatsApp desconectado, a fila pausa sem gastar tentativas e retoma sozinha.
- **IA com guarda-corpos.** A IA recebe o estado estruturado do projeto, nunca o histórico inteiro. Ela devolve propostas tipadas e uma política explícita decide cada evento. Toda chamada é registrada com tokens, latência e falhas.
- **Contratos entre linguagens.** Os schemas zod viram JSON Schema, e o pytest confere que os modelos Pydantic batem. O CI falha se os contratos exportados estiverem desatualizados.
- **Testes golden.** Saídas aprovadas para o normalizador do WhatsApp, o briefing, as mensagens de projeto e as telas, que nunca se regravam sozinhas. Toda mudança passa por revisão do diff.
- **Segurança e privacidade.** JWT com papel conferido no banco a cada requisição (revogação imediata), limite de tentativas de login, arquivos em bucket privado com tipo conferido pelos bytes, retenção de dados configurável e log sem dados pessoais.
- **Datas difíceis, resolvidas uma vez.** Fusos, vencimento no dia 31 caindo no último dia do mês, ciclos de cobrança, recorrências e horário de funcionamento ficam em funções puras com testes dedicados.

## Qualidade em números

| | |
|---|---|
| Testes automatizados | **550+** (unitários, integração, golden e visuais) + pytest do serviço de IA |
| Modelo de dados | 55 tabelas, 40 migrations versionadas |
| Regressão visual | 55 telas × celular/desktop × claro/escuro (220 capturas), incluindo estados vazio, carregando e erro |
| CI (GitHub Actions) | build, typecheck, unitários, integração com serviços reais, lint/pytest do Python, Playwright e *smoke test* do Docker Compose completo |

## Estrutura

```text
apps/
  api/        NestJS: REST, webhooks, auth/RBAC, idempotência, auditoria
  worker/     NestJS + BullMQ: mensagens recebidas, outbox, jobs, reconciliação
  ai/         FastAPI: transcrição, extração estruturada, interpretação de comandos
  web/        React: painel da equipe
  resident/   React: workspace do residente
  site/       Next.js: site público, páginas das salas e orçamento
packages/
  domain/     regras de negócio (reservas, contas, projetos, contratos, briefing…)
  database/   schema Prisma, migrations e seed
  contracts/  schemas compartilhados API ↔ IA ↔ filas
  shared/     tempo, normalizador e provedores de WhatsApp
  ui/         componentes e tokens do design system
```

## Rodando localmente

Pré-requisitos: Node ≥ 20.17, pnpm 10, Docker, Python 3.12+ e [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env
pnpm install
docker compose up --build
# painel http://localhost:5173 · api http://localhost:3000 · ai http://localhost:8000
```

Sem chave da OpenAI, a IA responde a partir de fixtures determinísticas (`AI_PROVIDER=fixture`), e o WhatsApp tem um provedor *fake* que aceita payloads no formato da Z-API.

| Comando | O que roda |
|---|---|
| `pnpm test` | unitários e golden |
| `pnpm test:integration` | integração com Postgres, Redis e MinIO em containers isolados |
| `pnpm test:visual` | Playwright no container oficial (celular/desktop × claro/escuro) |
| `pnpm test:ai` | pytest do serviço de IA |

## Documentação

- [Desenvolvimento](docs/DESENVOLVIMENTO.md): arquitetura, ambiente local, testes golden e deploy
- [Entregas por etapa](docs/ENTREGAS.md): histórico detalhado do que foi entregue e onde está no código
- [Plano do MVP](docs/PLANO_MVP.md): visão de produto, escopo e decisões
- [Design system](docs/DESIGN_SYSTEM.md): identidade visual, tokens e componentes
- [Roteiro do piloto](docs/PILOTO.md)
