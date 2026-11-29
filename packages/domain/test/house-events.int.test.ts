/**
 * Eventos: feirantes (contatos) com taxa por evento → entradas previstas; café → entrada
 * recebida; tudo no saldo do ano. Cancelar/excluir, público e check-in pelo QR code.
 * Relógio fixo: 28/11/2026 (America/Sao_Paulo).
 */
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@coxia/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Actor, DomainError, FinanceService, HouseEventService, IncomeService } from '../src';

const db = createPrismaClient();
const actor: Actor = { channel: 'web', userId: null };
const events = new HouseEventService(db);
const incomes = new IncomeService(db);
const finance = new FinanceService(db);
const NOW = new Date('2026-11-28T10:00:00-03:00');
let orgId: string;
let otherOrgId: string;
let ana: string;
let bia: string;

async function expectDomainError(p: Promise<unknown>, code: string) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
  return err as DomainError;
}

const decemberIncome = async () => (await finance.year(orgId, 2026, NOW)).months[11]!;

beforeAll(async () => {
  orgId = (await db.organization.create({ data: { name: 'Casa Eventos', slug: `ev-${randomUUID()}` } })).id;
  otherOrgId = (await db.organization.create({ data: { name: 'Outra casa', slug: `ev-${randomUUID()}` } })).id;
  ana = (await db.contact.create({ data: { organizationId: orgId, phone: `55119${String(Date.now()).slice(-8)}`, name: 'Ana Cerâmica' } })).id;
  bia = (await db.contact.create({ data: { organizationId: orgId, phone: `55219${String(Date.now()).slice(-8)}`, name: 'Bia' } })).id;
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } });
  await db.$disconnect();
});

