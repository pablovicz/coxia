# Coxia

> **A inteligência por trás da cena.** Assistente operacional WhatsApp-first para casas culturais.
> Projeto-piloto: **Coxia · by Casa Kaju**.

Planejamento completo em [docs/PLANO_MVP.md](docs/PLANO_MVP.md) · identidade visual em [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md).

## Estado atual — Etapas 1 a 4

O que falta é o piloto com a equipe e a instância real da Z-API: roteiro em [docs/PILOTO.md](docs/PILOTO.md).

### Salas e agenda (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Salas** (`/salas`): a administração cadastra nome, descrição, fotos (até 8, JPG/PNG/WebP até 5 MB), situação, cor, ícone e horário de funcionamento; a equipe consulta | `apps/web/src/features/rooms/rooms-page.tsx`, `room-form.tsx` |
| Situação da sala: **disponível** (recebe reservas), **não disponível** e **alugada mensal** (recusam reserva avulsa com o motivo, no painel e no WhatsApp; séries param de gerar datas e retomam ao voltar a disponível; reservas futuras não são canceladas, voltam para a administração decidir) | `packages/domain/src/spaces.ts` (`assertBookable`) |
| Fotos em bucket privado, servidas pela api a quem está logado; tipo conferido pelos bytes iniciais | `apps/api/src/domain/controllers.ts`, `apps/api/src/storage` |
| Agenda com visões **semana** (padrão), **mês**, **trimestre**, **semestre** e **ano**; cada sala com cor e ícone próprios, filtro que serve de legenda, uso por sala no período; a visão fica no endereço (`/agenda?visao=mes`) | `apps/web/src/features/rooms/agenda-page.tsx`, `calendar.ts` |

### Contatos e conexão do WhatsApp (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Contatos** (`/contatos`): quem está nos grupos do WhatsApp da casa, com busca por nome (sem acento) ou trecho do telefone, filtro por grupo, histórico de entrada/saída dos grupos, marca de quem é da equipe, nome e observações dados pela equipe; perfil leitura não vê (telefone é dado pessoal) | `apps/web/src/features/contacts`, `packages/domain/src/contacts.ts` |
| Contatos entram sozinhos: quem escreve (grupo ou conversa direta), avisos de participante adicionado/removido e a lista completa de participantes da Z-API (`group-metadata`, que traz os nomes) — na primeira mensagem do grupo, a cada aviso de entrada/saída e a cada 6 h (grupos com movimento nos últimos 90 dias); o número da própria Coxia fica de fora | `apps/worker/src/inbound/group-contacts.service.ts` |
| **Cartão de contato** enviado pela equipe (conversa direta ou grupo) vira contato: cada telefone do cartão (lista `phones` da Z-API ou, sem ela, o vCard), com o nome do cartão sem sobrescrever o nome dado pela equipe. Em conversa direta a Coxia confirma ("📇 Contato salvo: …"); em grupo, fica em silêncio. Cartão de quem não é da equipe é ignorado | `ContactService.saveFromCards`, `contactCardReply`, `extractContacts` no normalizador |
| WhatsApp desconectado: a página **WhatsApp** (`/whatsapp`) mostra o **QR code** (renovado a cada 15 s, até 3 vezes) e a opção de **código de pareamento** pelo número; fecha sozinha quando a sessão volta e retoma a fila. Só administração; pedidos auditados, sem cache | `apps/web/src/features/settings/whatsapp-connect.tsx`, `GET /whatsapp/qr-code`, `POST /whatsapp/phone-code` |

| Botão **Desconectar** na página WhatsApp (com confirmação): encerra a sessão na Z-API, pausa a fila na hora e mostra o QR code para conectar de novo | `POST /whatsapp/disconnect` |

