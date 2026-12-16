import { expect, type Locator, type Page, test } from '@playwright/test';

/**
 * Golden visual + interação. A API é simulada (http://api.mock) para resultados determinísticos;
 * o relógio é fixado em sexta, 06/11/2026, 09:00 em São Paulo.
 */
const NOW = new Date('2026-11-06T12:00:00Z');

const SESSION = {
  user: { id: 'u1', memberId: 'mb1', name: 'Ana Admin', email: 'ana@casakaju.test', phone: '5511900001111', role: 'owner' },
  organization: { id: 'o1', name: 'Casa Kaju', timezone: 'America/Sao_Paulo' },
};
const rules = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: '08:00', closesAt: '22:00' }));
const room = (id: string, name: string, color: string, icon: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  slug: id,
  aliases: [],
  capacity: null,
  description: null,
  status: 'available',
  color,
  icon,
  sortOrder: Number(id.slice(1)),
  hourlyRateCents: null as number | null,
  periodRateCents: null as number | null,
  rentAmountCents: null as number | null,
  rentDueDay: null as number | null,
  tenantName: null as string | null,
  availabilityRules: rules,
  photos: [] as Array<{ id: string; contentType: string; sortOrder: number }>,
  ...extra,
});
const SPACES = [
  room('s1', 'Sala Grande', 'floresta', 'palco', {
    hourlyRateCents: 12000,
    description: 'Palco de 6 m, 80 lugares, som e luz. Ideal para ensaios abertos e apresentações.',
    photos: [
      { id: 'ph1', contentType: 'image/svg+xml', sortOrder: 0 },
      { id: 'ph2', contentType: 'image/svg+xml', sortOrder: 1 },
    ],
  }),
  room('s2', 'Sala Média', 'terracota', 'musica', { hourlyRateCents: 8000, description: 'Piso de madeira e espelho. Boa para dança, oficinas e reuniões.' }),
  room('s3', 'Sala Pequena', 'azul', 'poltrona', {
    availabilityRules: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: '09:00', closesAt: '18:00' })),
  }),
  room('s4', 'Ateliê do Jardim', 'petroleo', 'jardim', {
    status: 'monthly_rental',
    rentAmountCents: 180000,
    rentDueDay: 10,
    tenantName: 'Coletivo Barro',
    description: 'Alugado para o Coletivo Barro até março de 2027.',
  }),
];

/** "Foto" determinística para os goldens (o bucket real só aceita JPG/PNG/WebP). */
const PHOTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7c879"/><stop offset="1" stop-color="#d86e4b"/></linearGradient></defs>
<rect width="640" height="360" fill="url(#g)"/><rect y="250" width="640" height="110" fill="#4f3436" opacity=".85"/>
<rect x="80" y="60" width="480" height="190" fill="#263b30" opacity=".25"/><circle cx="320" cy="150" r="46" fill="#fffdf8" opacity=".6"/></svg>`;

const occ = (id: string, space: number, day: string, start: string, end: string, title: string | null, who: string | null, weekly = false) => ({
  id,
  bookingId: `b-${id}`,
  spaceId: SPACES[space]!.id,
  startAt: `2026-11-${day}T${start}:00-03:00`,
  endAt: `2026-11-${day}T${end}:00-03:00`,
  status: 'confirmed',
  isException: false,
  booking: { id: `b-${id}`, title, responsibleName: who, responsiblePhone: null, notes: null, recurrenceRule: weekly ? 'FREQ=WEEKLY;BYDAY=TU' : null },
  space: { id: SPACES[space]!.id, name: SPACES[space]!.name, color: SPACES[space]!.color, icon: SPACES[space]!.icon },
});

/** Reserva em qualquer data (visões de mês, trimestre e ano). */
const occOn = (id: string, space: number, date: string, start: string, end: string, title: string) => ({
  ...occ(id, space, '01', start, end, title, null),
  startAt: `${date}T${start}:00-03:00`,
  endAt: `${date}T${end}:00-03:00`,
});

const BOOKINGS = [
  occ('o1', 0, '02', '09:00', '11:00', 'Ensaio', 'Micaela'),
  occ('o2', 1, '03', '14:00', '17:00', 'Oficina de cerâmica', 'Bruno'),
  occ('o3', 2, '03', '19:00', '21:00', 'Dança', null, true),
  occ('o4', 0, '06', '09:00', '12:00', 'Ensaio geral', 'Micaela'),
  occ('o5', 2, '06', '14:00', '15:30', 'Reunião de produção', 'Ana'),
  occ('o6', 1, '06', '19:00', '21:30', 'Teatro', 'Coletivo Lume', true),
  occ('o7', 2, '07', '10:00', '13:00', 'Ateliê', null),
  occOn('o8', 0, '2026-11-12', '19:00', '22:00', 'Estreia'),
  occOn('o9', 1, '2026-11-12', '14:00', '16:00', 'Oficina de máscaras'),
  occOn('o10', 2, '2026-11-12', '10:00', '11:00', 'Reunião'),
  occOn('o11', 1, '2026-11-12', '17:00', '18:00', 'Aula de voz'),
  occOn('o12', 1, '2026-11-18', '09:00', '12:00', 'Oficina de cerâmica'),
  occOn('o13', 0, '2026-11-25', '19:00', '21:00', 'Leitura dramática'),
  occOn('o14', 0, '2026-10-15', '19:00', '21:00', 'Ensaio'),
  occOn('o15', 2, '2026-10-22', '10:00', '12:00', 'Reunião de produção'),
  occOn('o16', 1, '2026-12-05', '14:00', '18:00', 'Mostra de fim de ano'),
  occOn('o17', 0, '2026-12-12', '19:00', '22:00', 'Festa da Casa'),
];
const today = BOOKINGS.filter((b) => b.startAt.startsWith('2026-11-06'));

const CAT_CASA = { id: 'ec1', name: 'Casa', icon: 'casa', color: 'floresta' };
const CAT_ESTOQUE = { id: 'ec2', name: 'Estoque', icon: 'estoque', color: 'mostarda' };
const CAT_MANUT = { id: 'ec3', name: 'Manutenção', icon: 'manutencao', color: 'terracota' };
const EXPENSE_CATEGORIES = [CAT_CASA, CAT_ESTOQUE, CAT_MANUT].map((c, i) => ({ ...c, sortOrder: i + 1, active: true }));

const bill = (id: string, name: string, due: string, expected: number | null, paid: number, status: string) => ({
  id,
  competence: '2026-11',
  dueDate: `2026-11-${due}T00:00:00.000Z`,
  expectedAmountCents: expected,
  paidAmountCents: paid,
  status,
  paidAt: null,
  recurringBill: {
    id: `rb-${id}`,
    name,
    kind: 'monthly',
    category: 'outros',
    isVariableAmount: expected === null,
    lateFeeCents: name === 'Água' ? 1500 : null,
    expenseCategory: CAT_CASA,
  },
  payments: [],
});
const ONE_OFF = {
  ...bill('c6', 'Compra de copos', '18', 45000, 0, 'pending'),
  recurringBill: { id: 'rb-c6', name: 'Compra de copos', kind: 'one_time', category: 'outros', isVariableAmount: false, lateFeeCents: null, expenseCategory: CAT_ESTOQUE },
};

const PARCELADA = {
  ...bill('c7', 'Equipamento de som', '12', 50000, 0, 'pending'),
  recurringBill: {
    id: 'rb-c7',
    name: 'Equipamento de som',
    kind: 'monthly',
    category: 'outros',
    isVariableAmount: false,
    lateFeeCents: null,
    installments: 10,
    startsOn: '2026-09-01T00:00:00.000Z',
    payeeName: 'Loja do Som',
    paymentDetails: 'PIX 11.222.333/0001-44',
    expenseCategory: CAT_MANUT,
  },
};
const BILLS = [
  bill('c1', 'Aluguel', '05', 250000, 250000, 'paid'),
  bill('c2', 'Energia elétrica', '07', null, 0, 'pending'),
  bill('c3', 'Água', '04', 9000, 3000, 'overdue'),
  bill('c4', 'Internet', '20', 14990, 0, 'pending'),
  bill('c5', 'Telefone', '30', 9900, 0, 'pending'),
];
const QUOTES = [
  { id: 'q1', contactId: 'ct9', name: 'Marina Lopes', email: 'marina@exemplo.com', phone: '5541988887777', segment: 'theater', services: ['costume', 'props'], description: 'Figurino e adereços para 6 atores. Estreia em dezembro, no Guairinha.', neededBy: '2026-12-20', status: 'new', notes: null, source: 'site', projectId: null, project: null, space: null, projectDraft: { title: 'Figurino - Marina Lopes', objective: 'Figurino e adereços para 6 atores. Estreia em dezembro, no Guairinha.\n\nCliente: Marina Lopes · Segmento: Teatro · Serviços: Figurino, Adereços · Para quando: 20/12/2026' }, createdAt: '2026-11-06T13:20:00Z', updatedAt: '2026-11-06T13:20:00Z' },
  { id: 'q2', contactId: 'ct10', name: 'Estúdio Lume', email: 'contato@lume.co', phone: '5541977776666', segment: 'audiovisual', services: ['space_rental'], description: 'Diária do estúdio fotográfico para um ensaio de moda.', neededBy: null, status: 'new', notes: null, source: 'site', projectId: null, project: null, space: { id: 's2', name: 'Estúdio Fotográfico', slug: 'estudio-fotografico' }, projectDraft: { title: 'Estúdio Fotográfico - Estúdio Lume', objective: 'Diária do estúdio fotográfico.' }, createdAt: '2026-11-05T18:00:00Z', updatedAt: '2026-11-05T18:00:00Z' },
  { id: 'q3', contactId: null, name: 'Pedro Alves', email: 'pedro@exemplo.com', phone: '5541966665555', segment: 'private_event', services: ['set_design'], description: 'Cenografia para festa de 15 anos.', neededBy: '2027-02-10', status: 'contacted', notes: 'Orçamento enviado em 04/11', source: 'site', projectId: null, project: null, space: null, projectDraft: { title: 'Cenografia - Pedro Alves', objective: 'Cenografia para festa de 15 anos.' }, createdAt: '2026-11-01T12:00:00Z', updatedAt: '2026-11-04T12:00:00Z' },
  { id: 'q4', contactId: null, name: 'Cia. Ventania', email: 'cia@ventania.art', phone: '5541955554444', segment: 'theater', services: ['set_design', 'lighting'], description: 'Cenário e luz para o espetáculo Ventania.', neededBy: null, status: 'approved', notes: null, source: 'site', projectId: 'p1', project: { id: 'p1', title: 'XPO' }, space: null, projectDraft: { title: 'Cenografia - Cia. Ventania', objective: 'Cenário e luz.' }, createdAt: '2026-10-20T12:00:00Z', updatedAt: '2026-10-25T12:00:00Z' },
];

/** Detalhe (GET /bills/:id/details) montado a partir das ocorrências simuladas. */
function billDetails(billId: string) {
  const occ = [...BILLS, ONE_OFF, PARCELADA].find((o) => o.recurringBill.id === billId);
  if (!occ) {
    // Conta cadastrada sem ocorrência simulada: detalhe com um pagamento registrado.
    const rb = RECURRING.find((b) => b.id === billId)!;
    return {
      bill: { ...rb, overdueReminderEveryDays: 3, endsOn: null, createdAt: '2026-09-01T13:00:00.000Z' },
      createdAt: '2026-09-01T13:00:00.000Z',
      createdBy: { name: 'Ana Admin', channel: 'web' },
      paidCents: rb.estimatedAmountCents ?? 0,
      outstandingCents: 0,
      installments: null,
      overdue: [],
      overdueCents: 0,
      occurrences: [
        { id: `${billId}-10`, competence: '2026-10', dueDate: '2026-10-05', status: 'paid', expectedAmountCents: rb.estimatedAmountCents, paidAmountCents: rb.estimatedAmountCents ?? 0, paidAt: '2026-10-05T15:00:00.000Z', installment: null, proofs: 1, payments: [{ id: `pay-${billId}`, amountCents: rb.estimatedAmountCents, paidOn: '2026-10-05', hasProof: true }] },
      ],
    };
  }
  const rb = occ.recurringBill as Record<string, unknown>;
  const parcelada = billId === 'rb-c7';
  const row = (id: string, competence: string, status: string, paid: number, n: number | null) => ({
    id,
    competence,
    dueDate: `${competence}-12`,
    status,
    expectedAmountCents: 50000,
    paidAmountCents: paid,
    paidAt: paid ? `${competence}-12T15:00:00.000Z` : null,
    installment: n ? { number: n, total: 10 } : null,
    proofs: paid ? 1 : 0,
    payments: paid ? [{ id: `pay-${id}`, amountCents: paid, paidOn: `${competence}-12`, hasProof: true }] : [],
  });
  const open = occ.expectedAmountCents === null ? null : occ.expectedAmountCents - occ.paidAmountCents;
  return {
    bill: {
      ...rb,
      dueDay: Number(occ.dueDate.slice(8, 10)),
      estimatedAmountCents: occ.expectedAmountCents,
      active: true,
      suspendedAt: null,
      recipientPhones: [],
      overdueReminderEveryDays: 3,
      endsOn: parcelada ? '2027-06-30T00:00:00.000Z' : null,
      createdAt: '2026-09-01T13:00:00.000Z',
    },
    createdAt: '2026-09-01T13:00:00.000Z',
    createdBy: { name: 'Ana Admin', channel: 'web' },
    paidCents: parcelada ? 50000 : occ.paidAmountCents,
    outstandingCents: parcelada ? 450000 : open,
    installments: parcelada ? { total: 10, paid: 1, remaining: 9 } : null,
    overdue: parcelada
      ? [{ occurrenceId: 'h2', competence: '2026-10', dueDate: '2026-10-12', openCents: 50000, lateFeeCents: null, installment: { number: 2, total: 10 } }]
      : occ.status === 'overdue'
        ? [{ occurrenceId: occ.id, competence: '2026-11', dueDate: occ.dueDate.slice(0, 10), openCents: open, lateFeeCents: rb.lateFeeCents, installment: null }]
        : [],
    overdueCents: parcelada ? 50000 : occ.status === 'overdue' ? (open ?? 0) + ((rb.lateFeeCents as number | null) ?? 0) : 0,
    occurrences: parcelada
      ? [row('h1', '2026-09', 'paid', 50000, 1), row('h2', '2026-10', 'overdue', 0, 2), row('c7', '2026-11', 'pending', 0, 3)]
      : [{ id: occ.id, competence: occ.competence, dueDate: occ.dueDate.slice(0, 10), status: occ.status, expectedAmountCents: occ.expectedAmountCents, paidAmountCents: occ.paidAmountCents, paidAt: null, installment: null, proofs: 0, payments: [] }],
  };
}
const financeMonth = (m: number, income: number, bills: number, paid: number, overdue = 0) => ({
  competence: `2026-${String(m).padStart(2, '0')}`,
  incomeExpectedCents: income,
  incomeReceivedCents: m < 11 ? income : 500000,
  billsExpectedCents: bills,
  billsPaidCents: paid,
  billsOverdue: overdue,
  incomesOverdue: m === 10 ? 1 : 0,
  variableWithoutAmount: m === 11 ? 1 : 0,
});
const FINANCE_OVERVIEW = {
  year: 2026,
  currentCompetence: '2026-11',
  months: [
    financeMonth(1, 0, 0, 0),
    financeMonth(2, 0, 0, 0),
    financeMonth(3, 0, 0, 0),
    financeMonth(4, 0, 0, 0),
    financeMonth(5, 0, 0, 0),
    financeMonth(6, 0, 0, 0),
    financeMonth(7, 0, 0, 0),
    financeMonth(8, 0, 0, 0),
    financeMonth(9, 820000, 312000, 312000),
    financeMonth(10, 960000, 318500, 268500, 1),
    financeMonth(11, 1060000, 333890, 253000, 2),
    financeMonth(12, 320000, 50000, 0),
  ],
  totals: { incomeExpectedCents: 3160000, incomeReceivedCents: 2280000, billsExpectedCents: 1014390, billsPaidCents: 833500, billsOverdue: 3, incomesOverdue: 1 },
};
const SUMMARY = { competence: '2026-11', expectedCents: 283890, paidCents: 253000, total: 5, paid: 1, pending: 3, overdue: 1, variableWithoutAmount: 1 };
const RECURRING = [
  { id: 'rb1', name: 'Aluguel', kind: 'monthly', category: 'aluguel', dueDay: 5, estimatedAmountCents: 250000, lateFeeCents: 5000, isVariableAmount: false, active: true, suspendedAt: null, recipientPhones: [], expenseCategoryId: 'ec1', expenseCategory: CAT_CASA },
  { id: 'rb2', name: 'Energia elétrica', kind: 'monthly', category: 'energia', dueDay: 7, estimatedAmountCents: 32000, isVariableAmount: true, active: true, suspendedAt: null, recipientPhones: [], expenseCategoryId: 'ec1', expenseCategory: CAT_CASA },
  { id: 'rb3', name: 'Gás', kind: 'monthly', category: 'outros', dueDay: 31, estimatedAmountCents: 5000, isVariableAmount: false, active: false, suspendedAt: '2026-10-01T00:00:00Z', recipientPhones: [], expenseCategoryId: 'ec3', expenseCategory: CAT_MANUT },
];
const reminder = (r: Record<string, unknown>) => ({
  type: 'general',
  message: null,
  kind: 'one_time',
  recurrenceRule: null,
  dueAt: r.nextRunAt ?? null,
  lastSentAt: null,
  active: true,
  recipientPhones: ['5511900001111'],
  personName: null,
  personPhone: null,
  contact: null,
  ...r,
});
const income = (r: Record<string, unknown>) => ({
  source: 'other',
  status: 'expected',
  receivedOn: null,
  receivedAmountCents: null,
  payerName: null,
  notes: null,
  projectId: null,
  spaceId: null,
  competence: null,
  project: null,
  space: null,
  ...r,
});
const INCOMES = [
  income({ id: 'i0', description: 'Oficina de outubro', amountCents: 45000, expectedOn: '2026-10-28', payerName: 'Escola Aurora' }),
  income({
    id: 'i1',
    source: 'project',
    description: 'Patrocínio — 2ª parcela',
    amountCents: 500000,
    expectedOn: '2026-11-05',
    status: 'received',
    receivedOn: '2026-11-05',
    receivedAmountCents: 500000,
    payerName: 'Lei de Incentivo',
    projectId: 'p1',
    project: { id: 'p1', title: 'XPO' },
  }),
  income({
    id: 'i2',
    source: 'room_rental',
    description: 'Aluguel Ateliê do Jardim',
    amountCents: 180000,
    expectedOn: '2026-11-10',
    payerName: 'Coletivo Barro',
    spaceId: 's4',
    competence: '2026-11',
    space: { id: 's4', name: 'Ateliê do Jardim', color: 'petroleo', icon: 'jardim' },
  }),
  income({
    id: 'i3',
    source: 'room_rental',
    description: 'Ensaio fotográfico',
    amountCents: 60000,
    expectedOn: '2026-11-14',
    spaceId: 's1',
    space: { id: 's1', name: 'Sala Grande', color: 'floresta', icon: 'palco' },
  }),
  income({ id: 'i4', source: 'project', description: 'Bilheteria da estreia', amountCents: 320000, expectedOn: '2026-11-28', projectId: 'p1', project: { id: 'p1', title: 'XPO' } }),
];
const INCOME_SUMMARY = { competence: '2026-11', expectedCents: 1060000, receivedCents: 500000, total: 4, received: 1, overdue: 1 };

const TEAM = [
  { id: 'mb1', role: 'owner', canManageProjects: true, receivesMorningBriefing: true, createdAt: '2026-08-01T12:00:00Z', user: { id: 'u1', name: 'Ana Admin', email: 'ana@casakaju.test', phone: '5511900001111' } },
  { id: 'mb2', role: 'admin', canManageProjects: true, receivesMorningBriefing: false, createdAt: '2026-08-01T12:00:00Z', user: { id: 'u3', name: 'Julia', email: 'julia@casakaju.test', phone: null } },
  { id: 'mb3', role: 'staff', canManageProjects: false, receivesMorningBriefing: false, createdAt: '2026-08-01T12:00:00Z', user: { id: 'u2', name: 'Bruno Lima', email: 'bruno@casakaju.test', phone: '5511900002222' } },
];

const MEMBERS = [
  { memberId: 'mb1', userId: 'u1', name: 'Ana Admin', phone: '5511900001111', role: 'owner', avatarUpdatedAt: '2026-11-01T12:00:00Z' },
  { memberId: 'mb2', userId: 'u2', name: 'Bruno Lima', phone: '5511900002222', role: 'staff' },
  { memberId: 'mb3', userId: 'u3', name: 'Julia Rocha', phone: null, role: 'admin' },
];

const ev = (who: string, at: string, text: string | null, attachmentKind: string | null = null) => ({
  messageId: `m-${at}`,
  authorName: who,
  authorPhone: null,
  sentAt: at,
  text,
  attachmentKind,
});
const task = (id: string, title: string, status: string, assigneeName: string | null, dueDate: string | null, source: unknown = null) => ({
  id,
  title,
  assigneeName,
  dueDate,
  status,
  completedAt: status === 'done' ? '2026-11-05T15:00:00Z' : null,
  source,
});
const expense = (id: string, kind: string, description: string, amountCents: number | null, status: string, hasProof: boolean, source: unknown = null) => ({
  id,
  kind,
  description,
  vendor: null,
  amountCents,
  status,
  hasProof,
  paidAt: status === 'paid' ? '2026-11-05T18:00:00Z' : null,
  confirmedAt: null,
  source,
});
const PROJECTS = [
  { id: 'p1', title: 'XPO', status: 'active', groupName: 'PROJETO - XPO', activatedAt: '2026-11-02T13:00:00Z', closedAt: null, startsOn: null, estimatedBudgetCents: 800000, openTasks: 3, overdueTasks: 1, toReview: 4, paidCents: 48000 },
  { id: 'p2', title: 'Mostra de Dança', status: 'closing', groupName: 'PROJETO - Mostra de Dança', activatedAt: '2026-10-10T13:00:00Z', closedAt: null, startsOn: '2026-11-01', estimatedBudgetCents: null, openTasks: 1, overdueTasks: 0, toReview: 0, paidCents: 0 },
  { id: 'p3', title: 'Sarau de Verão', status: 'closed', groupName: 'PROJETO - Sarau', activatedAt: '2026-09-01T13:00:00Z', closedAt: '2026-10-20T21:00:00Z', startsOn: null, estimatedBudgetCents: 300000, openTasks: 0, overdueTasks: 0, toReview: 0, paidCents: 285000 },
  { id: 'p4', title: 'Festival de Verão', status: 'active', groupName: 'PROJETO - Festival de Verão', activatedAt: '2026-11-04T13:00:00Z', closedAt: null, startsOn: '2026-12-01', estimatedBudgetCents: 500000, openTasks: 2, overdueTasks: 0, toReview: 0, paidCents: 0 },
];
const PROJECT_XPO = {
  id: 'p1',
  title: 'XPO',
  status: 'active',
  objective: 'Mostra de fim de ano dos alunos de dança',
  briefing: {
    title: 'Mostra de fim de ano',
    objective: 'Mostra de fim de ano dos alunos de dança',
    deliverables: ['Cartaz', 'Sonorização'],
    deadlines: [
      { description: 'Cartaz pronto', date: '2026-11-11' },
      { description: 'Mostra', date: '2026-12-12' },
    ],
    owners: [
      { name: 'Bruno', responsibility: 'Cartaz' },
      { name: 'Ana', responsibility: 'Som' },
    ],
    estimatedBudgetCents: 800000,
    openQuestions: ['Vai ter venda de ingresso?'],
    proposedTasks: [],
  },
  estimatedBudgetCents: 800000,
  groupCheckIns: true,
  startsOn: null,
  quoteRequest: null,
  groupName: 'PROJETO - XPO',
  activatedAt: '2026-11-02T13:00:00Z',
  closingRequestedAt: null,
  closedAt: null,
  totals: { paidCents: 48000, committedCents: 90000, proposedCents: 250000 },
  pendingReview: 4,
  tasks: [
    task('t1', 'Fazer o cartaz', 'open', 'Bruno', '2026-11-04', ev('Bruno Produção', '2026-11-02T14:10:00Z', 'Eu fecho o cartaz até quarta')),
    task('t2', 'Fechar o som', 'open', 'Ana', '2026-11-12'),
    task('t3', 'Confirmar o buffet', 'open', null, null),
    task('t4', 'Ver a luz do palco', 'proposed', null, null, ev('Bruno Produção', '2026-11-05T19:20:00Z', 'Seria bom alguém ver a luz do palco')),
    task('t5', 'Reservar a sala grande', 'done', 'Ana', '2026-11-03'),
  ],
  expenses: [
    expense('e1', 'quote', 'Sonorização', 250000, 'proposed', false, ev('Ana Admin', '2026-11-05T20:02:00Z', 'Orçamento do som chegou: R$ 2.500, ainda não aprovado')),
    expense('e2', 'expense', 'Gráfica', 48000, 'proposed', true, ev('Bruno Produção', '2026-11-06T11:30:00Z', 'Paguei a gráfica, R$ 480,00', 'image')),
    expense('e3', 'expense', 'Buffet', 90000, 'confirmed', false),
    expense('e4', 'expense', 'Impressão do programa', 48000, 'paid', true),
  ],
  decisions: [{ id: 'd1', summary: 'Entrada gratuita', decidedAt: '2026-11-03T15:00:00Z' }],
  suggestions: [
    {
      id: 's1',
      type: 'decision',
      payload: { type: 'decision', summary: 'Abertura às 19h' },
      confidence: 0.7,
      createdAt: '2026-11-06T11:40:00Z',
      source: ev('Bruno Produção', '2026-11-06T11:40:00Z', 'Acho que dá pra abrir às 19h, né?'),
    },
  ],
  summaries: [],
};
const OPS = {
  generatedAt: '2026-11-06T12:00:00Z',
  whatsapp: [{ provider: 'zapi', connected: true, lastCheckedAt: '2026-11-06T11:58:00Z', lastConnectedAt: '2026-11-06T11:58:00Z', lastError: null }],
  lastInboundAt: '2026-11-06T11:40:00Z',
  inbound: { last24h: { received: 0, queued: 0, processing: 0, processed: 142, ignored: 31, failed: 1 }, oldestPendingSeconds: 0 },
  outbox: { byStatus: { pending: 0, sending: 0, failed: 0, sent: 96, dead: 1 }, sentLast24h: 18, oldestPendingSeconds: 0 },
  ai: [
    { operation: 'extract_project_events', calls: 37, failures: 0, inputTokens: 41250, outputTokens: 6120, avgLatencyMs: 1830 },
    { operation: 'interpret_command', calls: 12, failures: 1, inputTokens: 9800, outputTokens: 1410, avgLatencyMs: 1120 },
    { operation: 'transcribe', calls: 4, failures: 0, inputTokens: 0, outputTokens: 0, avgLatencyMs: 2900 },
  ],
  retention: { days: 730, lastRunAt: '2026-11-06T06:00:00Z', result: { messages: 0, files: 0 } },
};
const OPS_DOWN = {
  ...OPS,
  whatsapp: [{ provider: 'zapi', phone: '5511900000000', connected: false, lastCheckedAt: '2026-11-06T11:58:00Z', lastConnectedAt: '2026-11-06T09:10:00Z', lastError: 'sessão desconectada do celular' }],
  outbox: { byStatus: { pending: 4, sending: 0, failed: 0, sent: 96, dead: 0 }, sentLast24h: 12, oldestPendingSeconds: 2820 },
};
/** QR determinístico (quadriculado) para o golden; o real vem da Z-API. */
const QR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 25 25" shape-rendering="crispEdges"><rect x="-2" y="-2" width="25" height="25" fill="#fff"/>${Array.from(
  { length: 441 },
  (_, i) => ((i * 7919) % 11 < 5 ? `<rect x="${i % 21}" y="${Math.floor(i / 21)}" width="1" height="1"/>` : ''),
).join('')}</svg>`;