describe('eventos', () => {
  it('cria com código de check-in; fim padrão = início; valida datas e horários', async () => {
    const e = await events.create(orgId, { name: 'Feira de Natal', startsOn: '2026-12-12', startTime: '10:00', endTime: '18:00' }, actor);
    expect(e).toMatchObject({ name: 'Feira de Natal', startsOn: '2026-12-12', endsOn: '2026-12-12', status: 'scheduled', vendors: [], ratings: { count: 0, average: null } });
    expect(e.checkinCode).toMatch(/^[a-z2-9]{8}$/);
    await expectDomainError(events.create(orgId, { name: 'X', startsOn: '2026-12-12', endsOn: '2026-12-11' }, actor), 'validation');
    await expectDomainError(events.create(orgId, { name: 'X', startsOn: '2026-12-12', startTime: '25:00' }, actor), 'validation');
    await expectDomainError(events.create(orgId, { name: ' ', startsOn: '2026-12-12' }, actor), 'validation');
    await expectDomainError(events.get(otherOrgId, e.id), 'not_found');
  });

  it('taxa do feirante vira entrada prevista no saldo; muda junto; recebida trava', async () => {
    const e = await events.create(orgId, { name: 'Feira Taxas', startsOn: '2026-12-05', endsOn: '2026-12-06' }, actor);
    const before = await decemberIncome();

    const v = await events.addVendor(orgId, e.id, { contactId: ana }, { feeCents: 15000, publicName: 'Ateliê Ana' }, actor);
    expect(v.income).toMatchObject({ status: 'expected', amountCents: 15000, expectedOn: '2026-12-05' });
    const inc = await db.income.findUniqueOrThrow({ where: { id: v.income!.id } });
    expect(inc).toMatchObject({ source: 'event_vendor_fee', houseEventId: e.id, contactId: ana, description: 'Taxa · Feira Taxas · Ateliê Ana' });
    expect((await decemberIncome()).incomeExpectedCents - before.incomeExpectedCents).toBe(15000);

    // Mesmo contato no mesmo evento: conflito.
    await expectDomainError(events.addVendor(orgId, e.id, { contactId: ana }, { feeCents: 100 }, actor), 'conflict');

    const changed = await events.updateVendor(orgId, e.id, v.id, { feeCents: 20000 }, actor);
    expect(changed.income).toMatchObject({ id: v.income!.id, amountCents: 20000 });

    // A tela de entradas não altera entrada de evento (só recebe/cancela).
    await expectDomainError(incomes.update(orgId, v.income!.id, { amountCents: 1 }, actor), 'validation');
    await incomes.receive(orgId, v.income!.id, {}, actor, NOW);
    await expectDomainError(events.updateVendor(orgId, e.id, v.id, { feeCents: 1 }, actor), 'conflict');
    await expectDomainError(events.removeVendor(orgId, e.id, v.id, actor), 'conflict');
    // Nome e descrição mudam mesmo com a taxa recebida.
    expect(await events.updateVendor(orgId, e.id, v.id, { description: 'Cerâmica' }, actor)).toMatchObject({ description: 'Cerâmica', feeCents: 20000 });

    const got = await events.get(orgId, e.id);
    expect(got.totals).toMatchObject({ feesExpectedCents: 20000, feesReceivedCents: 20000, cafeCents: 0, receivedCents: 20000 });
  });

  it('taxa zero não gera entrada; passar a cobrar gera; voltar a zero cancela', async () => {
    const e = await events.create(orgId, { name: 'Feira Grátis', startsOn: '2026-12-19' }, actor);
    const v = await events.addVendor(orgId, e.id, { contactId: bia }, { feeCents: 0 }, actor);
    expect(v.income).toBeNull();
    const charged = await events.updateVendor(orgId, e.id, v.id, { feeCents: 5000 }, actor);
    expect(charged.income).toMatchObject({ status: 'expected', amountCents: 5000 });
    const free = await events.updateVendor(orgId, e.id, v.id, { feeCents: 0 }, actor);
    expect(free.income).toMatchObject({ id: charged.income!.id, status: 'cancelled' });
  });

  it('mesmo contato em dois eventos; feirante novo ganha o tipo "Feirantes"; número repetido usa o contato', async () => {
    const a = await events.create(orgId, { name: 'Ocupação A', startsOn: '2026-12-01' }, actor);
    const b = await events.create(orgId, { name: 'Ocupação B', startsOn: '2026-12-08' }, actor);
    await events.addVendor(orgId, a.id, { contactId: bia }, { feeCents: 1000 }, actor);
    await events.addVendor(orgId, b.id, { contactId: bia }, { feeCents: 3000 }, actor);
    expect(await db.houseEventVendor.count({ where: { contactId: bia } })).toBeGreaterThanOrEqual(2);

    const created = await events.addVendor(orgId, a.id, { newContact: { name: 'Caio Serigrafia', phone: '(11) 98888-7777' } }, { feeCents: 2000 }, actor);
    const contact = await db.contact.findUniqueOrThrow({ where: { id: created.contact.id }, include: { type: true } });
    expect(contact).toMatchObject({ name: 'Caio Serigrafia', type: { name: 'Feirantes' } });
    const again = await events.addVendor(orgId, b.id, { newContact: { name: 'Outro nome', phone: '11988887777' } }, { feeCents: 2000 }, actor);
    expect(again.contact.id).toBe(created.contact.id);
    await expectDomainError(events.addVendor(orgId, a.id, { newContact: { name: 'Sem número', phone: '123' } }, { feeCents: 0 }, actor), 'validation');
    await expectDomainError(events.addVendor(orgId, a.id, { contactId: 'nao-existe' }, { feeCents: 0 }, actor), 'not_found');
  });

  it('remover feirante cancela a taxa prevista; mudar a data move as previstas', async () => {
    const e = await events.create(orgId, { name: 'Feira Datas', startsOn: '2026-12-10' }, actor);
    const v1 = await events.addVendor(orgId, e.id, { contactId: ana }, { feeCents: 1000 }, actor);
    const v2 = await events.addVendor(orgId, e.id, { contactId: bia }, { feeCents: 2000 }, actor);

    const moved = await events.update(orgId, e.id, { startsOn: '2026-12-11', name: 'Feira Datas 2' }, actor);
    expect(moved).toMatchObject({ startsOn: '2026-12-11', endsOn: '2026-12-11' });
    expect(await db.income.findUniqueOrThrow({ where: { id: v1.income!.id } })).toMatchObject({ expectedOn: new Date('2026-12-11T00:00:00Z'), description: 'Taxa · Feira Datas 2 · Ana Cerâmica' });

    await events.removeVendor(orgId, e.id, v2.id, actor);
    expect(await db.income.findUniqueOrThrow({ where: { id: v2.income!.id } })).toMatchObject({ status: 'cancelled' });
    expect((await events.get(orgId, e.id)).vendors).toHaveLength(1);
  });

  it('café: cria entrada recebida, atualiza o valor e apaga com zero', async () => {
    const e = await events.create(orgId, { name: 'Feira Café', startsOn: '2026-12-13', endsOn: '2026-12-14' }, actor);
    const before = await decemberIncome();

    const withCafe = await events.setCafeSales(orgId, e.id, 87050, actor);
    expect(withCafe).toMatchObject({ cafeSalesCents: 87050, totals: { cafeCents: 87050 } });
    const cafe = await db.income.findFirstOrThrow({ where: { houseEventId: e.id, source: 'event_cafe' } });
    expect(cafe).toMatchObject({ status: 'received', amountCents: 87050, receivedAmountCents: 87050, receivedOn: new Date('2026-12-14T00:00:00Z') });
    expect((await decemberIncome()).incomeReceivedCents - before.incomeReceivedCents).toBe(87050);

    await events.setCafeSales(orgId, e.id, 90000, actor);
    expect(await db.income.findUniqueOrThrow({ where: { id: cafe.id } })).toMatchObject({ amountCents: 90000, receivedAmountCents: 90000 });
    // Recebida: a tela de entradas não cancela.
    await expectDomainError(incomes.cancel(orgId, cafe.id, actor), 'validation');

    const cleared = await events.setCafeSales(orgId, e.id, 0, actor);
    expect(cleared.cafeSalesCents).toBeNull();
    expect(await db.income.findUnique({ where: { id: cafe.id } })).toBeNull();
    await expectDomainError(events.setCafeSales(orgId, e.id, -1, actor), 'validation');
  });

  it('cancelar cancela só as taxas previstas; excluir exige nada recebido', async () => {
    const e = await events.create(orgId, { name: 'Feira Cancelada', startsOn: '2026-12-20' }, actor);
    const paid = await events.addVendor(orgId, e.id, { contactId: ana }, { feeCents: 1000 }, actor);
    const open = await events.addVendor(orgId, e.id, { contactId: bia }, { feeCents: 2000 }, actor);
    await incomes.receive(orgId, paid.income!.id, {}, actor, NOW);

    await expectDomainError(events.remove(orgId, e.id, actor), 'conflict');
    const cancelled = await events.cancel(orgId, e.id, actor);
    expect(cancelled.status).toBe('cancelled');
    const byId = Object.fromEntries(cancelled.vendors.map((v) => [v.id, v.income?.status]));
    expect(byId).toEqual({ [paid.id]: 'received', [open.id]: 'cancelled' });
    await expectDomainError(events.cancel(orgId, e.id, actor), 'validation');
    await expectDomainError(events.addVendor(orgId, e.id, { newContact: { name: 'Novo', phone: '11977776666' } }, { feeCents: 0 }, actor), 'validation');

    const draft = await events.create(orgId, { name: 'Rascunho', startsOn: '2026-12-21' }, actor);
    const dv = await events.addVendor(orgId, draft.id, { contactId: ana }, { feeCents: 500 }, actor);
    await events.remove(orgId, draft.id, actor);
    await expectDomainError(events.get(orgId, draft.id), 'not_found');
    expect(await db.income.findUnique({ where: { id: dv.income!.id } })).toBeNull();
  });

  it('público informado pela equipe', async () => {
    const e = await events.create(orgId, { name: 'Feira Público', startsOn: '2026-11-21' }, actor);
    expect((await events.setAudience(orgId, e.id, 320, actor)).audienceCount).toBe(320);
    expect((await events.setAudience(orgId, e.id, null, actor)).audienceCount).toBeNull();
    await expectDomainError(events.setAudience(orgId, e.id, -5, actor), 'validation');
  });

  it('lista do ano com contagens', async () => {
    const list = await events.list(orgId, { year: 2026 });
    expect(list.length).toBeGreaterThan(3);
    expect(list[0]!.startsOn >= list[list.length - 1]!.startsOn).toBe(true);
    expect(list.every((e) => typeof e.vendorCount === 'number' && !('vendors' in e))).toBe(true);
    expect(await events.list(orgId, { year: 2025 })).toEqual([]);
  });
});