### Contas e lembretes separados (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| **Contas** (`/contas`) só com o financeiro; valor sempre informado (obrigatório na conta fixa, estimado na variável) e edição de contas cadastradas | `apps/web/src/features/reminders/bills-page.tsx` |
| Conta variável com estimativa: entra no previsto do mês, mas o pagamento pede o valor real e o primeiro pagamento define o valor (não fica "parcial") | `BillingService.registerPayment` |
| **Lembretes** (`/lembretes`) em tela própria: geral, **ligar** ou **mandar mensagem** para alguém (contato dos Contatos ou nome/telefone digitados), repetição (todo dia, dias úteis, semanal, mensal) e destinatários da equipe; o aviso no WhatsApp traz o telefone (e o link wa.me na mensagem). A equipe também cria lembretes | `apps/web/src/features/reminders/reminder-form.tsx`, `packages/domain/src/reminders.ts` |
| Cada conta ativa aparece em Lembretes como **automático**: avisos na véspera e no dia do vencimento (e reavisos se atrasar), até ser paga — os mesmos avisos que as contas já disparavam, sem duplicar | `GET /reminders/automatic` |

### Financeiro: entradas e saídas (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Financeiro** (`/contas`): resumo do mês com entradas, saídas, saldo previsto e atrasadas; abas **Contas a pagar** e **Entradas** (`?aba=entradas`) | `apps/web/src/features/reminders/bills-page.tsx`, `apps/web/src/features/finance` |
| **Entradas** previstas e recebidas: de projeto (patrocínio, parcela, bilheteria — com data prevista de pagamento), aluguel avulso de sala ou outra; "Recebi" com valor e data reais (sem receber duas vezes); "atrasada" = prevista com data passada | `packages/domain/src/incomes.ts`, `/incomes` |
| **Aluguel mensal** das salas: a sala "alugada mensal" tem valor, dia de pagamento e inquilino; a entrada do mês (e do próximo) é gerada sozinha, ajustada quando o valor muda e cancelada se a sala deixa de ser alugada | `IncomeService.generateRentals`, `syncRentalsOfSpace` |
| Card **Entradas** na página do projeto (previsto × recebido) | `ProjectIncomesCard`, `GET /projects/:id/incomes` |

### Eventos: feirantes, café e check-in do público (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Eventos** (`/eventos`, por ano): feiras e ocupações com data (um ou mais dias), horários e descrição; a administração cadastra, edita, cancela e exclui (excluir só sem nada recebido); a equipe consulta. No celular, pelo botão no topo de Projetos | `apps/web/src/features/events`, `packages/domain/src/house-events.ts` (`HouseEventService`), `/house-events` |
| **Feirantes** são contatos (existente ou novo com nome e WhatsApp, que ganha o tipo "Feirantes") e podem estar em vários eventos; cada um tem a **taxa daquele evento**, nome da banca e o que vende. A taxa vira uma **entrada prevista** (`event_vendor_fee`) na data do evento: "Recebi" pela tela do evento ou de entradas; taxa recebida não muda e o feirante não sai; tirar o feirante ou cancelar o evento cancela as taxas previstas | `HouseEventService.addVendor`, `updateVendor`, `removeVendor` |
| **Café da Caju**: total vendido no evento, lançado como **entrada recebida** (`event_cafe`) no último dia; zero apaga. Taxas e café entram no saldo do Financeiro; entradas de evento só mudam pela tela do evento | `HouseEventService.setCafeSales`, `IncomeService.update` |
| **Público** informado pela equipe (histórico), ao lado do número de check-ins | `PUT /house-events/:id/audience` |
| **QR code de check-in** (imprimir, baixar ou copiar o link): abre `casakaju.com/eventos/<código>` sem login, com os feirantes (sem telefone nem valores) e o "Você esteve aqui?": nota de 1 a 5 para o evento, nome e comentário opcionais. Aberto de um dia antes até 7 dias depois do fim; honeypot e limite por IP. A equipe vê a média, a distribuição e os comentários (leitura não vê nomes) | `apps/site/app/eventos/[code]`, `PublicHouseEventsController`, `event-qr-dialog.tsx` |

### Presença da administração (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Presença** (`/presenca`, só owner e admin; no celular, pelo atalho em Configurações): como um ponto, cada pessoa marca os períodos em que esteve na Kaju (**manhã**, **tarde**, **noite**), hoje ou até 7 dias atrás (dia futuro, não); tocar de novo desmarca; repetir não duplica | `apps/web/src/features/attendance`, `packages/domain/src/attendance.ts` (`AttendanceService`), `PUT /attendance` |
| Mês com toda a administração: dias e períodos de cada pessoa (totais) e, por dia, quem esteve em cada período | `GET /attendance?month=YYYY-MM` |