/** "Foto do WhatsApp" determinística (a real é uma URL temporária do WhatsApp). */
/** PNG 1×1 (comprovante de teste). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const AVATAR = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#d86e4b"/><circle cx="20" cy="16" r="7" fill="#fffdf8"/><rect x="8" y="26" width="24" height="14" rx="7" fill="#fffdf8"/></svg>').toString('base64')}`;

const XPO = { id: 'g1', name: 'PROJETO - XPO' };
const LUME = { id: 'g2', name: 'PROJETO - Lume' };
const membership = (group: { id: string; name: string }, extra: Record<string, unknown> = {}) => ({ isAdmin: false, joinedAt: '2026-10-01T12:00:00Z', group, ...extra });
const CONTACTS = [
  { id: 'k1', kind: 'resident', photoUrl: AVATAR, phone: '5511987650001', name: null, whatsappName: 'João Paulo', notes: null, lastMessageAt: '2026-11-06T11:40:00Z', createdAt: '2026-09-02T12:00:00Z', member: null, groups: [membership(XPO), membership(LUME)] },
  { id: 'k2', kind: 'contact', photoUrl: null, phone: '5511987650002', name: 'Carla (iluminação)', whatsappName: 'Carla Mendes', notes: 'Freela de luz', lastMessageAt: '2026-11-05T20:10:00Z', createdAt: '2026-09-10T12:00:00Z', member: null, groups: [membership(XPO, { isAdmin: true })] },
  { id: 'k3', kind: 'contact', photoUrl: null, phone: '5511900001111', name: null, whatsappName: 'Ana Admin', notes: null, lastMessageAt: '2026-11-04T09:00:00Z', createdAt: '2026-08-20T12:00:00Z', member: { userId: 'u1', name: 'Ana Admin', role: 'owner', avatarUpdatedAt: '2026-11-01T12:00:00Z' }, groups: [membership(XPO), membership(LUME), membership({ id: 'g3', name: 'Produção geral' })] },
  { id: 'k4', kind: 'contact', photoUrl: null, phone: '5511987650004', name: null, whatsappName: null, notes: null, lastMessageAt: null, createdAt: '2026-11-01T12:00:00Z', member: null, groups: [membership(LUME)] },
];
const CONTACT_GROUPS = [
  { ...LUME, members: 3 },
  { ...XPO, members: 3 },
  { id: 'g3', name: 'Produção geral', members: 1 },
];

const FAILED_MESSAGES = [
  {
    id: 'fm1',
    kind: 'audio',
    senderName: 'Ana Admin',
    senderPhone: '5511900000001',
    receivedAt: '2026-11-06T10:12:00Z',
    processingError: 'IA /v1/transcribe: upstream_timeout',
    conversation: { isGroup: true, group: { name: 'PROJETO - XPO' } },
  },
];
const DEAD_DELIVERIES = [
  { id: 'dd1', recipient: '551190000', text: 'A conta de Internet vence amanhã (sáb, 07/11): R$ 149,90.', attempts: 5, lastError: 'HTTP 400 número inválido', updatedAt: '2026-11-06T09:00:00Z' },
];

const CLOSING_REPORT = [
  'Projeto *Sarau de Verão* encerrado em ter, 20/10.',
  '',
  'Tarefas: 1 concluída.',
  '',
  '*Decisões*',
  '• Entrada com contribuição consciente',
  '',
  '*Pagos*',
  '• Som e luz: R$ 2.850,00',
  '',
  'Financeiro: R$ 2.850,00 pagos · orçamento estimado R$ 3.000,00',
  '',
  'Valeu, equipe! O histórico continua disponível no painel.',
].join('\n');
const PROJECT_CLOSED = {
  ...PROJECT_XPO,
  id: 'p3',
  title: 'Sarau de Verão',
  status: 'closed',
  objective: 'Sarau de poesia no quintal',
  briefing: null,
  groupName: 'PROJETO - Sarau',
  groupCheckIns: false,
  closedAt: '2026-10-20T21:00:00Z',
  pendingReview: 0,
  totals: { paidCents: 285000, committedCents: 0, proposedCents: 0 },
  estimatedBudgetCents: 300000,
  tasks: [task('t9', 'Montar o varal de poesias', 'done', 'Ana', '2026-10-18')],
  expenses: [{ ...expense('e9', 'expense', 'Som e luz', 285000, 'paid', true), paidAt: '2026-10-18T21:00:00Z' }],
  suggestions: [],
  decisions: [{ id: 'd9', summary: 'Entrada com contribuição consciente', decidedAt: '2026-09-15T15:00:00Z' }],
  summaries: [{ id: 'sum1', kind: 'closing', content: CLOSING_REPORT, generatedAt: '2026-10-20T21:00:00Z' }],
};

// Tarefas do projeto XPO no módulo de Tarefas (o encerramento conta as abertas).
const teamTask = (id: string, title: string, status: 'pending' | 'in_progress' | 'done', complexity: 'low' | 'medium' | 'high' = 'medium') => ({
  id,
  title,
  description: null,
  complexity,
  status,
  project: { id: 'p1', title: 'XPO' },
  completedOn: status === 'done' ? '2026-11-03' : null,
  completedAt: status === 'done' ? '2026-11-03T18:00:00Z' : null,
  createdAt: '2026-11-01T12:00:00Z',
  updatedAt: '2026-11-03T18:00:00Z',
  assignees: [],
  completers: [],
  notesCount: 0,
});
const TEAM_TASKS = [
  teamTask('tt1', 'Fazer o cartaz', 'in_progress', 'low'),
  teamTask('tt2', 'Fechar o som', 'pending', 'high'),
  teamTask('tt3', 'Confirmar o buffet', 'pending'),
  teamTask('tt4', 'Ver a luz do palco', 'pending'),
  teamTask('tt5', 'Reservar a sala grande', 'done', 'low'),
];

// ───────────── eventos ─────────────
const feeIncome = (id: string, amountCents: number, status: 'expected' | 'received', receivedOn: string | null = null) => ({
  id,
  status,
  amountCents,
  receivedAmountCents: status === 'received' ? amountCents : null,
  expectedOn: '2026-11-07',
  receivedOn,
  proofFileName: null,
});
const HOUSE_EVENT = {
  id: 'he1',
  name: 'Feira de Primavera',
  description: 'Feira de arte e artesanato com os ateliês da casa.',
  startsOn: '2026-11-07',
  endsOn: '2026-11-08',
  startTime: '10:00',
  endTime: '18:00',
  status: 'scheduled',
  audienceCount: 240,
  cafeSalesCents: 187050,
  checkinCode: 'kaju2026',
  ratings: { count: 3, average: 4.7, distribution: [0, 0, 0, 1, 2] },
  totals: { feesExpectedCents: 45000, feesReceivedCents: 30000, cafeCents: 187050, receivedCents: 217050 },
  createdAt: '2026-10-20T12:00:00Z',
  vendors: [
    { id: 'hv1', contact: { id: 'k1', name: 'Ana Cerâmica', phone: '5511987650001' }, publicName: 'Ateliê Barro', description: 'Cerâmica', feeCents: 15000, income: feeIncome('i21', 15000, 'received', '2026-11-05') },
    { id: 'hv2', contact: { id: 'k2', name: 'Bia Lopes', phone: '5511987650002' }, publicName: null, description: 'Ilustração', feeCents: 15000, income: feeIncome('i22', 15000, 'received', '2026-11-06') },
    { id: 'hv3', contact: { id: 'k3', name: 'Caio Serigrafia', phone: '5511987650003' }, publicName: null, description: 'Camisetas', feeCents: 15000, income: feeIncome('i23', 15000, 'expected') },
    { id: 'hv4', contact: { id: 'k4', name: 'Duda', phone: '5511987650004' }, publicName: 'Brechó da Duda', description: null, feeCents: 0, income: null },
  ],
};
const { vendors: _heVendors, ...HOUSE_EVENT_SUMMARY } = HOUSE_EVENT;
const NO_RATINGS = { count: 0, average: null, distribution: [0, 0, 0, 0, 0] };
const HOUSE_EVENTS = [
  { ...HOUSE_EVENT_SUMMARY, vendorCount: 4 },
  {
    ...HOUSE_EVENT_SUMMARY,
    id: 'he2',
    name: 'Ocupação Sonora',
    description: null,
    startsOn: '2026-10-11',
    endsOn: '2026-10-11',
    startTime: null,
    endTime: null,
    audienceCount: 120,
    cafeSalesCents: 64000,
    ratings: NO_RATINGS,
    totals: { feesExpectedCents: 20000, feesReceivedCents: 20000, cafeCents: 64000, receivedCents: 84000 },
    vendorCount: 2,
  },
  {
    ...HOUSE_EVENT_SUMMARY,
    id: 'he3',
    name: 'Feira de Natal',
    description: null,
    startsOn: '2026-12-12',
    endsOn: '2026-12-12',
    audienceCount: null,
    cafeSalesCents: null,
    ratings: NO_RATINGS,
    totals: { feesExpectedCents: 60000, feesReceivedCents: 0, cafeCents: 0, receivedCents: 0 },
    vendorCount: 5,
  },
];
const HOUSE_EVENT_CHECKINS = [
  { id: 'hc1', name: 'Joana', rating: 5, comment: 'Feira linda, voltarei com as amigas!', createdAt: '2026-11-06T14:20:00Z' },
  { id: 'hc2', name: null, rating: 5, comment: 'O café estava ótimo.', createdAt: '2026-11-06T13:05:00Z' },
  { id: 'hc3', name: 'Rafa', rating: 4, comment: null, createdAt: '2026-11-06T12:40:00Z' },
];

// ───────────── presença ─────────────
const ATTENDANCE_MEMBERS = [
  { memberId: 'mb1', userId: 'u1', name: 'Ana Admin', avatarUpdatedAt: null, role: 'owner', days: 4, periods: 7 },
  { memberId: 'mb3', userId: 'u3', name: 'Julia Rocha', avatarUpdatedAt: null, role: 'admin', days: 3, periods: 4 },
];
const ATTENDANCE_ENTRIES = (
  [
    ['mb1', '2026-11-06', 'morning'],
    ['mb1', '2026-11-05', 'morning'],
    ['mb1', '2026-11-05', 'afternoon'],
    ['mb1', '2026-11-04', 'afternoon'],
    ['mb1', '2026-11-04', 'evening'],
    ['mb1', '2026-11-03', 'morning'],
    ['mb1', '2026-11-03', 'afternoon'],
    ['mb3', '2026-11-05', 'evening'],
    ['mb3', '2026-11-04', 'morning'],
    ['mb3', '2026-11-04', 'afternoon'],
    ['mb3', '2026-11-02', 'afternoon'],
  ] as const
).map(([memberId, date, period]) => ({ memberId, date, period }));

// ───────────── residentes ─────────────
const resident = (r: Record<string, unknown>) => ({
  description: null,
  instagram: null,
  email: null,
  status: 'active',
  paymentDay: null,
  photoUpdatedAt: null,
  contractFileName: null,
  contractUploadedAt: null,
  ...r,
});
const RESIDENTS = [
  resident({
    id: 'rs1',
    contactId: 'k1',
    name: 'Coletivo Lume',
    instagram: 'coletivolume',
    email: 'contato@lume.art',
    paymentDay: 5,
    contractFileName: 'contrato-lume-2026.pdf',
    contractUploadedAt: '2026-08-01T12:00:00Z',
    description: 'Coletivo de teatro que ensaia na casa desde agosto.',
    contact: { id: 'k1', phone: '5511987650001', name: null, whatsappName: 'João Paulo', photoUrl: AVATAR },
    situation: 'attention',
    rooms: [
      { id: 's2', name: 'Sala Média', color: 'terracota', icon: 'musica' },
      { id: 's1', name: 'Sala Grande', color: 'floresta', icon: 'palco' },
    ],
  }),
  resident({
    id: 'rs2',
    contactId: 'k5',
    name: 'Bruna Dança',
    instagram: 'brunadanca',
    paymentDay: 10,
    contact: { id: 'k5', phone: '5511987650005', name: 'Bruna Dança', whatsappName: 'Bruna', photoUrl: null },
    situation: 'overdue',
    rooms: [{ id: 's3', name: 'Sala Pequena', color: 'azul', icon: 'poltrona' }],
  }),
  resident({
    id: 'rs3',
    contactId: 'k6',
    name: 'Ateliê Barro',
    paymentDay: 1,
    contact: { id: 'k6', phone: '5511987650006', name: 'Ateliê Barro', whatsappName: null, photoUrl: null },
    situation: 'regular',
    rooms: [],
  }),
  resident({
    id: 'rs4',
    contactId: 'k7',
    name: 'Grupo Vozes',
    status: 'disabled',
    contact: { id: 'k7', phone: '5511987650007', name: 'Grupo Vozes', whatsappName: null, photoUrl: null },
    situation: 'pending',
    rooms: [],
  }),
];
const RESIDENT_DETAILS = {
  resident: RESIDENTS[0],
  situation: 'attention',
  rentals: [
    {
      space: { id: 's2', name: 'Sala Média', color: 'terracota', icon: 'musica' },
      schedule: [
        { bookingId: 'b1', title: 'Ensaio', weekdays: ['MO', 'WE', 'FR'], start: '19:00', end: '21:00', since: '2026-08-03', until: null, hourlyRateCents: 8000 },
        { bookingId: 'b2', title: 'Ensaio de sábado', weekdays: ['SA'], start: '10:00', end: '13:00', since: '2026-09-05', until: '2026-12-19', hourlyRateCents: 7000 },
      ],
    },
    { space: { id: 's1', name: 'Sala Grande', color: 'floresta', icon: 'palco' }, schedule: [{ bookingId: 'b3', title: 'Corrido geral', weekdays: ['TH'], start: '14:00', end: '17:00', since: '2026-10-01', until: null, hourlyRateCents: 12000 }] },
  ],
  payments: [
    { id: 'i3', month: '2026-11', description: 'Mensalidade', status: 'expected', expectedOn: '2026-11-08', receivedOn: null, amountCents: 260000, overdue: false, space: { id: 's2', name: 'Sala Média' } },
    { id: 'i2', month: '2026-10', description: 'Mensalidade', status: 'received', expectedOn: '2026-10-05', receivedOn: '2026-10-06', amountCents: 260000, overdue: false, space: { id: 's2', name: 'Sala Média' } },
    { id: 'i1', month: '2026-09', description: 'Mensalidade', status: 'received', expectedOn: '2026-09-05', receivedOn: '2026-09-05', amountCents: 240000, overdue: false, space: { id: 's2', name: 'Sala Média' } },
  ],
  totals: { receivedCents: 500000, openCents: 260000 },
  firstPaymentMonth: '2026-09',
  paymentDays: { agreed: 5, observed: [5, 6] },
};

// ───────────── calendário da equipe (semana de 02 a 08/11/2026) ─────────────
const teamMember = (id: string, userId: string, name: string, phone: string | null) => ({ id: `p-${id}`, memberId: id, contactId: null, name: null, phone: null, member: { id, user: { id: userId, name, phone, avatarUpdatedAt: userId === 'u1' ? '2026-11-01T12:00:00Z' : null } }, contact: null });
const guest = (id: string, name: string, phone: string | null) => ({ id: `p-${id}`, memberId: null, contactId: null, name, phone, member: null, contact: null });
const APPOINTMENTS = [
  {
    id: 'ap1',
    kind: 'meeting',
    title: 'Reunião com a Secretaria de Cultura',
    location: 'Secretaria de Cultura',
    notes: 'Levar o projeto da mostra e o orçamento.',
    project: { id: 'p1', title: 'XPO' },
    startAt: '2026-11-06T17:00:00Z',
    endAt: '2026-11-06T18:30:00Z',
    allTeam: false,
    notifyMinutesBefore: 60,
    status: 'scheduled',
    participants: [
      teamMember('mb1', 'u1', 'Ana Admin', '5511900001111'),
      { id: 'p-k2', memberId: null, contactId: 'k2', name: null, phone: null, member: null, contact: { id: 'k2', name: 'Carla (iluminação)', whatsappName: 'Carla Mendes', phone: '5511987650002' } },
      guest('g1', 'Marina (patrocínio)', '5511988880000'),
    ],
  },
  {
    id: 'ap2',
    kind: 'visit',
    title: 'Visita técnica do som',
    location: 'Sala Grande',
    notes: null,
    project: null,
    startAt: '2026-11-04T13:00:00Z',
    endAt: '2026-11-04T14:00:00Z',
    allTeam: false,
    notifyMinutesBefore: 30,
    status: 'scheduled',
    participants: [teamMember('mb2', 'u2', 'Bruno Lima', '5511900002222'), guest('g2', 'Seu Zé do som', '551133334444')],
  },
  {
    id: 'ap3',
    kind: 'event',
    title: 'Ensaio aberto para apoiadores',
    location: 'Sala Grande',
    notes: null,
    project: null,
    startAt: '2026-11-07T22:00:00Z',
    endAt: '2026-11-08T00:00:00Z',
    allTeam: true,
    notifyMinutesBefore: 1440,
    status: 'scheduled',
    participants: [],
  },
];
const calReminder = (r: Record<string, unknown>) => ({ type: 'general', message: null, recurrenceRule: null, person: { name: null, phone: null }, recipientPhones: ['5511900001111'], done: false, active: true, project: null, ...r });
const TEAM_CALENDAR = {
  appointments: APPOINTMENTS,
  reminders: [
    calReminder({ reminderId: 'r7', at: '2026-11-02T21:00:00Z', title: 'Deixar a chave com o Seu João', recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,FR', done: true }),
    calReminder({ reminderId: 'r6', at: '2026-11-05T12:00:00Z', title: 'Enviar o dossiê para a XPO', done: true, project: { id: 'p1', title: 'XPO' } }),
    calReminder({
      reminderId: 'r3',
      at: '2026-11-06T14:00:00Z',
      type: 'call',
      title: 'Ligar para Carla (iluminação)',
      message: 'Confirmar a luz da estreia',
      person: { name: 'Carla (iluminação)', phone: '5511987650002' },
    }),
    calReminder({ reminderId: 'r7', at: '2026-11-06T21:00:00Z', title: 'Deixar a chave com o Seu João', recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,FR', recipientPhones: ['5511900002222'] }),
  ],
  bills: [
    { occurrenceId: 'c3', billId: 'rb4', name: 'Água', dueDate: '2026-11-04', status: 'overdue', expectedAmountCents: 9000, paidAmountCents: 3000, isVariableAmount: true, lateFeeCents: 1500, category: CAT_CASA },
    { occurrenceId: 'c1', billId: 'rb1', name: 'Aluguel', dueDate: '2026-11-05', status: 'paid', expectedAmountCents: 250000, paidAmountCents: 250000, isVariableAmount: false, lateFeeCents: 5000, category: CAT_CASA },
    { occurrenceId: 'c2', billId: 'rb2', name: 'Energia elétrica', dueDate: '2026-11-07', status: 'pending', expectedAmountCents: 32000, paidAmountCents: 0, isVariableAmount: true, lateFeeCents: null, category: CAT_CASA },
  ],
};

/** Espera as fontes antes de fotografar: evita baseline com fonte de fallback. */
/** WhatsApp com seletor de país (react-international-phone): digita como a pessoa, com o +55. */
async function fillPhone(input: Locator, number: string) {
  await input.fill('');
  await input.pressSequentially(`+55${number.replace(/\D/g, '')}`);
}