describe('check-in do público', () => {
  it('página pública sem telefone nem valores; check-in com nota e comentário', async () => {
    const e = await events.create(orgId, { name: 'Feira QR', startsOn: '2026-11-28', description: 'Arte e café' }, actor);
    await events.addVendor(orgId, e.id, { contactId: ana }, { feeCents: 10000, publicName: 'Ateliê Ana', description: 'Cerâmica' }, actor);
    await events.addVendor(orgId, e.id, { contactId: bia }, { feeCents: 0 }, actor);

    const view = await events.publicView(e.checkinCode.toUpperCase(), NOW);
    expect(view).toEqual({
      code: e.checkinCode,
      name: 'Feira QR',
      description: 'Arte e café',
      startsOn: '2026-11-28',
      endsOn: '2026-11-28',
      startTime: null,
      endTime: null,
      cancelled: false,
      checkinOpen: true,
      vendors: [
        { name: 'Ateliê Ana', description: 'Cerâmica' },
        { name: 'Bia', description: null },
      ],
    });
    expect(JSON.stringify(view)).not.toMatch(/55\d{9,}|10000/);

    await events.checkIn(e.checkinCode, { name: '  Joana ', rating: 5, comment: 'Lindo!' }, NOW);
    await events.checkIn(e.checkinCode, { rating: 3 }, NOW);
    await expectDomainError(events.checkIn(e.checkinCode, { rating: 6 }, NOW), 'validation');
    await expectDomainError(events.checkIn(e.checkinCode, { rating: 0 }, NOW), 'validation');
    await expectDomainError(events.checkIn(e.checkinCode, { rating: 4, comment: 'x'.repeat(1001) }, NOW), 'validation');
    await expectDomainError(events.checkIn('naoexiste', { rating: 4 }, NOW), 'not_found');
    await expectDomainError(events.publicView('../etc', NOW), 'not_found');

    const rows = await events.checkins(orgId, e.id);
    expect(rows.map((r) => [r.name, r.rating, r.comment])).toEqual([
      [null, 3, null],
      ['Joana', 5, 'Lindo!'],
    ]);
    expect((await events.get(orgId, e.id)).ratings).toEqual({ count: 2, average: 4, distribution: [0, 0, 1, 0, 1] });
  });

  it('janela: abre um dia antes e fecha 7 dias depois do fim; evento cancelado não recebe', async () => {
    const early = await events.create(orgId, { name: 'Daqui a 2 dias', startsOn: '2026-11-30' }, actor);
    expect((await events.publicView(early.checkinCode, NOW)).checkinOpen).toBe(false);
    await expectDomainError(events.checkIn(early.checkinCode, { rating: 5 }, NOW), 'validation');

    const tomorrow = await events.create(orgId, { name: 'Amanhã', startsOn: '2026-11-29' }, actor);
    expect((await events.publicView(tomorrow.checkinCode, NOW)).checkinOpen).toBe(true);

    const lastWeek = await events.create(orgId, { name: 'Semana passada', startsOn: '2026-11-20', endsOn: '2026-11-21' }, actor);
    expect((await events.publicView(lastWeek.checkinCode, NOW)).checkinOpen).toBe(true);
    const old = await events.create(orgId, { name: 'Antigo', startsOn: '2026-11-20' }, actor);
    expect((await events.publicView(old.checkinCode, NOW)).checkinOpen).toBe(false);

    await events.cancel(orgId, tomorrow.id, actor);
    const view = await events.publicView(tomorrow.checkinCode, NOW);
    expect(view).toMatchObject({ cancelled: true, checkinOpen: false });
  });
});