### Reservas, residentes e equipe (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Reserva: sala, atividade, **recorrente?** (não: data, horário e duração; sim: dias da semana em botões, horário, duração, repetir até), **responsável obrigatório** (contato ou cadastro na hora, que vira contato) e **valor da hora** (o da sala, editável para desconto pontual; a reserva guarda o valor) | `apps/web/src/features/rooms/booking-form.tsx`, `BookingService.create` |
| A api também aceita semanal com horário diferente por dia (`weekly.slots`): uma série por horário, no mesmo grupo; cancelar "todos os dias" encerra o grupo | `planWeekly`, `cancelSeries({ wholeGroup })` |
| Pelo WhatsApp: telefone escrito na mensagem; senão o contato com esse nome; sem nome, quem pediu; sem telefone, a Coxia pergunta | `CommandService.bookingPerson`, `phoneInText` |
| Contato com reserva recorrente vira **Residente** (selo e filtro em Contatos); **nome e foto do WhatsApp** lidos a cada 15 min (novos primeiro, renovados a cada 3 dias) | `ContactKind`, `MaintenanceService.refreshContactProfiles` |
| **Equipe** em Configurações (administração): cadastrar com senha inicial, papel, coordena projetos, briefing e **WhatsApp** de cada pessoa (identifica no WhatsApp); cada um edita o próprio telefone em "Sua conta" | `apps/api/src/organization`, `apps/web/src/features/settings/team-panel.tsx` |
| Telefones digitados no painel ganham o 55 (mesmo formato do WhatsApp), para não duplicar contatos | `normalizeBrPhone` |

### Contas: tipo e categorias (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| **Tipo** da conta: **Mensal** (dia de vencimento, valor fixo e **multa por atraso** opcional, somada ao valor sugerido no pagamento e citada no aviso de atraso) ou **Outros** (lançamento pontual numa data, valor fixo ou variável; a ocorrência nasce na hora, mesmo meses à frente) | `BillingService.createBill`, `bills-page.tsx` |
| **Categorias de gasto** cadastráveis com ícone e cor (iniciais: Casa, Estoque, Manutenção), selo em cada conta e quadro "Por categoria" do mês | `packages/domain/src/expense-categories.ts`, `apps/web/src/features/finance/expense-categories.tsx` |
| **Parcelas** na conta mensal (opcional): número de parcelas e mês da primeira; gera uma conta por mês até a última ("Parcela 3/10" na lista, no calendário e nos avisos). Reduzir as parcelas cancela as já geradas que sobraram e não foram pagas | `installmentsEnd`, `installmentOf`, `BillingService.updateBill` |
| **Pagar para** e **Como pagar** (PIX, conta, código de barras…) em qualquer conta: aparecem na lista, no pagamento e no calendário; os avisos do WhatsApp citam para quem pagar e, na véspera e no dia, como pagar | `billLabel`, `planNotifications` |
| **Financeiro em duas camadas**: `/contas` é a visão unificada do ano (entradas, saídas e saldo mês a mês, mês atual em destaque, próximas contas no topo); cada mês tem página própria `/contas/AAAA-MM`, com navegação entre meses | `apps/web/src/features/finance/finance-overview.tsx`, `GET /finance/overview`, `FinanceService.year` |
| **Próximas contas**: em aberto nos próximos 10 dias, com as atrasadas primeiro | `GET /bills/upcoming`, `BillingService.upcoming` |
| No mês: visão **Lista, Mês ou Semana** (calendário das contas pela data de vencimento) e **filtro por categoria** | `apps/web/src/features/finance/bills-views.tsx` |
| **Detalhe da conta** (clique em qualquer conta): total pago, saldo devedor (inclui parcelas ainda não geradas), parcelas restantes, parcelas atrasadas com mês e valor, configuração, quem cadastrou e quando (pela auditoria), histórico mês a mês; Pagar e Editar | `GET /bills/:id/details`, `BillingService.details` |
| **Comprovante no pagamento** (foto JPG/PNG/WebP ou PDF, até 10 MB, tipo conferido pelos bytes): pelo modal **Adicionar pagamento** (escolhe a conta em aberto) ou pelo detalhe da conta (**Adicionar comprovante**); sem valor, quita o restante (com multa, se atrasada) e a conta fica paga. Conta já paga sem arquivo: **Anexar comprovante**. O mesmo arquivo não vale para duas contas; o comprovante abre pelo histórico da conta | `POST /bills/occurrences/:id/payments/with-proof`, `GET /bills/payments/:id/proof`, `BillingService.attachProof` |
| **Excluir conta** (administração), com confirmação que mostra os pagamentos que saem junto: apaga parcelas, pagamentos e comprovantes enviados pelo painel (também do bucket) e cancela os avisos agendados. "Suspender" continua sendo o caminho para guardar o histórico | `DELETE /bills/:id`, `BillingService.deleteBill` |
| **Meio de pagamento** na conta (Boleto, PIX ou Cartão de crédito), junto de "Como pagar"; aparece na lista, no pagamento, no detalhe, no calendário e no aviso ("Como pagar: PIX · chave…") | `howToPay`, `PaymentMethod` |
| O antigo campo "categoria" (aluguel, energia…) virou interno: é deduzido do nome e só serve para o WhatsApp entender "paguei a luz" | `inferUtility` |