async function snap(page: Page, name: string, opts: { fullPage?: boolean } = {}) {
  await page.evaluate(() => document.fonts.ready);
  await expect(page).toHaveScreenshot(name, opts);
}

type DataMode = 'ok' | 'empty' | 'error' | 'loading';

async function mockApi(page: Page, opts: { authed?: boolean; data?: DataMode; role?: string; opsDown?: boolean } = {}) {
  const { authed = true, data = 'ok', role = 'owner', opsDown = false } = opts;
  await page.clock.setFixedTime(NOW);
  if (authed) await page.addInitScript(() => localStorage.setItem('coxia-token', 'test-token'));
  const empty = data === 'empty';
  await page.route('http://api.mock/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const respond = (json: unknown) => {
      if (data === 'loading') return; // nunca responde: estado de carregamento
      if (data === 'error') return route.fulfill({ status: 500, json: { message: 'erro' } });
      return route.fulfill({ json });
    };
    if (path === '/auth/me') return route.fulfill({ json: { ...SESSION, user: { ...SESSION.user, role } } });
    if (path === '/auth/login') return route.fulfill({ status: 401, json: { message: 'E-mail ou senha incorretos' } });
    if (path === '/whatsapp/connection') return route.fulfill({ json: { provider: 'zapi', connected: !opsDown, smartphoneConnected: !opsDown, error: null } });
    if (path === '/whatsapp/qr-code') {
      return route.fulfill({ json: opsDown ? { kind: 'qr', image: `data:image/svg+xml;base64,${Buffer.from(QR_SVG).toString('base64')}` } : { kind: 'connected' } });
    }
    if (path === '/whatsapp/phone-code') return route.fulfill({ json: { kind: 'code', code: 'A1B2C3D4' } });
    if (path === '/contacts/groups') return respond(empty ? [] : CONTACT_GROUPS);
    if (path === '/contacts' && method === 'POST') {
      const body = route.request().postDataJSON() as { name: string; phone: string };
      if (body.phone.replace(/\D/g, '').endsWith('987650002')) return route.fulfill({ status: 409, json: { code: 'conflict', message: 'Este número já está nos contatos' } });
      return route.fulfill({ status: 201, json: { ...CONTACTS[1], id: 'k9', name: body.name, phone: `55${body.phone.replace(/\D/g, '')}`, groups: [] } });
    }
    if (path === '/organization/me/avatar') return route.fulfill({ json: { avatarUpdatedAt: method === 'POST' ? '2026-11-06T12:00:00Z' : null } });
    if (/^\/organization\/users\/[\w-]+\/avatar$/.test(path)) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (path === '/residents' && method === 'GET') return respond(empty ? [] : RESIDENTS);
    if (path === '/residents' && method === 'POST') return route.fulfill({ status: 201, json: { ...RESIDENTS[2], id: 'rs9', ...(route.request().postDataJSON() as object) } });
    if (/^\/residents\/rs\d+$/.test(path) && method === 'GET') return respond(RESIDENT_DETAILS);
    if (/^\/residents\/rs\d+$/.test(path) && method === 'PATCH') return route.fulfill({ json: RESIDENTS[0] });
    // Contratos de horas e acesso ao workspace do residente.
    if (/^\/residents\/rs\d+\/contracts$/.test(path) && method === 'GET') return respond([]);
    if (/^\/residents\/rs\d+\/access$/.test(path) && method === 'GET') return respond(null);
    // Tempo real (SSE): sem servidor de eventos nos goldens.
    if (path === '/events/ticket') return route.fulfill({ status: 503, json: { message: 'sem eventos no teste' } });
    if (/^\/residents\/rs\d+\/(photo|contract)$/.test(path)) return method === 'GET' ? route.fulfill({ status: 200, contentType: 'image/png', body: PNG }) : route.fulfill({ json: { ...RESIDENTS[2], id: 'rs9' } });
    if (path === '/contacts' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const g = url.searchParams.get('groupId');
      const items = (empty ? [] : CONTACTS).filter(
        (c) =>
          (!q || `${c.name ?? ''} ${c.whatsappName ?? ''}`.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').includes(q) || c.phone.includes(q)) &&
          (!g || c.groups.some((m) => m.group.id === g)),
      );
      return respond({ items, total: items.length });
    }
    if (/^\/contacts\/k\d$/.test(path)) {
      const c = CONTACTS.find((x) => path.endsWith(x.id))!;
      if (method === 'GET') return respond({ ...c, groups: [...c.groups, ...(c.id === 'k2' ? [membership({ id: 'g9', name: 'Festival 2025' }, { leftAt: '2026-01-20T12:00:00Z' })] : [])] });
      return route.fulfill({ json: { ...c, ...route.request().postDataJSON() } });
    }
    if (path === '/spaces' && method === 'GET') return respond(empty ? [] : SPACES);
    if (path === '/spaces' && method === 'POST') return route.fulfill({ status: 201, json: { ...room('s9', 'Nova', 'floresta', 'porta'), ...route.request().postDataJSON() } });
    if (/^\/spaces\/s\d\/photos\/ph\d$/.test(path) && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO_SVG });
    }
    if (/^\/spaces\/s\d$/.test(path) && method === 'PATCH') {
      return route.fulfill({ json: { ...SPACES.find((x) => path.endsWith(x.id)), ...route.request().postDataJSON(), futureOccurrences: [] } });
    }
    if (path === '/overview') {
      return respond({
        date: '2026-11-06',
        timezone: 'America/Sao_Paulo',
        todayBookings: empty ? [] : today,
        billsDueSoon: empty ? [] : [BILLS[1]],
        billsOverdue: empty ? [] : [BILLS[2]],
        monthSummary: SUMMARY,
        activeProjects: empty ? 0 : 2,
        projectsToReview: empty ? 0 : 4,
      });
    }
    if (path === '/bookings' && method === 'GET') {
      const from = new Date(url.searchParams.get('from')!);
      const to = new Date(url.searchParams.get('to')!);
      return respond(empty ? [] : BOOKINGS.filter((b) => new Date(b.startAt) >= from && new Date(b.startAt) < to));
    }
    // Próxima data da série "Ensaio" do residente (contrato de horas).
    if (path === '/bookings/b1/next') {
      const next = occ('o90', 1, '09', '19:00', '21:00', 'Coletivo Lume', 'Coletivo Lume', true);
      return respond({ ...next, bookingId: 'b1', booking: { ...next.booking, id: 'b1', contractId: 'ct1' } });
    }
    if (path.startsWith('/bookings/') && method === 'PATCH') return respond(path.endsWith('/series') ? { updated: 5, skipped: [] } : {});
    if (path === '/bookings' && method === 'POST') {
      return route.fulfill({
        status: 409,
        json: {
          code: 'conflict',
          message: 'Conflito: já existe reserva no horário',
          details: { conflicts: [{ startAt: '2026-11-06T14:00:00-03:00', endAt: '2026-11-06T17:00:00-03:00', reason: 'overlap', with: { title: 'Reunião de produção', responsibleName: 'Ana', startAt: '2026-11-06T14:00:00-03:00', endAt: '2026-11-06T15:30:00-03:00' } }] },
        },
      });
    }
    if (path === '/bills/occurrences') return respond(empty ? [] : [...BILLS, ONE_OFF, PARCELADA]);
    if (path === '/finance/overview')
      return respond(empty ? { ...FINANCE_OVERVIEW, months: FINANCE_OVERVIEW.months.map((m) => financeMonth(Number(m.competence.slice(5)), 0, 0, 0)), totals: { ...FINANCE_OVERVIEW.totals, incomeExpectedCents: 0, billsExpectedCents: 0 } } : FINANCE_OVERVIEW);
    if (/^\/bills\/occurrences\/[\w-]+\/payments$/.test(path) && method === 'POST') return route.fulfill({ status: 201, json: { amountCents: 0, remainingCents: 0 } });
    if (/^\/bills\/occurrences\/[\w-]+\/payments\/with-proof$/.test(path)) return route.fulfill({ status: 201, json: { amountCents: 7500, remainingCents: 0 } });
    if (/^\/bills\/payments\/[\w-]+\/proof$/.test(path)) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (path === '/bills/upcoming')
      return respond(empty ? [] : [...BILLS, ONE_OFF, PARCELADA].filter((o) => o.status !== 'paid' && o.dueDate.slice(0, 10) <= '2026-11-16').sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
    if (/^\/bills\/[\w-]+\/details$/.test(path)) return respond(billDetails(path.split('/')[2]!));
    if (path === '/bills/summary') return respond(empty ? { ...SUMMARY, expectedCents: 0, paidCents: 0, total: 0, paid: 0, pending: 0, overdue: 0, variableWithoutAmount: 0 } : SUMMARY);
    if (/^\/bills\/rb\d$/.test(path) && method === 'DELETE') return route.fulfill({ json: { ok: true } });
    if (path === '/quote-requests') return respond(empty ? { items: [], counts: { new: 0, contacted: 0, approved: 0, archived: 0 } } : { items: QUOTES, counts: { new: 2, contacted: 1, approved: 1, archived: 0 } });
    if (/^\/quote-requests\/q\d$/.test(path) && method === 'PATCH') return route.fulfill({ json: { ...QUOTES[0], ...route.request().postDataJSON() } });
    if (path === '/bills') return respond(empty ? [] : RECURRING);
    if (path === '/reminders' && method === 'POST') return route.fulfill({ status: 201, json: reminder({ id: 'r9', ...route.request().postDataJSON() }) });
    if (path === '/calendar') return respond(empty ? { appointments: [], reminders: [], bills: [] } : TEAM_CALENDAR);
    if (path === '/appointments' && method === 'POST') return route.fulfill({ status: 201, json: { ...APPOINTMENTS[0], id: 'ap9' } });
    if (/^\/appointments\/ap\d$/.test(path) && method === 'PUT') return route.fulfill({ json: APPOINTMENTS[0] });
    if (/^\/appointments\/ap\d\/cancel$/.test(path)) return route.fulfill({ json: { ...APPOINTMENTS[0], status: 'cancelled' } });
    if (/^\/reminders\/r\d\/deactivate$/.test(path)) return route.fulfill({ json: {} });
    if (path === '/organization/members') return respond(MEMBERS);
    if (path === '/expense-categories' && method === 'GET') return respond(EXPENSE_CATEGORIES);
    if (path === '/expense-categories' && method === 'POST') return route.fulfill({ status: 201, json: { id: 'ec9', sortOrder: 9, active: true, ...route.request().postDataJSON() } });
    if (/^\/expense-categories\/ec\d$/.test(path)) return route.fulfill({ json: EXPENSE_CATEGORIES[0] });
    if (path === '/organization/team' && method === 'GET') return respond(TEAM);
    if (path === '/organization/team' && method === 'POST') return route.fulfill({ status: 201, json: { id: 'mb9', role: 'admin', user: {} } });
    if (/^\/organization\/team\/mb\d$/.test(path)) return route.fulfill({ json: TEAM[0] });
    if (path === '/incomes' && method === 'GET') return respond(empty ? [] : INCOMES);
    if (path === '/incomes/summary') return respond(empty ? { ...INCOME_SUMMARY, expectedCents: 0, receivedCents: 0, total: 0, received: 0, overdue: 0 } : INCOME_SUMMARY);
    if (path === '/incomes' && method === 'POST') return route.fulfill({ status: 201, json: income({ id: 'i9', ...route.request().postDataJSON() }) });
    if (/^\/incomes\/i\d\/(receive|cancel)$/.test(path) || /^\/incomes\/i\d$/.test(path)) return route.fulfill({ json: {} });
    if (path === '/projects/p1/incomes') return respond(INCOMES.filter((i) => i.projectId === 'p1'));
    if (path === '/whatsapp/disconnect') return route.fulfill({ json: { connected: false } });
    if (/^\/bills(\/rb\d)?$/.test(path) && (method === 'POST' || method === 'PATCH')) return route.fulfill({ status: method === 'POST' ? 201 : 200, json: {} });
    if (/^\/projects\/p\d\/documents$/.test(path) && method === 'GET')
      return respond([
        { id: 'd1', projectId: 'p1', kind: 'document', fileName: 'rider-tecnico.pdf', contentType: 'application/pdf', sizeBytes: 482000, createdAt: '2026-11-02T13:00:00Z' },
        { id: 'd2', projectId: 'p1', kind: 'sketch', fileName: 'croqui-palco.png', contentType: 'image/png', sizeBytes: 1250000, createdAt: '2026-11-03T13:00:00Z' },
        { id: 'd3', projectId: 'p1', kind: 'receipt', fileName: 'comprovante-grafica.pdf', contentType: 'application/pdf', sizeBytes: 95000, createdAt: '2026-11-05T13:00:00Z' },
      ]);
    if (/^\/projects\/p\d\/documents\/d\d\/file$/.test(path)) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (/^\/projects\/p\d\/documents/.test(path) && method !== 'GET')
      return route.fulfill({ status: 201, json: { id: 'd9', projectId: 'p9', kind: 'document', fileName: 'x.pdf', contentType: 'application/pdf', sizeBytes: 1, createdAt: '2026-11-06T12:00:00Z' } });
    if (path === '/projects/new/group-info')
      return respond({
        prefix: 'PROJETO',
        whatsappConnected: !opsDown,
        admins: [
          { userId: 'u1', name: 'Ana Admin', hasPhone: true, avatarUpdatedAt: '2026-11-01T12:00:00Z' },
          { userId: 'u3', name: 'Julia Rocha', hasPhone: false, avatarUpdatedAt: null },
        ],
      });
    if (path === '/projects' && method === 'POST') {
      const body = route.request().postDataJSON() as { title: string };
      return route.fulfill({
        status: 201,
        json: {
          project: { id: 'p9', title: body.title },
          groupName: `PROJETO - ${body.title}`,
          group: opsDown
            ? { status: 'unavailable', reason: 'O WhatsApp da Coxia está desconectado' }
            : { status: 'created', groupName: `PROJETO - ${body.title}`, invitationLink: null, added: 1, notAdded: [], adminsWithoutPhone: ['Julia Rocha'] },
        },
      });
    }
    if (path === '/projects/p9' && method === 'GET') return respond({ ...PROJECT_XPO, id: 'p9', title: 'Mostra de Inverno', groupName: null });
    if (path === '/projects/p9/whatsapp-group') return route.fulfill({ status: 200, json: { status: 'created', groupName: 'PROJETO - Mostra de Inverno' } });
    if (path === '/projects') return respond(empty ? [] : PROJECTS);
    if (path === '/projects/p1' && method === 'GET') return respond(PROJECT_XPO);
    if (path === '/projects/p1' && method === 'PATCH') return route.fulfill({ json: PROJECT_XPO });
    if (path === '/projects/p1' && method === 'DELETE') return route.fulfill({ json: { ok: true } });
    if (path === '/projects/p3' && method === 'GET') return respond(PROJECT_CLOSED);
    if (path.startsWith('/projects/p1/') && method !== 'GET') return route.fulfill({ status: 200, json: {} });
    if (path === '/tasks' && method === 'GET') {
      const status = url.searchParams.get('status');
      const mine = url.searchParams.get('projectId') === 'p1' ? TEAM_TASKS : [];
      const counts = { pending: 0, in_progress: 0, done: 0 };
      for (const t of mine) counts[t.status] += 1;
      return respond({ tasks: status ? mine.filter((t) => t.status === status) : mine, counts });
    }
    if (path === '/contact-types') return respond([]);
    if (path === '/house-events' && method === 'GET') return respond(empty ? [] : HOUSE_EVENTS);
    if (path === '/house-events/he1' && method === 'GET') return respond(HOUSE_EVENT);
    if (path === '/house-events/he1/check-ins') return respond(HOUSE_EVENT_CHECKINS);
    if (path === '/attendance' && method === 'GET') {
      const month = url.searchParams.get('month') ?? '2026-11';
      const filled = month === '2026-11' && !empty;
      return respond({
        month,
        today: '2026-11-06',
        editableFrom: '2026-10-30',
        members: filled ? ATTENDANCE_MEMBERS : ATTENDANCE_MEMBERS.map((m) => ({ ...m, days: 0, periods: 0 })),
        entries: filled ? ATTENDANCE_ENTRIES : [],
      });
    }
    if (path === '/attendance' && method === 'PUT') return route.fulfill({ json: route.request().postDataJSON() });
    if (path === '/ops/overview') return respond(opsDown ? OPS_DOWN : OPS);
    if (path === '/ops/messages/failed') return respond(empty ? [] : FAILED_MESSAGES);
    if (path === '/ops/deliveries/dead') return respond(empty ? [] : DEAD_DELIVERIES);
    if (path.startsWith('/ops/') && method === 'POST') return route.fulfill({ status: 202, json: { status: 'queued' } });
    return route.fulfill({ status: 404, json: { message: 'não simulado' } });
  });
}