### Projeto criado pelo painel (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| **Novo projeto** (nome obrigatório; objetivo, orçamento e check-in opcionais). O título fica sem o prefixo, mesmo que digitem "PROJETO - XPO"; nome repetido em andamento é recusado | `ProjectService.createFromWeb`, `features/projects/new-project-dialog.tsx` |
| A Coxia cria o grupo **"PROJETO - Nome"** (prefixo da organização) com ela e **todas as administradoras** com telefone (dona e admins), liga ao projeto e manda as boas-vindas; quem está sem telefone aparece no formulário | `POST /projects`, Z-API `create-group`, `ProjectService.adminPhones`, `linkCreatedGroup` |
| WhatsApp desconectado (ou falha na Z-API): o projeto é criado e a página dele mostra **"Criar no WhatsApp"** para tentar de novo | `POST /projects/:id/whatsapp-group` |
| **Documentos do projeto** de três tipos (documento, **croqui**, **comprovante**): PDF, foto ou Word/Excel/PowerPoint até 20 MB, tipo conferido pelos bytes. Anexados na criação, em **Editar projeto** ou no quadro "Documentos" (filtro por tipo, abrir, remover) | `project_documents`, `/projects/:id/documents`, `features/projects/project-documents.tsx` |
| **Editar projeto**: nome, objetivo, orçamento, data de início, check-in e mais documentos | `EditProjectDialog`, `PATCH /projects/:id` |
| **Abas em Projetos**: Em andamento, **Aguardando** (data de início no futuro, com "Começa em dd/mm/aaaa") e Encerrados; a aba fica na URL (`?aba=`) | `projects.starts_on`, `projects-page.tsx` |
| **Excluir projeto** (administração), com confirmação: saem tarefas, decisões, despesas, relatório e documentos (também do bucket); compromissos, lembretes e entradas ficam sem o vínculo. O grupo do WhatsApp continua, mas não vira projeto de novo sozinho | `DELETE /projects/:id`, `whatsapp_groups.activation_blocked_at` |

### Site público casakaju.com e orçamentos (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| **Site da Casa Kaju** (`apps/site`, Next.js standalone com ISR: páginas pré-geradas e regeradas a cada 5 min). Home com a marca, serviços, **Nossos espaços**, sócias, cursos e design cênico; página **/orcamento**. SEO: metadados e Open Graph por página, `sitemap.xml` (com as salas), `robots.txt`, dados estruturados (LocalBusiness e Place), canonical, `www` → `casakaju.com`; fontes servidas pelo próprio site; imagens WebP e fotos das salas otimizadas pelo Next (AVIF/WebP no tamanho certo) | `apps/site` |
| **Salas no site**: cada sala ativa com **"Mostrar no site"** (padrão: sim; no cadastro da sala) aparece em "Nossos espaços" e ganha a página **/espacos/[sala]** com galeria de fotos, descrição, capacidade e o formulário de orçamento daquele espaço. Sem preços, inquilino nem situação interna; sala nova aparece em até 5 min | `GET /public/spaces`, `/public/spaces/:slug`, `/public/spaces/:slug/photos/:id`, `spaces.show_on_site` |
| **Formulário de orçamento**: nome, e-mail, WhatsApp, segmento, serviços (design cênico, aluguel de espaço, cursos), descrição e prazo. Os círculos de espaços e os cursos abrem o formulário com o serviço já marcado (`?servico=&interesse=`). Validação no site e na api; campo-armadilha para robôs; limite de 5 envios por IP em 10 min; envio repetido em 10 min não duplica | `components/quote-form.tsx`, `POST /public/quote-requests` |
| Cada pedido vira **orçamento** na Coxia, quem pediu vira **contato** (pelo WhatsApp, sem trocar o nome dado pela equipe) e as **administradoras recebem o aviso no WhatsApp** | `QuoteRequestService.submit`, `quote_requests` |
| **Orçamentos** no painel: abas Novos, Em conversa, Aprovados, Arquivados; detalhe com contato, espaço (quando veio da página de uma sala), "Responder no WhatsApp", e-mail e anotações | `/orcamentos`, `features/quotes`, `quote_requests.space_id` |
| **Promover a projeto**: abre o "Novo projeto" com nome e objetivo vindos do orçamento (descrição, cliente, segmento, serviços e prazo); ao criar, o orçamento fica "Aprovado" e ligado ao projeto, que mostra o cartão **Cliente**. "Aprovado" só por esse caminho; excluir o projeto devolve o orçamento para "Em conversa" | `POST /projects` com `quoteRequestId`, `projectDraftFromQuote`, `linkProject` |

### Residentes, contatos e equipe (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Residentes** (`/residentes`): nome, descrição (para a futura landing page), foto (enviada ou a do WhatsApp), WhatsApp, Instagram, e-mail, contrato (PDF ou foto), status ativo/desabilitado e dia de pagamento; filtro por status | `packages/domain/src/residents.ts`, `apps/web/src/features/residents`, `/residents` |
| **Situação** calculada pelos pagamentos: atrasado (entrada vencida), atenção (vence em até 5 dias), regular (pagou e nada vencido), pendente (nenhum pagamento) | `residentSituation` |
| **Detalhe do residente**: locações (cada sala) com a programação (dias, horários, desde/até, valor da hora) das reservas semanais; pagamentos mês a mês; entrada (primeiro mês pago); dias de pagamento (combinado e os de fato); contrato; "Registrar pagamento" | `ResidentService.details` |
| Pagamentos do residente são as **entradas** ligadas a ele (campo "Residente" no formulário de entrada). Reserva semanal para um contato cria o cadastro de residente; quem já era residente foi migrado | `incomes.contact_id`, `ensureResident` |
| **Novo contato** à mão (nome, WhatsApp, observações); número já cadastrado avisa | `POST /contacts` |
| **Foto de avatar** de cada pessoa da equipe (Configurações → Sua conta), no menu e na lista da equipe | `POST/DELETE /organization/me/avatar`, `components/user-avatar.tsx` |

### Calendário (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| Tela **Calendário** (`/calendario`): só compromissos e lembretes, visão **semana** ou **mês**; filtros Tudo, Compromissos, **Reuniões**, Lembretes, **Só os meus** (compromissos de que a pessoa participa e lembretes que ela recebe) e **Projeto**. No celular ocupa o lugar de Lembretes na barra inferior | `TeamCalendarPage` com `mode="calendario"` |
| **Projeto** (busca por nome) em compromissos e lembretes: aparece no calendário e no detalhe, com link para o projeto; projeto de outra organização é recusado | `appointments.project_id`, `reminders.project_id`, `features/projects/project-picker.tsx` |

### Calendário da equipe: compromissos, lembretes e contas (pós-Etapa 4)