test.describe('golden visual', () => {
  test('login', async ({ page }) => {
    await mockApi(page, { authed: false });
    await page.goto('/entrar');
    await expect(page.getByRole('heading', { name: 'Boas-vindas à Coxia.' })).toBeVisible();
    await snap(page, 'login.png');
  });

  test('login com erro', async ({ page }) => {
    await mockApi(page, { authed: false });
    await page.goto('/entrar');
    await page.getByLabel('E-mail', { exact: true }).fill('ana@casakaju.test');
    await page.getByLabel('Senha', { exact: true }).fill('errada');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
    await snap(page, 'login-error.png');
  });

  test('visão geral', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Bom dia, Casa Kaju.' })).toBeVisible();
    await expect(page.getByText('Ensaio geral')).toBeVisible();
    await snap(page, 'home.png', { fullPage: true });
  });

  test('visão geral carregando', async ({ page }) => {
    await mockApi(page, { data: 'loading' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Bom dia, Casa Kaju.' })).toBeVisible();
    await snap(page, 'home-loading.png', { fullPage: true });
  });

  test('visão geral com erro', async ({ page }) => {
    await mockApi(page, { data: 'error' });
    await page.goto('/');
    await expect(page.getByRole('alert')).toHaveText('Não foi possível carregar a visão geral.');
    await snap(page, 'home-error.png', { fullPage: true });
  });

  test('visão geral vazia', async ({ page }) => {
    await mockApi(page, { data: 'empty' });
    await page.goto('/');
    await expect(page.getByText('Nada para hoje')).toBeVisible();
    await snap(page, 'home-empty.png', { fullPage: true });
  });

  test('agenda com reservas', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await expect(page.getByText('Teatro').first()).toBeVisible();
    await snap(page, 'agenda.png', { fullPage: true });
  });

  test('agenda: formulário com conflito', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByLabel('Atividade').fill('Ensaio aberto');
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await dialog.getByRole('button', { name: 'Reservar' }).click();
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText('Reunião de produção (Ana)');
    await alert.scrollIntoViewIfNeeded();
    await snap(page, 'agenda-conflict.png');
  });

  test('agenda: cancelar série pede escolha', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
    // Desktop: o chip da semana abre a edição, que leva ao cancelamento. Celular: botão "Cancelar" no cartão do dia.
    if (desktop) {
      await page.getByRole('button', { name: /Teatro/ }).click();
      await page.getByRole('dialog', { name: 'Editar reserva' }).getByRole('button', { name: 'Cancelar reserva' }).click();
    } else await page.getByRole('listitem').filter({ hasText: 'Teatro' }).getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByRole('dialog', { name: 'Cancelar reserva?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Esta e as próximas' })).toBeVisible();
    await snap(page, 'agenda-cancel-series.png');
  });

  test('contas do mês', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await expect(page.getByText('Água').first()).toBeVisible();
    await snap(page, 'bills.png', { fullPage: true });
  });

  test('financeiro: entradas', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11?aba=entradas');
    await expect(page.getByText('Patrocínio — 2ª parcela')).toBeVisible();
    await snap(page, 'incomes.png', { fullPage: true });
  });

  test('financeiro: nova entrada', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11?aba=entradas');
    await page.getByRole('button', { name: 'Nova entrada' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova entrada' });
    await dialog.getByLabel('Projeto').selectOption({ label: 'XPO' });
    await dialog.getByLabel('Descrição').fill('Patrocínio — 3ª parcela');
    await dialog.getByLabel('Valor (R$)').fill('5.000,00');
    await snap(page, 'income-form.png');
  });

  test('contas: registrar pagamento', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('listitem').filter({ hasText: 'Internet' }).getByRole('button', { name: 'Pagar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Registrar pagamento — Internet' });
    await expect(dialog.getByLabel('Valor pago (R$)')).toHaveValue('149,90');
    await snap(page, 'bills-payment.png');
  });

  test('projetos', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    await expect(page.getByText('4 para revisar')).toBeVisible();
    await snap(page, 'projects.png', { fullPage: true });
  });

  test('projeto: revisão, tarefas e financeiro', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    await expect(page.getByRole('heading', { name: 'Para revisar' })).toBeVisible();
    await snap(page, 'project-detail.png', { fullPage: true });
  });

  test('projeto carregando', async ({ page }) => {
    await mockApi(page, { data: 'loading' });
    await page.goto('/projetos/p1');
    await expect(page.getByLabel('Carregando projeto')).toBeVisible();
    await snap(page, 'project-loading.png');
  });

  test('projeto com erro', async ({ page }) => {
    await mockApi(page, { data: 'error' });
    await page.goto('/projetos/p1');
    await expect(page.getByRole('alert')).toHaveText('Não foi possível carregar o projeto.');
    await snap(page, 'project-error.png');
  });

  test('projeto encerrado com relatório', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p3');
    await expect(page.getByRole('heading', { name: 'Relatório de encerramento' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Encerrar projeto' })).toHaveCount(0);
    await snap(page, 'project-closed.png', { fullPage: true });
  });

  test('projeto: encerrar pede confirmação com pendências', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    await page.getByRole('button', { name: 'Encerrar projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Encerrar XPO?' });
    await expect(dialog.getByText('4 tarefas em aberto')).toBeVisible();
    await snap(page, 'project-close-dialog.png');
  });

  test('whatsapp: conexão e operação', async ({ page }) => {
    await mockApi(page);
    await page.goto('/whatsapp');
    await expect(page.getByRole('heading', { name: 'WhatsApp.', level: 1 })).toBeVisible();
    await expect(page.getByText('Ana Admin · PROJETO - XPO')).toBeVisible();
    await snap(page, 'whatsapp.png', { fullPage: true });
  });

  test('whatsapp desconectado', async ({ page }) => {
    await mockApi(page, { opsDown: true });
    await page.goto('/whatsapp');
    const alert = page.getByRole('alert').filter({ hasText: 'WhatsApp desconectado' });
    await expect(alert).toBeVisible();
    await expect(page.getByRole('img', { name: 'QR code para conectar o WhatsApp da Coxia' })).toBeVisible();
    await snap(page, 'whatsapp-down.png', { fullPage: true });
  });

  for (const [visao, name, text] of [
    ['mes', 'agenda-month', 'Uso no período'],
    ['trimestre', 'agenda-quarter', 'Uso no período'],
    ['ano', 'agenda-year', 'Uso no período'],
  ] as const) {
    test(`agenda: visão ${visao}`, async ({ page }) => {
      await mockApi(page);
      await page.goto(`/agenda?visao=${visao}`);
      await expect(page.getByText(text).first()).toBeVisible();
      await snap(page, `${name}.png`, { fullPage: true });
    });
  }

  test('lembretes', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await expect(page.getByText('Pagar Energia elétrica')).toBeVisible();
    await expect(page.getByText('Reunião com a Secretaria de Cultura')).toBeVisible();
    await snap(page, 'reminders.png', { fullPage: true });
  });

  test('calendário', async ({ page }) => {
    await mockApi(page);
    await page.goto('/calendario');
    await expect(page.getByRole('heading', { name: 'Calendário.' })).toBeVisible();
    await expect(page.getByText('Reunião com a Secretaria de Cultura').first()).toBeVisible();
    await snap(page, 'calendar.png', { fullPage: true });
  });

  test('lembretes: calendário do mês', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes?visao=mes');
    await expect(page.getByRole('heading', { name: 'Sexta-feira, 6 de novembro' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Reunião com a Secretaria de Cultura/ }).last()).toBeVisible();
    await snap(page, 'team-calendar-month.png', { fullPage: true });
  });

  test('compromisso: formulário', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: 'Novo compromisso' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo compromisso' });
    await dialog.getByLabel('Título').fill('Reunião com a Secretaria de Cultura');
    await dialog.getByLabel('Local (opcional)').fill('Secretaria de Cultura');
    await expect(dialog.getByRole('checkbox', { name: 'Ana Admin' })).toBeChecked();
    await snap(page, 'appointment-form.png');
  });

  test('compromisso: detalhe', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: /Reunião com a Secretaria de Cultura/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Reunião com a Secretaria de Cultura' });
    await expect(dialog.getByText('Marina (patrocínio)')).toBeVisible();
    await snap(page, 'appointment-detail.png');
  });

  test('lembretes: ligar para um contato', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: 'Novo lembrete' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo lembrete' });
    await dialog.getByRole('radio', { name: 'Ligar' }).click();
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await expect(dialog.getByText('Ana Admin · +55 11 90000-1111')).toBeVisible();
    await snap(page, 'reminder-form.png');
  });

  test('contas: editar valor', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas');
    await page.getByRole('button', { name: 'Editar Energia elétrica' }).click();
    await expect(page.getByLabel('Valor (R$)')).toHaveValue('320,00');
    await expect(page.getByLabel('Multa por atraso (R$, opcional)')).toBeVisible();
    await snap(page, 'bill-form.png');
  });

  test('agenda: reserva recorrente', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByLabel('Atividade').fill('Aulas de dança');
    await dialog.getByRole('radio', { name: 'Sim, toda semana' }).click();
    await dialog.getByRole('button', { name: 'segunda' }).click();
    await dialog.getByRole('button', { name: 'quarta' }).click();
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    await dialog.getByLabel('Nome do responsável').fill('Coletivo Lume');
    await dialog.getByLabel('WhatsApp do responsável').fill('11 98765-1111');
    await snap(page, 'booking-recurring.png');
  });

  test('financeiro: visão unificada do ano', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas');
    await expect(page.getByRole('heading', { name: 'Financeiro.' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Novembro \(mês atual\)/ })).toBeVisible();
    await snap(page, 'finance-overview.png', { fullPage: true });
  });

  test('financeiro: calendário do mês', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('radio', { name: 'Mês', exact: true }).click();
    await expect(page.getByRole('button', { name: /Equipamento de som/ }).last()).toBeVisible();
    await snap(page, 'bills-calendar.png', { fullPage: true });
  });

  test('financeiro: detalhe da conta', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('tabpanel').getByRole('button', { name: 'Equipamento de som', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Equipamento de som' }).getByText('Parcelas restantes')).toBeVisible();
    await snap(page, 'bill-details.png');
  });

  test('contas: nova conta (tipo e categoria)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Nova conta' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova conta' });
    await dialog.getByLabel('Nome').fill('Aluguel do depósito');
    await expect(dialog.getByLabel('Categoria', { exact: true })).toHaveValue('ec1');
    await snap(page, 'bill-form-new.png');
  });

  test('contas: categorias', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Categorias' }).click();
    await expect(page.getByRole('dialog', { name: 'Categorias de gasto' }).getByText('Manutenção', { exact: true })).toBeVisible();
    await snap(page, 'expense-categories.png');
  });

  test('projetos: novo projeto', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    await page.getByRole('button', { name: 'Novo projeto' }).click();
    await page.getByRole('dialog', { name: 'Novo projeto' }).getByLabel('Nome do projeto').fill('Mostra de Inverno');
    await snap(page, 'project-new.png');
  });

  test('residentes', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes');
    await expect(page.getByText('Coletivo Lume')).toBeVisible();
    await snap(page, 'residents.png', { fullPage: true });
  });

  test('residente: detalhe', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes/rs1');
    await expect(page.getByRole('heading', { name: 'Coletivo Lume.' })).toBeVisible();
    await snap(page, 'resident-detail.png', { fullPage: true });
  });

  test('residente: cadastro', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes');
    await page.getByRole('button', { name: 'Novo residente' }).click();
    await page.getByRole('dialog', { name: 'Novo residente' }).getByLabel('Nome').fill('Cia. Sopro');
    await snap(page, 'resident-form.png');
  });

  test('contatos', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contatos');
    await expect(page.getByText('Carla (iluminação)')).toBeVisible();
    await snap(page, 'contacts.png', { fullPage: true });
  });

  test('contatos: detalhe', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contatos');
    await page.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Carla (iluminação)' });
    await expect(dialog.getByText('Festival 2025')).toBeVisible();
    await snap(page, 'contact-dialog.png');
  });

  test('salas', async ({ page }) => {
    await mockApi(page);
    await page.goto('/salas');
    await expect(page.getByRole('img', { name: 'Foto de Sala Grande' })).toBeVisible();
    await snap(page, 'rooms.png', { fullPage: true });
  });

  test('salas: cadastro', async ({ page }) => {
    await mockApi(page);
    await page.goto('/salas');
    await page.getByRole('button', { name: 'Nova sala' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova sala' });
    await dialog.getByLabel('Nome').fill('Estúdio');
    await dialog.getByRole('radio', { name: 'Ameixa' }).click();
    await dialog.getByRole('radio', { name: 'Piano' }).click();
    await snap(page, 'room-form.png');
  });

  test('eventos', async ({ page }) => {
    await mockApi(page);
    await page.goto('/eventos');
    await expect(page.getByText('Feira de Primavera')).toBeVisible();
    await snap(page, 'events.png', { fullPage: true });
  });

  test('evento: feirantes, café, público e avaliações', async ({ page }) => {
    await mockApi(page);
    await page.goto('/eventos/he1');
    await expect(page.getByText('Feira linda, voltarei com as amigas!')).toBeVisible();
    await snap(page, 'event-detail.png', { fullPage: true });
  });

  test('presença', async ({ page }) => {
    await mockApi(page);
    await page.goto('/presenca');
    await expect(page.getByRole('button', { name: 'Manhã, hoje: presente' })).toBeVisible();
    await snap(page, 'attendance.png', { fullPage: true });
  });

  for (const [path, heading, name] of [
    ['/projetos', 'Projetos em movimento.', 'projects'],
    ['/agenda', 'Reservas.', 'agenda'],
    ['/salas', 'Salas.', 'rooms'],
    ['/contatos', 'Contatos.', 'contacts'],
    ['/contas/2026-11', 'Novembro de 2026.', 'bills'],
    ['/lembretes', 'Lembretes.', 'reminders'],
  ] as const) {
    test(`estado vazio: ${name}`, async ({ page }) => {
      await mockApi(page, { data: 'empty' });
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await snap(page, `${name}-empty.png`, { fullPage: true });
    });
  }
});