| Entregue | Onde |
|---|---|
| **Lembretes** (`/lembretes`) virou um calendário próprio, separado da agenda das salas, com as mesmas visões (semana, mês, trimestre, semestre, ano), filtro por tipo (Compromissos, Lembretes, Contas) e "só os meus" | `apps/web/src/features/calendar/team-calendar-page.tsx`, `GET /calendar` |
| **Compromissos** (reunião, visita, evento, outro): data, início e fim, local, observações; vai **toda a equipe** ou só quem for marcado (pode ser uma pessoa), mais **contatos** e **pessoas de fora** (nome e telefone). Editar e cancelar | `packages/domain/src/appointments.ts`, `appointment-form.tsx`, `/appointments` |
| Aviso pelo WhatsApp para quem da equipe vai (15 min a 1 dia antes, ou sem aviso; mudou o horário, novo aviso) e seção "Compromissos de hoje" no briefing da manhã. Contatos e pessoas de fora não recebem mensagem automática | `planNotifications` (`appointment_before`), `composeMorningBriefing` |
| **Lembretes** gerais ("Enviar o dossiê para a XPO") e de ligar/mandar mensagem aparecem no dia e hora; os recorrentes, em cada dia em que disparam | `CalendarService.range` |
| **Contas** entram sozinhas no dia do vencimento, com valor em aberto e situação | `CalendarService.range` |

Os avisos de participante (`GROUP_PARTICIPANT_*`) ainda não foram confirmados com payload real da Z-API: a sincronização pela lista de participantes cobre o que eles não trouxerem.

As séries semanais são geradas até 182 dias à frente: nas visões de semestre e ano, as datas além disso aparecem quando o job diário as materializa.

### Etapa 4 — estabilização

| Entregue | Onde |
|---|---|
| Testes de concorrência com Postgres real; corrigidos: pagamentos simultâneos que se sobrescreviam, conta quitada várias vezes, mesmo comprovante em duas contas, revisões/encerramento duplicados | `packages/domain/test/concurrency.int.test.ts` |
| Outbox pausa com o WhatsApp desconectado (sem gastar tentativas) e retoma sozinho; quedas e retornos auditados | `apps/worker/src/maintenance` |
| Toda chamada à IA registrada (sucesso e falha, tokens, latência); mensagens presas em `processing` voltam à fila | `packages/domain/src/ai-tracking.ts` |
| Página **WhatsApp** (`/whatsapp`, só administração, no menu e com atalho em Configurações): conexão, filas, atraso, envios, IA por operação, reprocessar falhas e dead-letter | `apps/api/src/ops`, `apps/web/src/features/settings` |
| Retenção diária: apaga texto, payload, transcrição e mídia antigos; guarda comprovantes | `MaintenanceService.applyRetention` |
| Segurança: papel conferido no banco a cada requisição (revogação imediata), limite de tentativas de login, overrides de dependências vulneráveis | `apps/api/src/auth` |
| Celular: alvos de toque ≥ 44px verificados por teste, acesso a Configurações/Sair no cabeçalho | `apps/web` |

Auditoria de dependências: `pnpm audit --prod` deixa um alerta aceito, `deepmerge-ts` (só no CLI do Prisma, que lê a configuração do próprio projeto; a correção é uma versão major incompatível). `pip-audit` do serviço de IA: sem alertas.

### Etapa 3 — projetos com IA (grupo do WhatsApp = workspace)

| Entregue | Onde |
|---|---|
| Ativação do workspace na primeira mensagem de quem coordena projetos, idempotente pelo ID do grupo (nunca pelo nome); aviso de privacidade e retenção no grupo; renomear o grupo preserva o projeto | `packages/domain/src/projects.ts`, `workspace.ts` |
| Briefing em áudio (ou "Briefing: …"): transcrição → briefing estruturado → tarefas propostas + confirmação no grupo | `workspace.ts`, `apps/worker` |
| Eventos extraídos pela IA e aplicados por **política explícita** (`decideEvent`): compromisso vira tarefa, sugestão vai para revisão, cotação nunca é pagamento, `paid` exige comprovante; "terminei X" conclui a tarefa | `projects.ts` |
| Sem duplicação: fingerprint por mensagem, comprovante único por organização (também contra contas mensais), pagamento casa com a despesa já lançada | `workspace.ts`, migration `etapa3_projects` |
| Encerramento: só quem coordena, prévia de pendências, "SIM" do mesmo participante, relatório salvo; expira em 30 min | `workspace.ts`, `ProjectService` |
| Check-in diário opcional no grupo (só com tarefa atrasada/vencendo) e pendências de projeto no briefing matinal | `notifications.ts`, `briefing.ts` |
| REST de projetos (revisão de tarefas, lançamentos e sugestões; encerramento) e painel com fila de revisão e evidência da mensagem de origem | `apps/api/src/domain`, `apps/web/src/features/projects` |