test.describe('interação acessível', () => {
  test('troca de tema por teclado persiste após recarregar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/configuracoes');
    const main = page.getByRole('main');
    const dark = main.getByRole('radio', { name: 'Escuro' });
    await dark.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(main.getByRole('radio', { name: 'Escuro' })).toHaveAttribute('aria-checked', 'true');
  });

  test('diálogo fecha com Esc e devolve o foco', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    const open = page.getByRole('button', { name: 'Nova reserva' });
    await open.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('perfil leitura não vê ações de escrita', async ({ page }) => {
    await mockApi(page, { role: 'viewer' });
    await page.goto('/contas/2026-11');
    await expect(page.getByRole('tabpanel').getByText('Água', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pagar' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nova conta' })).toHaveCount(0);
    await page.goto('/agenda');
    await expect(page.getByRole('button', { name: 'Nova reserva' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar' })).toHaveCount(0);
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      await page.goto('/agenda?visao=mes');
      await expect(page.getByRole('button', { name: /Ensaio geral/ })).toBeDisabled();
    }
  });

  test('aprovar sugestão envia a decisão para a API', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    const item = page.getByRole('listitem').filter({ hasText: 'Ver a luz do palco' });
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects/p1/tasks/t4') && r.method() === 'PATCH'),
      item.getByRole('button', { name: 'Aprovar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ status: 'open' });
    expect(req.headers()['idempotency-key']).toBeTruthy();
  });

  test('perfil leitura vê a revisão, mas sem ações', async ({ page }) => {
    await mockApi(page, { role: 'viewer' });
    await page.goto('/projetos/p1');
    // A tarefa sugerida também aparece na tabela de Tarefas do projeto.
    await expect(page.getByText('Ver a luz do palco', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    for (const name of ['Aprovar', 'Validar pagamento', 'Concluir', 'Encerrar projeto', 'Marcar paga', 'Nova']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
  });

  test('cartão do projeto navega pelo teclado', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    const link = page.getByRole('link', { name: /XPO/ });
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/projetos\/p1$/);
    await expect(page.getByRole('heading', { name: 'XPO', level: 1 })).toBeVisible();
  });

  test('sem rolagem horizontal', async ({ page }) => {
    await mockApi(page);
    for (const path of ['/', '/projetos', '/projetos/p1', '/projetos/p3', '/agenda', '/agenda?visao=mes', '/agenda?visao=ano', '/salas', '/contatos', '/contas', '/contas/2026-11', '/lembretes', '/calendario', '/residentes', '/residentes/rs1', '/orcamentos', '/whatsapp', '/configuracoes']) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });

  test('reprocessar mensagem com falha chama a API', async ({ page }) => {
    await mockApi(page);
    await page.goto('/whatsapp');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/ops/messages/fm1/retry') && r.method() === 'POST'),
      page.getByRole('button', { name: 'Reprocessar' }).click(),
    ]);
    expect(req.headers()['idempotency-key']).toBeTruthy();
  });

  test('página WhatsApp só para administração; "Sair" para todos', async ({ page }) => {
    await mockApi(page, { role: 'staff' });
    await page.goto('/configuracoes');
    await expect(page.getByRole('button', { name: 'Sair' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /WhatsApp/ })).toHaveCount(0);
    await page.goto('/whatsapp');
    await expect(page).toHaveURL(/\/$/);
  });

  test('WhatsApp tem página própria: menu e atalho em Configurações', async ({ page }) => {
    await mockApi(page);
    await page.goto('/configuracoes');
    await expect(page.getByText('Envios que não saíram')).toHaveCount(0);
    await page.getByRole('main').getByRole('link', { name: /WhatsApp da Coxia/ }).click();
    await expect(page).toHaveURL(/\/whatsapp$/);
    await expect(page.getByRole('heading', { name: 'WhatsApp.', level: 1 })).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
      const menu = page.getByRole('complementary', { name: 'Menu principal' });
      await expect(menu.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('aria-current', 'page');
    }
  });

  test('no celular, Configurações fica a um toque no cabeçalho', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 1024, 'só no celular');
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('link', { name: 'Configurações' }).click();
    await expect(page).toHaveURL(/\/configuracoes$/);
  });

  test('alvos de toque têm pelo menos 44px no celular', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 1024, 'só no celular');
    await mockApi(page);
    for (const path of ['/', '/projetos', '/projetos/p1', '/agenda', '/agenda?visao=mes', '/agenda?visao=ano', '/salas', '/contatos', '/contas', '/contas/2026-11', '/lembretes', '/calendario', '/residentes', '/residentes/rs1', '/orcamentos', '/whatsapp', '/configuracoes']) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('header a, header button, main a, main button, main summary, nav a')]
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0 && r.height < 43.5)
          .map(({ el, r }) => `${(el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30)} (${Math.round(r.height)}px)`),
      );
      expect(small, path).toEqual([]);
    }
  });

  test('cadastrar sala envia situação, cor, ícone e horário', async ({ page }) => {
    await mockApi(page);
    await page.goto('/salas');
    await page.getByRole('button', { name: 'Nova sala' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova sala' });
    await dialog.getByLabel('Nome').fill('Estúdio');
    await dialog.getByLabel('Descrição').fill('Com piano');
    await dialog.getByRole('radio', { name: /Alugada mensal/ }).click();
    await dialog.getByRole('radio', { name: 'Ameixa' }).click();
    await dialog.getByRole('radio', { name: 'Piano' }).click();
    await dialog.getByRole('button', { name: 'sábado' }).click(); // tira o sábado
    await dialog.getByLabel('Valor (R$)').fill('1.500,00'); // alugada mensal: valor do aluguel
    // Alugada para uma residente: não aparece no site.
    await expect(dialog.getByRole('checkbox', { name: 'Mostrar no site casakaju.com' })).toBeChecked();
    await dialog.getByRole('checkbox', { name: 'Mostrar no site casakaju.com' }).click();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/spaces') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar sala' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      name: 'Estúdio',
      description: 'Com piano',
      status: 'monthly_rental',
      color: 'ameixa',
      icon: 'piano',
      hourlyRateCents: null,
      periodRateCents: null,
      rentAmountCents: 150000,
      rentDueDay: 10,
      tenantName: null,
      showOnSite: false,
      availability: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensAt: '08:00', closesAt: '22:00' })),
    });
    await expect(dialog).toBeHidden();
  });

  test('só a administração cadastra e edita salas', async ({ page }) => {
    await mockApi(page, { role: 'staff' });
    await page.goto('/salas');
    await expect(page.getByRole('heading', { name: 'Sala Grande' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nova sala' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Editar/ })).toHaveCount(0);
  });

  test('nova reserva só oferece salas disponíveis', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const options = await page.getByRole('dialog').getByLabel('Sala').locator('option').allTextContents();
    expect(options).toEqual(['Sala Grande', 'Sala Média', 'Sala Pequena']);
    // Sala com preço da hora: a locação já aparece calculada (14h–17h na Sala Grande, R$ 120/h).
    await expect(page.getByRole('dialog').getByText(/Locação: 2h × R\$\s120,00 = R\$\s240,00/)).toBeVisible();
  });

  test('visão da agenda fica no endereço e navega por período', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await expect(page.getByRole('radio', { name: 'Semana' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('radio', { name: 'Trimestre' }).click();
    await expect(page).toHaveURL(/visao=trimestre/);
    await expect(page.getByRole('heading', { name: /4º trimestre de 2026/ })).toBeVisible();
    await page.getByRole('button', { name: 'Próximo trimestre' }).click();
    await expect(page.getByRole('heading', { name: /1º trimestre de 2027/ })).toBeVisible();
    await page.getByRole('button', { name: 'Hoje' }).click();
    // Dia escolhido mostra as reservas e leva à semana.
    await page.getByRole('button', { name: /^12 de novembro: 4 reservas/ }).click();
    await expect(page.getByRole('heading', { name: /quinta-feira, 12 de novembro/i })).toBeVisible();
    await expect(page.getByText('Oficina de máscaras')).toBeVisible();
    await page.getByRole('button', { name: 'Ver semana' }).click();
    await expect(page).not.toHaveURL(/visao=/);
    await expect(page.getByRole('heading', { name: 'Semana de 09/11 a 15/11' })).toBeVisible();
  });

  test('WhatsApp desconectado: código de pareamento usa o número da Coxia', async ({ page }) => {
    await mockApi(page, { opsDown: true });
    await page.goto('/whatsapp');
    const field = page.getByLabel('Número do WhatsApp da Coxia');
    await expect(field).toHaveValue('5511900000000');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/whatsapp/phone-code') && r.method() === 'POST'),
      page.getByRole('button', { name: 'Gerar código' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ phone: '5511900000000' });
    await expect(page.getByText('A1B2-C3D4')).toBeVisible();
  });

  test('contatos: busca sem acento, filtro por grupo e edição do nome', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contatos');
    await page.getByLabel('Buscar por nome ou telefone').fill('joao');
    await expect(page.getByText('1 contato')).toBeVisible();
    await expect(page.getByRole('button', { name: /João Paulo/ })).toBeVisible();
    await page.getByLabel('Buscar por nome ou telefone').fill('');
    await page.getByLabel('Grupo').selectOption({ label: 'Produção geral (1)' });
    await expect(page.getByText('1 contato')).toBeVisible();
    await expect(page.getByRole('button', { name: /Ana Admin/ })).toBeVisible();

    await page.getByRole('button', { name: /Ana Admin/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Nome').fill('Ana (direção)');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/contacts/k3') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ name: 'Ana (direção)', notes: null, typeId: null });
  });

  test('perfil leitura não vê Contatos', async ({ page }) => {
    await mockApi(page, { role: 'viewer' });
    await page.goto('/');
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('link', { name: /Contatos/ })).toHaveCount(0);
  });

  test('lembrete "ligar para" envia tipo, contato, horário e quem recebe', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: 'Novo lembrete' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo lembrete' });
    await dialog.getByRole('radio', { name: 'Ligar' }).click();
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await dialog.getByLabel('Data').fill('2026-11-06');
    await dialog.getByLabel('Hora').fill('14:00');
    await dialog.getByLabel('Repetir').selectOption('weekdays');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/reminders') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Criar lembrete' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      type: 'call',
      title: null,
      message: null,
      dueAt: '2026-11-06T14:00:00-03:00',
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
      recipientPhones: ['5511900001111'],
      contactId: 'k2',
      personName: null,
      personPhone: null,
      projectId: null,
    });
  });

  test('compromisso com uma pessoa da equipe, contato e pessoa de fora', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: 'Novo compromisso' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo compromisso' });
    await dialog.getByRole('radio', { name: 'Visita' }).click();
    await dialog.getByLabel('Título').fill('Visita ao teatro municipal');
    await dialog.getByLabel('Data').fill('2026-11-10');
    await dialog.getByLabel('Início').fill('15:00');
    await expect(dialog.getByLabel('Fim')).toHaveValue('16:00');
    await dialog.getByLabel('Local (opcional)').fill('Teatro Municipal');
    // Só o Bruno vai.
    await dialog.getByRole('checkbox', { name: 'Ana Admin' }).uncheck();
    await dialog.getByRole('checkbox', { name: 'Bruno Lima' }).check();
    await expect(dialog.getByText('Julia Rocha (sem WhatsApp: não recebe aviso)')).toBeVisible();
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await dialog.getByLabel('Nome', { exact: true }).fill('Marina (patrocínio)');
    await dialog.getByLabel('Telefone (opcional)').fill('11 98888-0000');
    await dialog.getByRole('button', { name: 'Adicionar' }).click();
    await expect(dialog.getByRole('button', { name: 'Tirar Marina (patrocínio)' })).toBeVisible();
    await dialog.getByLabel('Aviso pelo WhatsApp').selectOption('30');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/appointments') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Marcar compromisso' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      kind: 'visit',
      title: 'Visita ao teatro municipal',
      location: 'Teatro Municipal',
      notes: null,
      startAt: '2026-11-10T15:00:00-03:00',
      endAt: '2026-11-10T16:00:00-03:00',
      allTeam: false,
      memberIds: ['mb2'],
      contactIds: ['k2'],
      guests: [{ name: 'Marina (patrocínio)', phone: '11 98888-0000' }],
      notifyMinutesBefore: 30,
      projectId: null,
    });
  });

  test('compromisso: editar para toda a equipe e cancelar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('button', { name: /Reunião com a Secretaria de Cultura/ }).first().click();
    await page.getByRole('dialog', { name: 'Reunião com a Secretaria de Cultura' }).getByRole('button', { name: 'Editar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar compromisso' });
    await expect(dialog.getByLabel('Título')).toHaveValue('Reunião com a Secretaria de Cultura');
    await dialog.getByRole('radio', { name: 'Toda a equipe' }).click();
    const [put] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/appointments/ap1') && r.method() === 'PUT'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(put.postDataJSON()).toMatchObject({
      allTeam: true,
      memberIds: [],
      contactIds: ['k2'],
      guests: [{ name: 'Marina (patrocínio)', phone: '5511988880000' }],
      startAt: '2026-11-06T14:00:00-03:00',
      endAt: '2026-11-06T15:30:00-03:00',
      notifyMinutesBefore: 60,
    });

    await page.getByRole('button', { name: /Reunião com a Secretaria de Cultura/ }).first().click();
    const detail = page.getByRole('dialog', { name: 'Reunião com a Secretaria de Cultura' });
    await detail.getByRole('button', { name: 'Cancelar compromisso' }).click();
    await expect(detail.getByText('Cancelar este compromisso?')).toBeVisible();
    const [cancel] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/appointments/ap1/cancel') && r.method() === 'POST'),
      detail.getByRole('button', { name: 'Cancelar compromisso' }).click(),
    ]);
    expect(cancel).toBeTruthy();
  });

  test('avatar: cada pessoa envia a própria foto em Configurações', async ({ page }) => {
    await mockApi(page);
    await page.goto('/configuracoes');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/organization/me/avatar') && r.method() === 'POST'),
      page.getByLabel('Escolher foto').setInputFiles({ name: 'eu.png', mimeType: 'image/png', buffer: PNG }),
    ]);
    expect(req.headers()['content-type']).toBe('image/png');
    await expect(page.getByText('Foto atualizada.')).toBeVisible();
  });

  test('foto da equipe: no compromisso, em "Quem da equipe vai", em "Quem recebe o aviso" e em Contatos', async ({ page }) => {
    await mockApi(page);
    const photos: string[] = [];
    page.on('request', (r) => {
      const m = /\/organization\/users\/(\w+)\/avatar/.exec(r.url());
      if (m) photos.push(m[1]!);
    });
    await page.goto('/lembretes');
    await page.getByRole('button', { name: /Reunião com a Secretaria de Cultura/ }).first().click();
    const detail = page.getByRole('dialog', { name: 'Reunião com a Secretaria de Cultura' });
    await expect(detail.locator('img')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Novo compromisso' }).click();
    await expect(page.getByRole('dialog', { name: 'Novo compromisso' }).getByRole('checkbox', { name: 'Ana Admin' })).toBeChecked();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Novo lembrete' }).click();
    await expect(page.getByRole('dialog', { name: 'Novo lembrete' }).getByRole('checkbox', { name: 'Ana Admin · +55 11 90000-1111' })).toBeChecked();
    await page.keyboard.press('Escape');
    await page.goto('/contatos');
    await expect(page.getByRole('main').getByText('Ana Admin').first()).toBeVisible();
    expect(new Set(photos)).toEqual(new Set(['u1']));
  });

  test('novo projeto: nome no padrão do grupo, todas as administradoras; cria projeto e grupo', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    await page.getByRole('button', { name: 'Novo projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo projeto' });
    await dialog.getByLabel('Nome do projeto').fill('projeto - Mostra de Inverno');
    // O prefixo digitado não se repete: o grupo fica "PROJETO - Mostra de Inverno".
    await expect(dialog.getByText('PROJETO - Mostra de Inverno')).toBeVisible();
    await expect(dialog.getByText('sem telefone: não entra')).toBeVisible();
    await dialog.getByLabel('Orçamento estimado (R$, opcional)').fill('12.000,00');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Criar projeto e grupo' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ title: 'Mostra de Inverno', objective: null, estimatedBudgetCents: 1200000, groupCheckIns: false, startsOn: null });
    await expect(page.getByText('Projeto criado e grupo “PROJETO - Mostra de Inverno” criado no WhatsApp.')).toBeVisible();
    await expect(page).toHaveURL(/\/projetos\/p9$/);
  });

  test('novo projeto com WhatsApp desconectado: cria o projeto e oferece "Criar no WhatsApp"', async ({ page }) => {
    await mockApi(page, { opsDown: true });
    await page.goto('/projetos');
    await page.getByRole('button', { name: 'Novo projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo projeto' });
    await expect(dialog.getByText(/O WhatsApp da Coxia está desconectado/)).toBeVisible();
    await dialog.getByLabel('Nome do projeto').fill('Mostra de Inverno');
    await dialog.getByRole('button', { name: 'Criar projeto' }).click();
    await expect(page.getByText(/O grupo ficou para depois/)).toBeVisible();
    await expect(page).toHaveURL(/\/projetos\/p9$/);
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects/p9/whatsapp-group') && r.method() === 'POST'),
      page.getByRole('button', { name: 'Criar no WhatsApp' }).click(),
    ]);
    expect(req).toBeTruthy();
    await expect(page.getByText('Grupo “PROJETO - Mostra de Inverno” criado no WhatsApp.')).toBeVisible();
  });

  test('documentos do projeto: filtro por tipo, anexar como comprovante e remover', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    const card = page.getByRole('region', { name: 'Documentos do projeto' });
    await expect(card.getByText('rider-tecnico.pdf')).toBeVisible();
    await card.getByRole('radio', { name: /Croquis/ }).click();
    await expect(card.getByText('croqui-palco.png')).toBeVisible();
    await expect(card.getByText('rider-tecnico.pdf')).toHaveCount(0);
    await card.getByRole('radio', { name: 'Todos' }).click();

    await card.getByLabel('Escolher documentos').setInputFiles({ name: 'nota-som.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nota') });
    // "nota" no nome já sugere comprovante; dá para trocar.
    await expect(card.getByLabel('Tipo de nota-som.pdf')).toHaveValue('receipt');
    const [up] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/projects/p1/documents?kind=receipt') && r.method() === 'POST'),
      card.getByRole('button', { name: 'Enviar documento' }).click(),
    ]);
    expect(up.headers()['content-type']).toBe('application/pdf');
    expect(up.headers()['x-file-name']).toBe('nota-som.pdf');

    const [del] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects/p1/documents/d2') && r.method() === 'DELETE'),
      card.getByRole('button', { name: 'Remover croqui-palco.png' }).click(),
    ]);
    expect(del).toBeTruthy();
  });

  test('editar projeto: nome, objetivo, orçamento e mais documentos', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    await page.getByRole('button', { name: 'Editar projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar XPO' });
    await dialog.getByLabel('Objetivo (opcional)').fill('Mostra de fim de ano dos alunos de dança');
    await dialog.getByLabel('Orçamento estimado (R$, opcional)').fill('9.000,00');
    await dialog.getByLabel('Data de início (opcional)').fill('2026-12-01');
    await dialog.getByLabel('Escolher documentos').setInputFiles({ name: 'croqui-salao.png', mimeType: 'image/png', buffer: PNG });
    await expect(dialog.getByLabel('Tipo de croqui-salao.png')).toHaveValue('sketch');
    const patch = page.waitForRequest((r) => r.url().endsWith('/projects/p1') && r.method() === 'PATCH');
    const upload = page.waitForRequest((r) => r.url().includes('/projects/p1/documents?kind=sketch') && r.method() === 'POST');
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    expect((await patch).postDataJSON()).toEqual({ title: 'XPO', objective: 'Mostra de fim de ano dos alunos de dança', estimatedBudgetCents: 900000, groupCheckIns: true, startsOn: '2026-12-01' });
    expect(await upload).toBeTruthy();
  });

  test('novo projeto com documentos: sobem depois da criação, com o tipo de cada um', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    await page.getByRole('button', { name: 'Novo projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo projeto' });
    await dialog.getByLabel('Nome do projeto').fill('Mostra de Inverno');
    await dialog.getByLabel('Escolher documentos').setInputFiles([
      { name: 'briefing.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a') },
      { name: 'planta-palco.png', mimeType: 'image/png', buffer: PNG },
    ]);
    await expect(dialog.getByLabel('Tipo de planta-palco.png')).toHaveValue('sketch');
    await dialog.getByLabel('Tipo de briefing.pdf').selectOption('document');
    const doc = page.waitForRequest((r) => r.url().includes('/projects/p9/documents?kind=document') && r.method() === 'POST');
    const sketch = page.waitForRequest((r) => r.url().includes('/projects/p9/documents?kind=sketch') && r.method() === 'POST');
    await dialog.getByRole('button', { name: 'Criar projeto e grupo' }).click();
    expect((await doc).headers()['x-file-name']).toBe('briefing.pdf');
    expect((await sketch).headers()['x-file-name']).toBe('planta-palco.png');
  });

  test('projetos em abas: em andamento, aguardando (início no futuro) e encerrados', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos');
    const tabs = page.getByRole('tablist', { name: 'Situação dos projetos' });
    await expect(tabs.getByRole('tab', { name: 'Em andamento (2)' })).toHaveAttribute('aria-selected', 'true');
    const panel = page.getByRole('tabpanel');
    // Já começou (início no passado) conta como em andamento.
    await expect(panel.getByRole('link', { name: /XPO/ })).toBeVisible();
    await expect(panel.getByRole('link', { name: /Mostra de Dança/ })).toBeVisible();
    await expect(panel.getByRole('link', { name: /Festival de Verão/ })).toHaveCount(0);
    await expect(panel.getByRole('link', { name: /Sarau de Verão/ })).toHaveCount(0);

    await tabs.getByRole('tab', { name: 'Aguardando (1)' }).click();
    await expect(page).toHaveURL(/\?aba=aguardando$/);
    await expect(panel.getByRole('link', { name: /Festival de Verão/ })).toBeVisible();
    await expect(panel.getByText('Começa em 01/12/2026')).toBeVisible();
    await expect(panel.getByRole('link', { name: /XPO/ })).toHaveCount(0);

    await tabs.getByRole('tab', { name: 'Encerrados (1)' }).click();
    await expect(panel.getByRole('link', { name: /Sarau de Verão/ })).toBeVisible();
    await expect(panel.getByRole('link', { name: /Festival de Verão/ })).toHaveCount(0);

    await page.goto('/projetos?aba=aguardando');
    await expect(tabs.getByRole('tab', { name: 'Aguardando (1)' })).toHaveAttribute('aria-selected', 'true');
  });

  test('excluir projeto: pede confirmação, apaga e volta para a lista', async ({ page }) => {
    await mockApi(page);
    await page.goto('/projetos/p1');
    await page.getByRole('button', { name: 'Excluir projeto' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir XPO?' });
    await expect(dialog.getByText('Não dá para desfazer.', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole('button', { name: 'Excluir projeto' }).click();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects/p1') && r.method() === 'DELETE'),
      page.getByRole('dialog', { name: 'Excluir XPO?' }).getByRole('button', { name: 'Excluir projeto' }).click(),
    ]);
    expect(req).toBeTruthy();
    await expect(page.getByText('XPO excluído.')).toBeVisible();
    await expect(page).toHaveURL(/\/projetos$/);
  });

  test('excluir conta: pede confirmação (suspender guarda o histórico) e apaga', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas');
    await page.getByRole('button', { name: 'Excluir Aluguel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Excluir Aluguel?' });
    await expect(dialog.getByText('Saem junto com a conta:')).toBeVisible();
    await expect(dialog.getByText('1 pagamento registrado', { exact: false })).toBeVisible();
    await expect(dialog.getByText('use “Suspender”', { exact: false })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toHaveCount(0);

    await page.getByRole('button', { name: 'Excluir Aluguel' }).click();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills/rb1') && r.method() === 'DELETE'),
      page.getByRole('dialog', { name: 'Excluir Aluguel?' }).getByRole('button', { name: 'Excluir conta' }).click(),
    ]);
    expect(req).toBeTruthy();
    await expect(page.getByText('Aluguel excluída.')).toBeVisible();
  });

  test('excluir conta: só administração vê o botão', async ({ page }) => {
    await mockApi(page, { role: 'staff' });
    await page.goto('/contas');
    await expect(page.getByRole('button', { name: /^Excluir / })).toHaveCount(0);
  });

  test('orçamentos do site: abas por situação, detalhe, mudar situação e anotar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/orcamentos');
    const tabs = page.getByRole('tablist', { name: 'Situação dos orçamentos' });
    await expect(tabs.getByRole('tab', { name: 'Novos (2)' })).toHaveAttribute('aria-selected', 'true');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText('Pedro Alves')).toHaveCount(0);
    await expect(panel.getByText('Teatro · Figurino, Adereços · para 20/12/2026')).toBeVisible();

    await panel.getByRole('button', { name: /Marina Lopes/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Marina Lopes' });
    await expect(dialog.getByText('marina@exemplo.com')).toBeVisible();
    // "Aprovado" só pelo "Promover a projeto".
    await expect(dialog.getByRole('button', { name: 'Aprovado' })).toHaveCount(0);
    await dialog.getByLabel('Anotações da equipe').fill('Ligar na segunda');
    const notes = page.waitForRequest((r) => r.url().endsWith('/quote-requests/q1') && r.method() === 'PATCH');
    await dialog.getByRole('button', { name: 'Salvar anotações' }).click();
    expect((await notes).postDataJSON()).toEqual({ notes: 'Ligar na segunda' });

    const move = page.waitForRequest((r) => r.url().endsWith('/quote-requests/q1') && r.method() === 'PATCH' && r.postDataJSON().status);
    await dialog.getByRole('button', { name: 'Em conversa' }).click();
    expect((await move).postDataJSON()).toEqual({ status: 'contacted' });
    await expect(page.getByText('Orçamento movido para “Em conversa”.')).toBeVisible();

    await tabs.getByRole('tab', { name: 'Em conversa (1)' }).click();
    await expect(page).toHaveURL(/\?situacao=contacted$/);
    await expect(panel.getByRole('button', { name: /Pedro Alves/ })).toBeVisible();

    await tabs.getByRole('tab', { name: 'Aprovados (1)' }).click();
    await expect(panel.getByText('Projeto: XPO')).toBeVisible();
    await panel.getByRole('button', { name: /Cia\. Ventania/ }).click();
    const approved = page.getByRole('dialog', { name: 'Cia. Ventania' });
    await expect(approved.getByRole('button', { name: 'Promover a projeto' })).toHaveCount(0);
    await approved.getByRole('link', { name: 'Abrir projeto' }).click();
    await expect(page).toHaveURL(/\/projetos\/p1$/);
  });

  test('promover a projeto: o formulário de projeto já vem com o orçamento e o projeto mostra o cliente', async ({ page }) => {
    await mockApi(page);
    await page.route(/\/projects\/p9$/, (route) =>
      route.fulfill({
        json: {
          ...PROJECT_XPO,
          id: 'p9',
          title: 'Figurino - Marina Lopes',
          groupName: 'PROJETO - Figurino - Marina Lopes',
          quoteRequest: { id: 'q1', name: 'Marina Lopes', phone: '5541988887777', email: 'marina@exemplo.com', segment: 'theater', services: ['costume', 'props'], neededBy: '2026-12-20', createdAt: '2026-11-06T13:20:00Z' },
        },
      }),
    );
    await page.goto('/orcamentos');
    await page.getByRole('tabpanel').getByRole('button', { name: /Marina Lopes/ }).click();
    await page.getByRole('dialog', { name: 'Marina Lopes' }).getByRole('button', { name: 'Promover a projeto' }).click();

    const dialog = page.getByRole('dialog', { name: 'Promover a projeto' });
    await expect(dialog.getByText('Orçamento de Marina Lopes', { exact: false })).toBeVisible();
    await expect(dialog.getByLabel('Nome do projeto')).toHaveValue('Figurino - Marina Lopes');
    await expect(dialog.getByLabel('Objetivo (opcional)')).toHaveValue(/Cliente: Marina Lopes · Segmento: Teatro/);
    await dialog.getByLabel('Orçamento estimado (R$, opcional)').fill('4.500,00');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/projects') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Criar projeto e grupo' }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ title: 'Figurino - Marina Lopes', estimatedBudgetCents: 450000, quoteRequestId: 'q1' });
    await expect(page).toHaveURL(/\/projetos\/p9$/);
    const client = page.getByRole('region', { name: 'Cliente' });
    await expect(client.getByText('marina@exemplo.com')).toBeVisible();
    await expect(client.getByText('20/12/2026')).toBeVisible();
  });

  test('orçamento pela página da sala no site: lista e detalhe mostram o espaço', async ({ page }) => {
    await mockApi(page);
    await page.goto('/orcamentos');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText('Audiovisual · Estúdio Fotográfico')).toBeVisible();
    await panel.getByRole('button', { name: /Estúdio Lume/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Estúdio Lume' });
    await expect(dialog.getByText('Espaço', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Estúdio Fotográfico', { exact: true })).toBeVisible();
  });

  test('orçamentos: vazio explica de onde vêm; atalho em Contatos', async ({ page }) => {
    await mockApi(page, { data: 'empty' });
    await page.goto('/orcamentos');
    await expect(page.getByText('Nenhum orçamento ainda')).toBeVisible();
    await page.goto('/contatos');
    await page.getByRole('main').getByRole('link', { name: 'Orçamentos' }).click();
    await expect(page).toHaveURL(/\/orcamentos$/);
  });

  test('orçamentos: perfil leitura não tem Orçamentos no menu', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, 'menu lateral só no computador');
    await mockApi(page, { role: 'viewer' });
    await page.goto('/');
    const menu = page.getByRole('complementary', { name: 'Menu principal' });
    await expect(menu.getByRole('link', { name: 'Projetos' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Orçamentos' })).toHaveCount(0);
  });

  test('novo contato: cadastra; número já existente avisa', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contatos');
    await page.getByRole('button', { name: 'Novo contato' }).click();
    let dialog = page.getByRole('dialog', { name: 'Novo contato' });
    await dialog.getByLabel('Nome').fill('Carla de novo');
    await fillPhone(dialog.getByLabel('WhatsApp'), '11 98765-0002');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Este número já está nos contatos');
    await fillPhone(dialog.getByLabel('WhatsApp'), '11 98888-0000');
    await dialog.getByLabel('Nome').fill('Marina (patrocínio)');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/contacts') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ name: 'Marina (patrocínio)', phone: '+5511988880000', notes: null, typeId: null });
    await expect(page.getByText('Contato cadastrado.')).toBeVisible();
  });

  test('residentes: lista com situação e filtro de status; cadastro com foto e contrato', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes');
    await expect(page.getByText('Pagamento atrasado')).toBeVisible();
    await expect(page.getByText('Grupo Vozes')).toHaveCount(0);
    await page.getByRole('radio', { name: /Desabilitados/ }).click();
    await expect(page.getByText('Grupo Vozes')).toBeVisible();

    await page.getByRole('button', { name: 'Novo residente' }).click();
    const dialog = page.getByRole('dialog', { name: 'Novo residente' });
    await dialog.getByLabel('Nome').fill('Cia. Sopro');
    await fillPhone(dialog.getByLabel('WhatsApp'), '11 97777-1234');
    await dialog.getByLabel('Instagram (opcional)').fill('@ciasopro');
    await dialog.getByLabel('E-mail', { exact: true }).fill('oi@sopro.art');
    await dialog.getByLabel('Descrição (opcional)').fill('Companhia de circo.');
    await dialog.getByLabel('Dia de pagamento (opcional)').fill('10');
    await dialog.getByLabel('Foto (opcional)').setInputFiles({ name: 'sopro.png', mimeType: 'image/png', buffer: PNG });
    await dialog.getByLabel('Contrato (opcional)').setInputFiles({ name: 'contrato-sopro.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 contrato') });
    const created = page.waitForRequest((r) => r.url().endsWith('/residents') && r.method() === 'POST');
    const photo = page.waitForRequest((r) => r.url().endsWith('/residents/rs9/photo') && r.method() === 'POST');
    const contract = page.waitForRequest((r) => r.url().endsWith('/residents/rs9/contract') && r.method() === 'POST');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    expect((await created).postDataJSON()).toEqual({
      name: 'Cia. Sopro',
      phone: '+5511977771234',
      instagram: '@ciasopro',
      email: 'oi@sopro.art',
      description: 'Companhia de circo.',
      status: 'active',
      paymentDay: 10,
    });
    expect((await photo).headers()['content-type']).toBe('image/png');
    const c = await contract;
    expect(c.headers()['content-type']).toBe('application/pdf');
    expect(c.headers()['x-file-name']).toBe('contrato-sopro.pdf');
  });

  test('residente: detalhe com locações, programação, pagamentos, entrada e dias; registrar pagamento', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes/rs1');
    await expect(page.getByText('seg, qua, sex · 19h–21h')).toBeVisible();
    await expect(page.getByText('Sala Grande', { exact: true })).toBeVisible();
    await expect(page.getByText('Setembro de 2026').first()).toBeVisible();
    await expect(page.getByText('Pagou nos dias 5, 6')).toBeVisible();
    await expect(page.getByRole('link', { name: 'coletivolume' })).toHaveAttribute('href', 'https://instagram.com/coletivolume');
    await page.getByRole('button', { name: 'Registrar pagamento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova entrada' });
    await expect(dialog.getByLabel('Descrição')).toHaveValue('Mensalidade');
    await dialog.getByLabel('Valor (R$)').fill('2.600,00');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/incomes') && r.method() === 'POST'),
      dialog.getByRole('button', { name: /Salvar|Cadastrar|Lançar/ }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ source: 'room_rental', contactId: 'k1', payerName: 'Coletivo Lume', amountCents: 260000 });
  });

  test('calendário: só semana e mês, com as contas; filtros de reuniões e de projeto', async ({ page }) => {
    await mockApi(page);
    await page.goto('/calendario');
    await expect(page.getByRole('radio', { name: 'Mês' })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Trimestre' })).toHaveCount(0);
    await expect(page.getByText('Pagar Água').first()).toBeVisible();
    await expect(page.getByText('Visita técnica do som').first()).toBeVisible();

    await page.getByRole('radio', { name: 'Reuniões' }).click();
    await expect(page.getByText('Reunião com a Secretaria de Cultura').first()).toBeVisible();
    await expect(page.getByText('Visita técnica do som')).toHaveCount(0);
    await expect(page.getByText('Ligar para Carla (iluminação)')).toHaveCount(0);

    await page.getByRole('radio', { name: 'Tudo' }).click();
    await page.getByRole('combobox', { name: 'Projeto' }).fill('xpo');
    await page.getByRole('option', { name: 'XPO' }).click();
    await expect(page.getByText('Reunião com a Secretaria de Cultura').first()).toBeVisible();
    await expect(page.getByText('Enviar o dossiê para a XPO').first()).toBeVisible();
    await expect(page.getByText('Visita técnica do som')).toHaveCount(0);
    await expect(page.getByText('Deixar a chave com o Seu João')).toHaveCount(0);
    await page.getByRole('button', { name: 'Tirar o projeto XPO' }).click();
    await expect(page.getByText('Visita técnica do som').first()).toBeVisible();
  });

  test('compromisso e lembrete com projeto', async ({ page }) => {
    await mockApi(page);
    await page.goto('/calendario');
    await page.getByRole('button', { name: 'Novo compromisso' }).click();
    let dialog = page.getByRole('dialog', { name: 'Novo compromisso' });
    await dialog.getByLabel('Título').fill('Reunião de produção da XPO');
    await dialog.getByRole('combobox', { name: 'Projeto (opcional)' }).fill('xp');
    await dialog.getByRole('option', { name: 'XPO' }).click();
    await expect(dialog.getByRole('button', { name: 'Tirar o projeto XPO' })).toBeVisible();
    let [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/appointments') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Marcar compromisso' }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ title: 'Reunião de produção da XPO', projectId: 'p1' });

    await page.getByRole('button', { name: 'Novo lembrete' }).click();
    dialog = page.getByRole('dialog', { name: 'Novo lembrete' });
    await dialog.getByLabel('O que lembrar').fill('Enviar o rider técnico');
    await dialog.getByRole('combobox', { name: 'Projeto (opcional)' }).fill('mostra');
    await dialog.getByRole('option', { name: 'Mostra de Dança' }).click();
    [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/reminders') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Criar lembrete' }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ title: 'Enviar o rider técnico', projectId: 'p2' });
  });

  test('calendário da equipe: filtro por tipo e "só os meus"', async ({ page }) => {
    await mockApi(page);
    await page.goto('/lembretes');
    await page.getByRole('radio', { name: 'Contas' }).click();
    await expect(page.getByText('Pagar Água')).toBeVisible();
    await expect(page.getByText('Reunião com a Secretaria de Cultura')).toHaveCount(0);
    await page.getByRole('radio', { name: 'Tudo' }).click();
    await page.getByRole('button', { name: 'Só os meus' }).click();
    // A visita é só do Bruno; a reunião é da Ana (quem está logada); o evento é da equipe toda.
    await expect(page.getByText('Visita técnica do som')).toHaveCount(0);
    await expect(page.getByText('Reunião com a Secretaria de Cultura').first()).toBeVisible();
    await expect(page.getByText('Ensaio aberto para apoiadores').first()).toBeVisible();
  });

  test('conta mensal: valor obrigatório quando não é variável', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Nova conta' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova conta' });
    await dialog.getByLabel('Nome').fill('Seguro');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Informe o valor fixo da conta mensal.');
    await dialog.getByLabel('Valor (R$)').fill('189,90');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ name: 'Seguro', estimatedAmountCents: 18990, isVariableAmount: false });
  });

  test('desconectar o WhatsApp pede confirmação', async ({ page }) => {
    await mockApi(page);
    await page.goto('/whatsapp');
    await page.getByRole('button', { name: 'Desconectar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Desconectar o WhatsApp?' });
    await expect(dialog).toBeVisible();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/whatsapp/disconnect') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Desconectar' }).click(),
    ]);
    expect(req).toBeTruthy();
  });

  test('entrada de projeto: envia projeto, valor e data prevista; recebimento pede valor e data', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11?aba=entradas');
    await page.getByRole('button', { name: 'Nova entrada' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova entrada' });
    await dialog.getByLabel('Projeto').selectOption({ label: 'XPO' });
    await dialog.getByLabel('Descrição').fill('Patrocínio — 3ª parcela');
    await dialog.getByLabel('Valor (R$)').fill('5.000,00');
    await dialog.getByLabel('Data prevista de pagamento').fill('2026-12-15');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/incomes') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Lançar entrada' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      source: 'project',
      description: 'Patrocínio — 3ª parcela',
      amountCents: 500000,
      expectedOn: '2026-12-15',
      payerName: null,
      notes: null,
      projectId: 'p1',
      spaceId: null,
      contactId: null,
    });

    await page.getByRole('listitem').filter({ hasText: 'Ensaio fotográfico' }).getByRole('button', { name: 'Recebi' }).click();
    const receive = page.getByRole('dialog', { name: 'Registrar recebimento' });
    await expect(receive.getByLabel('Valor recebido (R$)')).toHaveValue('600,00');
    const [rec] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/incomes/i3/receive') && r.method() === 'POST'),
      receive.getByRole('button', { name: 'Confirmar recebimento' }).click(),
    ]);
    expect(rec.postDataJSON()).toEqual({ amountCents: 60000, receivedOn: '2026-11-06' });
  });

  test('sala alugada: valor, dia e inquilino do aluguel mensal', async ({ page }) => {
    await mockApi(page);
    await page.goto('/salas');
    await page.getByRole('button', { name: 'Editar Ateliê do Jardim' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Valor (R$)')).toHaveValue('1800,00');
    await dialog.getByLabel('Valor (R$)').fill('2.000,00');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/spaces/s4') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toMatchObject({ status: 'monthly_rental', rentAmountCents: 200000, rentDueDay: 10, tenantName: 'Coletivo Barro' });
  });

  test('reserva recorrente: dias, horário, duração, até, responsável novo e desconto', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByLabel('Atividade').fill('Aulas de dança');
    await dialog.getByRole('radio', { name: 'Sim, toda semana' }).click();
    // Hoje (sex) já vem marcado; marca seg e qua.
    await dialog.getByRole('button', { name: 'segunda' }).click();
    await dialog.getByRole('button', { name: 'quarta' }).click();
    await dialog.getByLabel('Horário', { exact: true }).fill('19:00');
    await dialog.getByLabel('Duração').selectOption({ label: '1h30' });
    await dialog.getByLabel('Repetir até (opcional)').fill('2026-12-18');
    await dialog.getByRole('button', { name: 'Cadastrar' }).click();
    await dialog.getByLabel('Nome do responsável').fill('Coletivo Lume');
    await dialog.getByLabel('WhatsApp do responsável').fill('11 98765-1111');
    await dialog.getByLabel('Valor da hora (R$)').fill('100,00');
    await expect(dialog.getByText(/desconto de 17%/)).toBeVisible();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Reservar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      spaceId: 's1',
      title: 'Aulas de dança',
      hourlyRateCents: 10000,
      periodRateCents: null,
      notifyOneHourBefore: false,
      onConflict: 'fail',
      responsibleName: 'Coletivo Lume',
      responsiblePhone: '11 98765-1111',
      weekly: {
        startsOn: '2026-11-06',
        until: '2026-12-18',
        slots: [1, 3, 5].map((weekday) => ({ weekday, start: '19:00', end: '20:30' })),
      },
    });
  });

  test('reserva recorrente com horário diferente por dia', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByRole('radio', { name: 'Sim, toda semana' }).click();
    await dialog.getByRole('button', { name: 'segunda' }).click();
    await dialog.getByRole('button', { name: 'quarta' }).click();
    await dialog.getByLabel('Horário', { exact: true }).fill('19:00');
    await dialog.getByLabel('Horário diferente por dia (opcional)').check();
    await dialog.getByLabel('Horário de segunda').fill('09:00');
    await dialog.getByLabel('Duração de segunda').selectOption('60');
    await dialog.getByLabel('Duração de sexta').selectOption('180');
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await snap(page, 'booking-per-day.png');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Reservar' }).click(),
    ]);
    expect(req.postDataJSON().weekly.slots).toEqual([
      { weekday: 1, start: '09:00', end: '10:00' },
      { weekday: 3, start: '19:00', end: '21:00' },
      { weekday: 5, start: '19:00', end: '22:00' },
    ]);
    expect(req.postDataJSON().contactId).toBe('k2');
  });

  test('reserva recorrente que só começa no futuro', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByRole('radio', { name: 'Sim, toda semana' }).click();
    // Hoje é sexta (06/11); a série começa numa segunda de janeiro e o dia marcado acompanha.
    await dialog.getByLabel('Começa em').fill('2027-01-04');
    await expect(dialog.getByRole('button', { name: 'segunda' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('button', { name: 'sexta' })).toHaveAttribute('aria-pressed', 'false');
    await expect(dialog.getByText('1ª data: segunda, 04/01/2027')).toBeVisible();
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    await snap(page, 'booking-future-start.png');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Reservar' }).click(),
    ]);
    expect(req.postDataJSON().weekly).toEqual({ startsOn: '2027-01-04', until: null, slots: [{ weekday: 1, start: '14:00', end: '16:00' }] });
  });

  /** Abre a edição: no desktop, pelo chip da semana; no celular, pelo botão do cartão. */
  async function openEdit(page: Page, title: string) {
    await page.goto('/agenda');
    if ((page.viewportSize()?.width ?? 0) >= 1024) await page.getByRole('button', { name: new RegExp(title) }).click();
    else await page.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Editar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar reserva' });
    await expect(dialog).toBeVisible();
    return dialog;
  }

  test('editar reserva: envia só o que mudou', async ({ page }) => {
    await mockApi(page);
    const dialog = await openEdit(page, 'Ensaio geral');
    await expect(dialog.getByLabel('Data')).toHaveValue('2026-11-06');
    await expect(dialog.getByLabel('Horário', { exact: true })).toHaveValue('09:00');
    await expect(dialog.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await dialog.getByLabel('Data').fill('2026-11-09');
    await dialog.getByLabel('Duração').selectOption({ label: '2h' });
    await dialog.getByLabel('Atividade').fill('Ensaio aberto');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings/occurrences/o4') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ startAt: '2026-11-09T09:00:00-03:00', endAt: '2026-11-09T11:00:00-03:00', details: { title: 'Ensaio aberto' } });
    await expect(page.getByText('Reserva atualizada.')).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test('agenda do mês: clicar na reserva abre a edição; no dia, só seleciona o dia', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, 'no celular o mês mostra só pontos');
    await mockApi(page);
    await page.goto('/agenda?visao=mes');
    const day = page.getByRole('button', { name: '12 de novembro: 4 reservas' });
    await day.click({ position: { x: 100, y: 12 } });
    await expect(day).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /Ensaio geral/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Editar reserva' });
    await expect(dialog).toContainText('06/11, 9h–12h — Ensaio geral');
    await page.keyboard.press('Escape');
    await expect(day).toHaveAttribute('aria-pressed', 'true');
  });

  test('reserva de residente que já passou explica por que não muda', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1024, 'no celular o cartão não oferece "Editar"');
    await mockApi(page);
    const past = { ...BOOKINGS[0]!, booking: { ...BOOKINGS[0]!.booking, title: 'Coletivo Lume', contractId: 'ct1' } };
    await page.route(/api\.mock\/bookings\?/, (route) => route.fulfill({ json: [past] }));
    await page.goto('/agenda');
    await page.getByRole('button', { name: /Coletivo Lume/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Reserva de residente' });
    await expect(dialog).toContainText('já começou ou já passou');
    await dialog.getByRole('button', { name: 'Cancelar reserva' }).click();
    await expect(page.getByRole('dialog', { name: 'Cancelar reserva?' })).toBeVisible();
  });

  test('ficha do residente: editar a programação muda a série a partir da próxima data', async ({ page }) => {
    await mockApi(page);
    await page.goto('/residentes/rs1');
    await page.getByRole('button', { name: 'Editar reserva de Sala Média, 19h–21h' }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar reserva' });
    await expect(dialog.getByRole('radio', { name: 'Esta e as próximas' })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByLabel('Sala', { exact: true })).toHaveCount(0);
    await dialog.getByLabel('Horário', { exact: true }).fill('18:00');
    await snap(page, 'resident-booking-edit.png');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings/b1/series') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ localStartTime: '18:00', localEndTime: '20:00', fromDate: '2026-11-09', onConflict: 'fail' });
    await expect(page.getByText('5 data(s) alterada(s).')).toBeVisible();
  });

  test('editar série: horário e sala desta data em diante', async ({ page }) => {
    await mockApi(page);
    const dialog = await openEdit(page, 'Teatro');
    await dialog.getByRole('radio', { name: 'Esta e as próximas' }).click();
    await expect(dialog.getByLabel('Data')).toHaveCount(0);
    await dialog.getByLabel('Horário', { exact: true }).fill('18:00');
    await dialog.getByLabel('Sala', { exact: true }).selectOption({ label: 'Sala Grande' });
    await snap(page, 'booking-edit-series.png');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings/b-o6/series') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ spaceId: 's1', localStartTime: '18:00', localEndTime: '20:30', fromDate: '2026-11-06', onConflict: 'fail' });
  });

  test('editar série: mudar só o responsável não mexe nos horários', async ({ page }) => {
    await mockApi(page);
    const dialog = await openEdit(page, 'Teatro');
    await dialog.getByRole('radio', { name: 'Esta e as próximas' }).click();
    await dialog.getByRole('button', { name: 'Trocar' }).click();
    await dialog.getByLabel('Buscar contato').fill('carla');
    await dialog.getByRole('button', { name: /Carla \(iluminação\)/ }).click();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bookings/occurrences/o6') && r.method() === 'PATCH'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ details: { contactId: 'k2' } });
  });

  test('reserva sem responsável não é enviada', async ({ page }) => {
    await mockApi(page);
    await page.goto('/agenda');
    await page.getByRole('button', { name: 'Nova reserva' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
    await dialog.getByRole('button', { name: 'Reservar' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Informe o responsável');
  });

  test('equipe: cadastrar admin com telefone e senha inicial', async ({ page }) => {
    await mockApi(page);
    await page.goto('/configuracoes');
    await page.getByRole('button', { name: 'Adicionar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Adicionar pessoa à equipe' });
    await dialog.getByLabel('Nome').fill('Julia');
    await dialog.getByLabel('E-mail (login)').fill('julia@casakaju.test');
    await dialog.getByLabel('WhatsApp').fill('11 98888-7777');
    await dialog.getByLabel('Senha inicial').fill('senha-inicial-1');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/organization/team') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      name: 'Julia',
      email: 'julia@casakaju.test',
      phone: '11 98888-7777',
      role: 'admin',
      password: 'senha-inicial-1',
      canManageProjects: true,
      receivesMorningBriefing: false,
    });
    await expect(page.getByRole('dialog', { name: 'Pessoa cadastrada' }).getByText('senha-inicial-1')).toBeVisible();
  });

  test('presença: tocar no período marca e desmarca a própria presença', async ({ page }) => {
    await mockApi(page);
    await page.goto('/presenca');
    const [mark] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/attendance') && r.method() === 'PUT'),
      page.getByRole('button', { name: 'Tarde, hoje: não marcado' }).click(),
    ]);
    expect(mark.postDataJSON()).toEqual({ date: '2026-11-06', period: 'afternoon', present: true });
    const [unmark] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/attendance') && r.method() === 'PUT'),
      page.getByRole('button', { name: 'Manhã, hoje: presente' }).click(),
    ]);
    expect(unmark.postDataJSON()).toEqual({ date: '2026-11-06', period: 'morning', present: false });
  });

  test('presença: calendário com ✓/✗ do dia e a foto de quem mais veio, com os períodos ao passar o mouse', async ({ page }) => {
    await mockApi(page);
    await page.goto('/presenca');
    const month = page.getByRole('list', { name: 'Presença em novembro de 2026' });
    await expect(month.getByRole('listitem', { name: /^quinta, 5 de novembro; você veio \(manhã e tarde\); Julia Rocha \(noite\)$/ })).toBeVisible();
    await expect(month.getByRole('listitem', { name: /^segunda, 2 de novembro; você não veio; Julia Rocha \(tarde\)$/ })).toBeVisible();
    // Dia futuro: sem ✓ nem ✗.
    await expect(month.getByRole('listitem', { name: /^sábado, 7 de novembro$/ })).toBeVisible();

    const day4 = month.getByRole('listitem', { name: /^quarta, 4 de novembro/ });
    // Clique (ou toque no celular, onde não há hover) também abre a dica.
    await day4.getByText('JR').click();
    await expect(day4.getByRole('tooltip', { name: 'Julia Rocha: manhã e tarde' })).toBeVisible();

    // Meses seguintes também abrem (sem marcações).
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(page.getByRole('list', { name: 'Presença em dezembro de 2026' })).toBeVisible();
  });

  test('contatos: filtro de residentes', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contatos');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/contacts?') && r.url().includes('kind=resident')),
      page.getByLabel('Tipo').selectOption('kind:resident'),
    ]);
    expect(req).toBeTruthy();
  });

  test('conta mensal com multa e categoria; lançamento pontual numa data', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Nova conta' }).click();
    let dialog = page.getByRole('dialog', { name: 'Nova conta' });
    await dialog.getByLabel('Nome').fill('Aluguel do depósito');
    await dialog.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Estoque' });
    await dialog.getByLabel('Dia do vencimento').fill('8');
    await dialog.getByLabel('Valor (R$)').fill('900,00');
    await dialog.getByLabel('Multa por atraso (R$, opcional)').fill('45,00');
    let [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      kind: 'monthly',
      name: 'Aluguel do depósito',
      expenseCategoryId: 'ec2',
      dueDay: 8,
      estimatedAmountCents: 90000,
      isVariableAmount: false,
      lateFeeCents: 4500,
      payeeName: null,
      paymentMethod: null,
      paymentDetails: null,
      installments: null,
      startsOn: '2026-11-01',
    });

    await page.getByRole('button', { name: 'Nova conta' }).click();
    dialog = page.getByRole('dialog', { name: 'Nova conta' });
    await dialog.getByRole('radio', { name: /Outros/ }).click();
    await dialog.getByLabel('Nome').fill('Conserto da porta');
    await dialog.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Manutenção' });
    await dialog.getByLabel('Data').fill('2026-11-20');
    await dialog.getByLabel('Valor variável (informado no pagamento)').check();
    [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      kind: 'one_time',
      name: 'Conserto da porta',
      expenseCategoryId: 'ec3',
      dueOn: '2026-11-20',
      dueDay: 20,
      estimatedAmountCents: null,
      isVariableAmount: true,
      payeeName: null,
      paymentMethod: null,
      paymentDetails: null,
      startsOn: '2026-11-20',
    });
  });

  test('conta parcelada com para quem pagar e como', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Nova conta' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova conta' });
    await dialog.getByLabel('Nome').fill('Equipamento de som');
    await dialog.getByLabel('Dia do vencimento').fill('15');
    await dialog.getByLabel('Valor (R$)').fill('500,00');
    await dialog.getByLabel('Parcelas (opcional)').fill('10');
    await dialog.getByLabel('Primeira parcela').fill('2026-12');
    await dialog.getByLabel('Pagar para (opcional)').fill('Loja do Som');
    await dialog.getByRole('radio', { name: 'PIX' }).click();
    await dialog.getByLabel('Chave PIX e dados (opcional)').fill('11.222.333/0001-44');
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Cadastrar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({
      kind: 'monthly',
      name: 'Equipamento de som',
      expenseCategoryId: 'ec1',
      dueDay: 15,
      estimatedAmountCents: 50000,
      isVariableAmount: false,
      lateFeeCents: null,
      payeeName: 'Loja do Som',
      paymentMethod: 'pix',
      paymentDetails: '11.222.333/0001-44',
      installments: 10,
      startsOn: '2026-12-01',
    });
  });

  test('financeiro: visão do ano destaca o mês atual e abre a página do mês', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas');
    await expect(page.getByText('Mês atual', { exact: true })).toBeVisible();
    await expect(page.getByText('Próximas contas', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: /^Outubro:/ }).click();
    await expect(page).toHaveURL(/\/contas\/2026-10$/);
    await expect(page.getByRole('heading', { name: 'Outubro de 2026.' })).toBeVisible();
    await page.getByRole('button', { name: 'Próximo mês' }).click();
    await expect(page).toHaveURL(/\/contas\/2026-11$/);
    await expect(page.getByRole('heading', { name: 'Novembro de 2026.' })).toBeVisible();
    await page.getByRole('link', { name: 'Voltar ao Financeiro' }).click();
    await expect(page).toHaveURL(/\/contas$/);
  });

  test('adicionar pagamento: escolhe a conta, anexa o comprovante e a conta fica paga', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas');
    await page.getByRole('button', { name: 'Adicionar pagamento' }).click();
    const dialog = page.getByRole('dialog', { name: 'Adicionar pagamento' });
    await dialog.getByLabel('Conta').selectOption('c3');
    // Água: R$ 90 previstos, R$ 30 pagos, multa de R$ 15 (atrasada) → R$ 75.
    await expect(dialog.getByLabel('Valor pago (R$)')).toHaveValue('75,00');
    await dialog.getByLabel('Comprovante (foto ou PDF, opcional)').setInputFiles({ name: 'comprovante-agua.png', mimeType: 'image/png', buffer: PNG });
    await expect(dialog.getByText('comprovante-agua.png')).toBeVisible();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/bills/occurrences/c3/payments/with-proof') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Salvar com comprovante' }).click(),
    ]);
    const url = new URL(req.url());
    expect(Object.fromEntries(url.searchParams)).toEqual({ amountCents: '7500', paidOn: '2026-11-06' });
    expect(req.headers()['content-type']).toBe('image/png');
    await expect(page.getByText('Pagamento registrado com o comprovante.')).toBeVisible();
  });

  test('conta do mês: adicionar comprovante pelo detalhe e ver o comprovante de uma parcela paga', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('tabpanel').getByRole('button', { name: 'Equipamento de som', exact: true }).click();
    const details = page.getByRole('dialog', { name: 'Equipamento de som' });
    await expect(details.getByRole('button', { name: 'Ver comprovante' })).toHaveCount(1);
    await details.getByRole('button', { name: 'Adicionar comprovante' }).click();
    const pay = page.getByRole('dialog', { name: 'Registrar pagamento — Equipamento de som' });
    await pay.getByLabel('Comprovante (foto ou PDF, opcional)').setInputFiles({ name: 'recibo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 recibo') });
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().includes('/bills/occurrences/c7/payments/with-proof') && r.method() === 'POST'),
      pay.getByRole('button', { name: 'Salvar com comprovante' }).click(),
    ]);
    expect(req.headers()['content-type']).toBe('application/pdf');
    expect(new URL(req.url()).searchParams.get('amountCents')).toBe('50000');
  });

  test('marcar como paga sem comprovante: pelo detalhe da conta e pelo botão Pagar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    // Pelo detalhe: um clique, sem valor (a API quita o restante com a multa).
    await page.getByRole('tabpanel').getByRole('button', { name: 'Água', exact: true }).click();
    const details = page.getByRole('dialog', { name: 'Água' });
    const [quick] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills/occurrences/c3/payments') && r.method() === 'POST'),
      details.getByRole('button', { name: 'Marcar como paga' }).click(),
    ]);
    expect(quick.postDataJSON()).toEqual({});
    await expect(page.getByText('Conta marcada como paga.')).toBeVisible();
    await page.keyboard.press('Escape');

    // Pelo botão Pagar da lista, sem anexar arquivo.
    await page.getByRole('listitem').filter({ hasText: 'Internet' }).getByRole('button', { name: 'Pagar' }).click();
    const pay = page.getByRole('dialog', { name: 'Registrar pagamento — Internet' });
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/bills/occurrences/c4/payments') && r.method() === 'POST'),
      pay.getByRole('button', { name: 'Marcar como paga' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ amountCents: 14990, paidOn: '2026-11-06' });
  });

  test('comprovante em formato não aceito é recusado antes de enviar', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('listitem').filter({ hasText: 'Internet' }).getByRole('button', { name: 'Pagar' }).click();
    const pay = page.getByRole('dialog', { name: 'Registrar pagamento — Internet' });
    await pay.getByLabel('Comprovante (foto ou PDF, opcional)').setInputFiles({ name: 'planilha.xlsx', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });
    await expect(pay.getByRole('alert')).toHaveText('Envie o comprovante em foto (JPG, PNG, WebP) ou PDF.');
  });

  test('financeiro: filtro por categoria', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByText('Internet', { exact: true }).first()).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Filtrar por categoria' }).getByRole('radio', { name: 'Estoque' }).click();
    await expect(panel.getByRole('button', { name: 'Compra de copos', exact: true })).toBeVisible();
    await expect(panel.getByText('Internet', { exact: true })).toHaveCount(0);
    await expect(panel.getByText('Água', { exact: true })).toHaveCount(0);
  });

  test('financeiro: próximas contas no topo e detalhe da conta parcelada', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    const upcoming = page.locator('section, div').filter({ has: page.getByText('Próximas contas', { exact: true }) }).first();
    await expect(upcoming.getByText('Atrasada há 2 dias')).toBeVisible();
    await expect(upcoming.getByText('Em 6 dias · para Loja do Som')).toBeVisible();

    await page.getByRole('tabpanel').getByRole('button', { name: 'Equipamento de som', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Equipamento de som' });
    await expect(dialog.getByText('9 de 10')).toBeVisible();
    await expect(dialog.getByText('R$ 4.500,00')).toBeVisible();
    await expect(dialog.getByText(/outubro de 2026 · parcela 2\/10/i)).toBeVisible();
    await expect(dialog.getByText('Ana Admin pelo painel')).toBeVisible();
    await expect(dialog.getByText('Loja do Som')).toBeVisible();
    await expect(dialog.getByText('PIX 11.222.333/0001-44')).toBeVisible();
    await dialog.getByRole('button', { name: 'Adicionar comprovante' }).click();
    const pay = page.getByRole('dialog', { name: 'Registrar pagamento — Equipamento de som' });
    await expect(pay.getByLabel('Valor pago (R$)')).toHaveValue('500,00');
    await expect(pay.getByText('Loja do Som')).toBeVisible();
  });

  test('financeiro: calendário semanal navega e abre o detalhe', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('radio', { name: 'Semana', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Semana de 02/11 a 08/11' })).toBeVisible();
    await page.getByRole('button', { name: 'Próxima semana' }).click();
    await expect(page.getByRole('heading', { name: 'Semana de 09/11 a 15/11' })).toBeVisible();
    await page.getByRole('button', { name: /Equipamento de som/ }).first().click();
    await expect(page.getByRole('dialog', { name: 'Equipamento de som' })).toBeVisible();
  });

  test('categorias de gasto: criar com ícone e cor', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('button', { name: 'Categorias' }).click();
    await page.getByRole('button', { name: 'Nova categoria' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nova categoria' });
    await dialog.getByLabel('Nome').fill('Divulgação');
    await dialog.getByRole('radio', { name: 'Rosa' }).click();
    await dialog.getByRole('radio', { name: 'Divulgação' }).click();
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().endsWith('/expense-categories') && r.method() === 'POST'),
      dialog.getByRole('button', { name: 'Salvar' }).click(),
    ]);
    expect(req.postDataJSON()).toEqual({ name: 'Divulgação', icon: 'marketing', color: 'rosa' });
  });

  test('conta atrasada com multa: pagamento sugere valor + multa', async ({ page }) => {
    await mockApi(page);
    await page.goto('/contas/2026-11');
    await page.getByRole('listitem').filter({ hasText: 'Água' }).getByRole('button', { name: 'Pagar' }).click();
    // Água: R$ 90 previstos, R$ 30 pagos, multa R$ 15 → R$ 75.
    await expect(page.getByRole('dialog').getByLabel('Valor pago (R$)')).toHaveValue('75,00');
  });

  test('sem sessão redireciona para o login', async ({ page }) => {
    await mockApi(page, { authed: false });
    await page.goto('/agenda');
    await expect(page).toHaveURL(/\/entrar$/);
  });
});