Cada evento grava mensagem de origem, autor, modelo, versão de prompt/parser e status de revisão; a IA recebe o **estado estruturado** do projeto e as últimas mensagens, nunca o histórico inteiro.

### Etapa 2 — agenda, contas, lembretes e briefing

| Entregue | Onde |
|---|---|
| Regras de negócio compartilhadas por api e worker (sem NestJS, testáveis isoladamente) | `packages/domain` |
| Reservas avulsas e semanais, horário de funcionamento, bloqueios, conflitos relatados por data, alterar/cancelar uma data ou a série | `packages/domain/src/bookings.ts` |
| Contas mensais: competência sem duplicidade, dia 31 → último dia, pagamento parcial/antecipado, comprovante duplicado, mudança de vencimento/valor, suspensão | `packages/domain/src/bills.ts` |
| Briefing matinal (texto gerado do estado estruturado), avisos D-1/no dia/atrasada com reaviso configurável, véspera e 1h antes da reserva, lembretes | `briefing.ts`, `notifications.ts` |
| Comandos de administradoras pelo WhatsApp (texto ou áudio): disponibilidade, reservar, cancelar com confirmação SIM, pagar conta com comprovante, resumo | `packages/domain/src/commands.ts`, `apps/worker` |
| REST: salas, reservas, disponibilidade, contas, pagamentos, lembretes, visão geral | `apps/api/src/domain` |
| Painel: agenda das salas, formulário com conflitos, contas do mês, pagamento, cadastro de contas e lembretes | `apps/web/src/features` |

Política anti-spam: quem recebe o briefing matinal vê nele as contas e reservas do dia; avisos avulsos vão só para os demais destinatários. Nada diário sai antes do horário do briefing.

### Etapa 1 — fundação

| Entregue | Onde |
|---|---|
| Monorepo pnpm + Turborepo, `uv` para Python | raiz, `apps/ai` |
| Modelo de dados completo do MVP + migrations com `EXCLUDE USING gist` (reservas sem sobreposição) e CHECKs | `packages/database` |
| Webhook Z-API: segredo na URL, normalização, deduplicação, persistência, fila | `apps/api/src/whatsapp` |
| `WhatsappProvider` (Z-API + fake) | `packages/shared/src/whatsapp` |
| Auth JWT + RBAC (`owner/admin/staff/viewer`), idempotência por `Idempotency-Key`, auditoria | `apps/api` |
| Worker: mídia → bucket (sha256), roteamento de mensagens, outbox com retries/dead-letter, reconciliação, checagem de conexão | `apps/worker` |
| Contratos API↔IA (zod ⇄ Pydantic + JSON Schema) e FastAPI com provedor determinístico e OpenAI | `packages/contracts`, `apps/ai` |
| SPA React com tokens, light/dark/system, navegação mobile/desktop | `apps/web` |
| Docker Compose (dev com hot reload) e compose de teste isolado | `docker-compose*.yml` |
| Railway IaC e CI | `.railway/railway.ts`, `.github/workflows/ci.yml` |

Comandos e projetos usam a IA real só com `AI_PROVIDER=openai`; com `fixture` (padrão local) as respostas vêm de `tests/fixtures/ai`. A **Etapa 0** (validação com instância Z-API real) continua pendente: as fixtures em `tests/fixtures/zapi` foram montadas a partir da documentação e estão marcadas em `manifest.json` para substituição por payloads reais.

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

Infraestrutura declarada em [.railway/railway.ts](.railway/railway.ts): `api`, `worker`, `ai`, `web` (painel, coxia.casakaju.com), `site` (público, casakaju.com), PostgreSQL, Redis e bucket.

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
