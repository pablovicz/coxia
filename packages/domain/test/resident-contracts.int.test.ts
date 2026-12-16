/**
 * Contratos de horas de residentes: concessões por ciclo (sem acumular), reservas pelo workspace
 * com saldo e conflito, cancelamento, check-in (link e QR), uso avulso, e-mails no outbox e eventos.
 * Relógio fixo: sábado, 21/11/2026 10:00 (America/Sao_Paulo). Dia de pagamento: 1º.
 */
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@coxia/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Actor,
  BookingService,
  type DomainEvent,
  DomainError,
  IncomeService,
  ResidentBookingService,
  ResidentContractService,
  ResidentService,
} from '../src';

const db = createPrismaClient();
const staff: Actor = { channel: 'web', userId: null };
const at = (local: string) => new Date(`${local}-03:00`);
const NOW = at('2026-11-21T10:00');
const events: DomainEvent[] = [];
const publisher = { publish: (e: DomainEvent) => events.push(e) };
const bookings = new BookingService(db, publisher);
const contracts = new ResidentContractService(db, publisher);
const residentBookings = new ResidentBookingService(db, bookings, contracts, publisher);
const residents = new ResidentService(db);
const incomes_ = new IncomeService(db);
const suffix = String(Date.now()).slice(-6);
let orgId: string;
let spaceId: string;
let otherSpaceId: string;
let lumeId: string;
let xpoId: string;
let contractId: string;
let xpoContractId: string;
const lume: Actor = { channel: 'resident', residentAccountId: 'acc-lume' };
const xpo: Actor = { channel: 'resident', residentAccountId: 'acc-xpo' };

async function expectDomainError(p: Promise<unknown>, code: string, detailCode?: string) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
  if (detailCode) expect((err as DomainError).details).toMatchObject({ code: detailCode });
  return err as DomainError;
}

beforeAll(async () => {
  orgId = (await db.organization.create({ data: { name: 'Casa Kaju', slug: `contratos-${randomUUID()}` } })).id;
  spaceId = (await db.space.create({ data: { organizationId: orgId, name: 'Sala Média', slug: 'sala-media' } })).id;
  otherSpaceId = (await db.space.create({ data: { organizationId: orgId, name: 'Estúdio', slug: 'estudio' } })).id;
  for (const id of [spaceId, otherSpaceId]) {
    await db.spaceAvailabilityRule.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ spaceId: id, weekday, opensAt: '08:00', closesAt: '22:00' })) });
  }
  lumeId = (await residents.create(orgId, { name: 'Coletivo Lume', phone: `1197${suffix}1`, email: 'oi@lume.art' }, staff)).id;
  xpoId = (await residents.create(orgId, { name: 'Cia XPO', phone: `1197${suffix}2`, email: 'xpo@xpo.art' }, staff)).id;
});

afterAll(async () => {
  await db.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  await db.$disconnect();
});

describe('contrato', () => {
  it('valida os termos', async () => {
    const base = { spaceId, monthlyMinutes: 600, cycleDay: 1, startsOn: '2026-11-01' };
    await expectDomainError(contracts.create(orgId, lumeId, { ...base, monthlyMinutes: 45 }, staff, NOW), 'validation');
    await expectDomainError(contracts.create(orgId, lumeId, { ...base, cycleDay: 32 }, staff, NOW), 'validation');
    await expectDomainError(contracts.create(orgId, lumeId, { ...base, endsOn: '2026-10-01' }, staff, NOW), 'validation');
  });

  it('criar já libera as horas do mês, pagas ou não, e gera a mensalidade no dia de pagamento', async () => {
    events.length = 0;
    const c = await contracts.create(orgId, lumeId, { spaceId, monthlyMinutes: 10 * 60, monthlyAmountCents: 90000, cycleDay: 1, startsOn: '2026-11-01' }, staff, NOW);
    contractId = c.id;
    expect((await db.hourGrant.findMany({ where: { contractId } })).map((g) => [g.cycle, g.minutes])).toEqual([['2026-11', 600]]);
    expect((await contracts.balance(orgId, contractId, NOW)).cycles[0]).toMatchObject({ cycle: '2026-11', grantedMinutes: 600, availableMinutes: 600, renewsOn: '2026-12-01' });
    // Sem retroativo: novembro venceu (01/11) antes da criação; a primeira mensalidade é a de dezembro.
    const incomes = await db.income.findMany({ where: { contractId }, orderBy: { competence: 'asc' } });
    expect(incomes.map((i) => [i.competence, i.amountCents, i.expectedOn.toISOString().slice(0, 10), i.status])).toEqual([['2026-12', 90000, '2026-12-01', 'expected']]);
    expect(events.some((e) => e.type === 'contract.changed' && e.residentId === lumeId)).toBe(true);

    // Segundo contrato vigente na mesma sala, com período que cruza o atual: recusado.
    await expectDomainError(
      contracts.create(orgId, lumeId, { spaceId, monthlyMinutes: 600, monthlyAmountCents: 90000, cycleDay: 5, startsOn: '2026-12-01' }, staff, NOW),
      'conflict',
      'contract_overlap',
    );

    // Contrato sem mensalidade: as horas entram do mesmo jeito.
    xpoContractId = (await contracts.create(orgId, xpoId, { spaceId, monthlyMinutes: 4 * 60, cycleDay: 1, startsOn: '2026-11-01' }, staff, NOW)).id;
  });

  it('contrato que começa no meio do mês: as horas entram no início e valem até o próximo dia de pagamento', async () => {
    const meio = (await residents.create(orgId, { name: 'Meio Teste', phone: `1197${suffix}7`, email: 'meio@teste.art' }, staff)).id;
    const c = await contracts.create(orgId, meio, { spaceId: otherSpaceId, monthlyMinutes: 600, monthlyAmountCents: 60000, cycleDay: 5, startsOn: '2026-11-23' }, staff, NOW);
    // Ainda não começou: sem horas e sem agenda.
    expect(await db.hourGrant.count({ where: { contractId: c.id } })).toBe(0);
    expect((await contracts.balance(orgId, c.id, NOW)).open).toEqual([]);

    // No dia do início entram as horas do mês inteiro, que valem até a véspera do dia de pagamento.
    await contracts.runMaintenance(at('2026-11-23T00:30'));
    const b = await contracts.balance(orgId, c.id, at('2026-11-23T09:00'));
    expect(b.cycles[0]).toMatchObject({ cycle: '2026-11', grantedMinutes: 600, availableMinutes: 600, renewsOn: '2026-12-05' });
    expect(b.open).toMatchObject([{ bookableFrom: '2026-11-23', bookableUntil: '2026-12-04' }]);

    // Mensalidade: novembro venceu (05/11) antes da criação; a primeira é a de dezembro, no dia de pagamento.
    const incomes = await db.income.findMany({ where: { contractId: c.id }, orderBy: { competence: 'asc' } });
    expect(incomes.map((i) => [i.competence, i.expectedOn.toISOString().slice(0, 10)])).toEqual([['2026-12', '2026-12-05']]);
    // Mensalidade retroativa gerada antes desta regra: o job cancela (as recebidas ficariam).
    const old = await db.income.create({
      data: { organizationId: orgId, source: 'room_rental', description: 'Mensalidade Estúdio', amountCents: 60000, expectedOn: new Date('2026-11-05T00:00:00Z'), contractId: c.id, competence: '2026-11' },
    });
    await contracts.runMaintenance(NOW);
    expect((await db.income.findUniqueOrThrow({ where: { id: old.id } })).status).toBe('cancelled');
    await contracts.remove(orgId, c.id, staff);
  });

  it('no dia de pagamento entram as horas do mês, com os termos novos; as que sobraram expiram', async () => {
    await contracts.runMaintenance(NOW);
    await contracts.runMaintenance(NOW);
    expect(await db.hourGrant.count({ where: { contractId } })).toBe(1);

    // Mudança de horas e mensalidade vale a partir do próximo mês.
    await contracts.update(orgId, contractId, { monthlyMinutes: 12 * 60, monthlyAmountCents: 100000 }, staff, at('2026-11-25T09:00'));
    // Antes do dia de pagamento, dezembro não abre.
    await contracts.runMaintenance(at('2026-11-30T23:00'));
    expect((await db.hourGrant.findMany({ where: { contractId } })).map((g) => [g.cycle, g.minutes])).toEqual([['2026-11', 600]]);

    // Dia 1º: entram as 12h de dezembro, pagas ou não; o que sobrou de novembro não passa.
    await contracts.runMaintenance(at('2026-12-01T00:30'));
    const dec = await contracts.balance(orgId, contractId, at('2026-12-01T09:00'));
    expect(dec.cycles).toHaveLength(1);
    expect(dec.cycles[0]).toMatchObject({ cycle: '2026-12', grantedMinutes: 720, availableMinutes: 720 });
    const decIncome = await db.income.findFirstOrThrow({ where: { contractId, competence: '2026-12' } });
    expect([decIncome.amountCents, decIncome.status]).toEqual([100000, 'expected']);

    // Dezembro pago (usado no encerramento) e horas de volta ao original para os próximos testes.
    await incomes_.receive(orgId, decIncome.id, {}, staff, at('2026-12-01T09:00'));
    await contracts.update(orgId, contractId, { monthlyMinutes: 600 }, staff, at('2026-11-25T09:00'));
  });

  it('dia de pagamento não muda depois que o contrato já recebeu horas', async () => {
    await expectDomainError(contracts.update(orgId, contractId, { cycleDay: 5 }, staff, NOW), 'validation', 'cycle_day_locked');
  });
});

describe('reservas do residente', () => {
  it('reserva avulsa compromete as horas e enfileira o convite .ics', async () => {
    events.length = 0;
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-23T14:00'), endAt: at('2026-11-23T18:00') }, lume, NOW);
    expect(r.occurrences).toHaveLength(1);
    const balance = await contracts.balance(orgId, contractId, NOW);
    expect(balance.cycles[0]).toMatchObject({ cycle: '2026-11', reservedMinutes: 240, availableMinutes: 360 });
    const mail = await db.notificationDelivery.findFirst({ where: { idempotencyKey: `booking_request:${r.occurrences[0]!.id}:0` } });
    expect(mail).toMatchObject({ channel: 'email', recipient: 'oi@lume.art' });
    expect(mail!.payload).toMatchObject({ template: 'booking', method: 'REQUEST', spaceName: 'Sala Média' });
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['booking.changed', 'hours.changed']));
  });

  it('regras do horário: blocos de 30 min, 1 h no mínimo, futuro, sala aberta', async () => {
    await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-24T14:15'), endAt: at('2026-11-24T16:00') }, lume, NOW), 'validation');
    await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-24T14:00'), endAt: at('2026-11-24T14:30') }, lume, NOW), 'validation');
    await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-21T08:00'), endAt: at('2026-11-21T09:00') }, lume, NOW), 'validation');
    const closed = await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-24T21:00'), endAt: at('2026-11-24T23:00') }, lume, NOW), 'conflict');
    expect((closed.details as { conflicts: Array<{ reason: string }> }).conflicts[0]!.reason).toBe('outside_hours');
  });

  it('o mês seguinte só abre no dia de pagamento', async () => {
    await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-12-02T10:00'), endAt: at('2026-12-02T12:00') }, lume, NOW), 'validation', 'cycle_closed');
  });

  it('não reserva além do saldo do ciclo', async () => {
    const err = await expectDomainError(
      residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-26T08:00'), endAt: at('2026-11-26T14:30') }, lume, NOW),
      'validation',
      'insufficient_hours',
    );
    expect(err.details).toMatchObject({ shortfalls: [{ cycle: '2026-11', neededMinutes: 390, availableMinutes: 360 }] });
  });

  it('outro residente não reserva horário já ocupado', async () => {
    const err = await expectDomainError(residentBookings.book(orgId, xpoId, { contractId: xpoContractId, startAt: at('2026-11-23T15:00'), endAt: at('2026-11-23T17:00') }, xpo, NOW), 'conflict');
    expect((err.details as { conflicts: Array<{ reason: string }> }).conflicts[0]!.reason).toBe('overlap');
  });

  it('residente não usa contrato de outro nem vê reservas de outro', async () => {
    await expectDomainError(residentBookings.book(orgId, xpoId, { contractId, startAt: at('2026-11-24T10:00'), endAt: at('2026-11-24T11:00') }, xpo, NOW), 'not_found');
    const mine = await residentBookings.list(orgId, lumeId, at('2026-11-01T00:00'), at('2026-12-31T00:00'), NOW);
    await expectDomainError(residentBookings.cancelOccurrence(orgId, xpoId, mine[0]!.id, xpo, NOW), 'not_found');
    expect(await residentBookings.list(orgId, xpoId, at('2026-11-01T00:00'), at('2026-12-31T00:00'), NOW)).toEqual([]);
  });

  it('reservas simultâneas do mesmo residente que juntas estouram o saldo: só uma entra', async () => {
    // saldo do XPO: 4h; duas de 3h em horários diferentes, ao mesmo tempo
    const results = await Promise.allSettled([
      residentBookings.book(orgId, xpoId, { contractId: xpoContractId, startAt: at('2026-11-27T09:00'), endAt: at('2026-11-27T12:00') }, xpo, NOW),
      residentBookings.book(orgId, xpoId, { contractId: xpoContractId, startAt: at('2026-11-28T09:00'), endAt: at('2026-11-28T12:00') }, xpo, NOW),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((rejected.reason as DomainError).details).toMatchObject({ code: 'insufficient_hours' });
  });

  it('cancelar antes do início devolve as horas e manda o cancelamento .ics', async () => {
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-24T10:00'), endAt: at('2026-11-24T12:00') }, lume, NOW);
    const id = r.occurrences[0]!.id;
    expect((await contracts.balance(orgId, contractId, NOW)).cycles[0]!.availableMinutes).toBe(240);
    await residentBookings.cancelOccurrence(orgId, lumeId, id, lume, NOW);
    expect((await contracts.balance(orgId, contractId, NOW)).cycles[0]!.availableMinutes).toBe(360);
    const cancel = await db.notificationDelivery.findFirst({ where: { idempotencyKey: `booking_cancel:${id}:1` } });
    expect(cancel!.payload).toMatchObject({ method: 'CANCEL', sequence: 1 });
  });

  it('remarcar: mesmas regras de reservar, saldo já contando as horas atuais, convite atualizado', async () => {
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-24T10:00'), endAt: at('2026-11-24T12:00') }, lume, NOW);
    const id = r.occurrences[0]!.id;
    // 4h livres + as 2h desta reserva: dá para chegar a 6h, não a 6h30.
    await expectDomainError(
      residentBookings.reschedule(orgId, lumeId, id, { startAt: at('2026-11-26T08:00'), endAt: at('2026-11-26T14:30') }, lume, NOW),
      'validation',
      'insufficient_hours',
    );
    const moved = await residentBookings.reschedule(orgId, lumeId, id, { startAt: at('2026-11-26T08:00'), endAt: at('2026-11-26T14:00') }, lume, NOW);
    expect(moved).toMatchObject({ startAt: at('2026-11-26T08:00'), minutes: 360 });
    expect((await contracts.balance(orgId, contractId, NOW)).cycles[0]!.availableMinutes).toBe(0);
    const mail = await db.notificationDelivery.findFirst({ where: { idempotencyKey: `booking_request:${id}:1` } });
    expect(mail!.payload).toMatchObject({ method: 'REQUEST', sequence: 1, startAt: at('2026-11-26T08:00').toISOString() });

    // Sem saldo sobrando, trocar de horário com a mesma duração continua possível (equipe ou residente).
    await residentBookings.reschedule(orgId, null, id, { startAt: at('2026-11-26T09:00'), endAt: at('2026-11-26T15:00') }, staff, NOW);

    await expectDomainError(residentBookings.reschedule(orgId, xpoId, id, { startAt: at('2026-11-26T09:00'), endAt: at('2026-11-26T10:00') }, xpo, NOW), 'not_found');
    await expectDomainError(residentBookings.reschedule(orgId, lumeId, id, { startAt: at('2026-11-23T15:00'), endAt: at('2026-11-23T17:00') }, lume, NOW), 'conflict');
    await expectDomainError(residentBookings.reschedule(orgId, lumeId, id, { startAt: at('2026-12-02T10:00'), endAt: at('2026-12-02T12:00') }, lume, NOW), 'validation', 'cycle_closed');
    await expectDomainError(residentBookings.reschedule(orgId, lumeId, id, { startAt: at('2026-11-27T10:00'), endAt: at('2026-11-27T12:00') }, lume, at('2026-11-26T09:30')), 'validation', 'cannot_edit');
    await expectDomainError(residentBookings.reschedule(orgId, null, id, { details: { title: 'Outro nome' } }, staff, NOW), 'validation');
    await expectDomainError(residentBookings.reschedule(orgId, null, id, { spaceId: otherSpaceId }, staff, NOW), 'validation');

    // Para remarcar, o horário da própria reserva aparece como livre (só para quem é dono dela).
    const free = async (resident: string, contract: string) =>
      (await residentBookings.availability(orgId, resident, contract, '2026-11-26', '2026-11-26', NOW, { exceptOccurrenceId: id })).days[0]!.free;
    expect(await free(lumeId, contractId)).toEqual([{ start: at('2026-11-26T08:00'), end: at('2026-11-26T22:00') }]);
    expect(await free(xpoId, xpoContractId)).toHaveLength(2);

    await residentBookings.cancelOccurrence(orgId, lumeId, id, lume, NOW);
    expect((await contracts.balance(orgId, contractId, NOW)).cycles[0]!.availableMinutes).toBe(360);
  });

  it('semanal até o fim do ciclo, pulando conflitos', async () => {
    // XPO tem 1h sobrando no ciclo: libera mais horas por ajuste
    await contracts.adjust(orgId, xpoContractId, { minutes: 240, note: 'Cortesia' }, staff, NOW);
    const r = await residentBookings.book(orgId, xpoId, { contractId: xpoContractId, startAt: at('2026-11-22T10:00'), endAt: at('2026-11-22T11:00'), repeatWeekly: true }, xpo, NOW);
    // domingos 22 e 29/11 — o ciclo termina em 30/11
    expect(r.occurrences.map((o) => o.startAt.toISOString())).toEqual([at('2026-11-22T10:00').toISOString(), at('2026-11-29T10:00').toISOString()]);
    const series = await db.booking.findUniqueOrThrow({ where: { id: r.booking.id } });
    expect(series.seriesUntil!.toISOString().slice(0, 10)).toBe('2026-11-30');

    // Mudar a série: horário de todas as datas, saldo conferido para elas juntas, convite de cada uma.
    const edit = (localStartTime: string, localEndTime: string, now = NOW) =>
      residentBookings.rescheduleSeries(orgId, r.booking.id, { localStartTime, localEndTime, fromDate: '2026-11-22' }, staff, now);
    const before = (await contracts.balance(orgId, xpoContractId, NOW)).cycles[0]!.availableMinutes;
    expect(await edit('14:00', '16:00')).toEqual({ updated: 2, skipped: [] });
    expect((await contracts.balance(orgId, xpoContractId, NOW)).cycles[0]!.availableMinutes).toBe(before - 120);
    for (const o of r.occurrences) expect(await db.notificationDelivery.count({ where: { idempotencyKey: `booking_request:${o.id}:1` } })).toBe(1);
    await expectDomainError(edit('08:00', '20:00'), 'validation', 'insufficient_hours');
    await expectDomainError(edit('14:15', '16:00'), 'validation');
    await expectDomainError(bookings.updateSeries(orgId, r.booking.id, { localStartTime: '08:00', localEndTime: '20:00', fromDate: '2026-11-22' }, staff), 'validation');
    await expectDomainError(
      residentBookings.rescheduleSeries(orgId, r.booking.id, { localStartTime: '14:00', localEndTime: '16:00', fromDate: '2026-11-22', spaceId: otherSpaceId }, staff, NOW),
      'validation',
    );

    // A de 22/11 já começou: fica como foi, e só a seguinte muda.
    const started = at('2026-11-22T14:30');
    expect((await bookings.nextOccurrence(orgId, r.booking.id, started)).startAt).toEqual(at('2026-11-29T14:00'));
    expect(await edit('10:00', '11:00', started)).toEqual({ updated: 1, skipped: [] });
    const occs = await db.bookingOccurrence.findMany({ where: { bookingId: r.booking.id }, orderBy: { startAt: 'asc' } });
    expect(occs.map((o) => o.startAt)).toEqual([at('2026-11-22T14:00'), at('2026-11-29T10:00')]);
    // Volta ao horário original para os próximos testes.
    await edit('10:00', '11:00');
  });
});

describe('check-in', () => {
  let occId: string;

  it('abre 15 min antes e vai até o fim; atrasado debita a reserva inteira', async () => {
    const list = await residentBookings.list(orgId, lumeId, at('2026-11-23T00:00'), at('2026-11-24T00:00'), NOW);
    occId = list[0]!.id;
    await expectDomainError(residentBookings.checkIn(orgId, lumeId, occId, 'email_link', lume, at('2026-11-23T13:44')), 'validation', 'too_early');
    const before = (await contracts.balance(orgId, contractId, at('2026-11-23T15:30'))).cycles[0]!.availableMinutes;
    const done = await residentBookings.checkIn(orgId, lumeId, occId, 'email_link', lume, at('2026-11-23T15:30'));
    expect(done).toMatchObject({ attendance: 'checked_in', checkInMethod: 'email_link' });
    const after = (await contracts.balance(orgId, contractId, at('2026-11-23T15:30'))).cycles[0]!.availableMinutes;
    expect(after).toBe(before);
    // repetir é inofensivo
    await residentBookings.checkIn(orgId, lumeId, occId, 'email_link', lume, at('2026-11-23T15:40'));
    await expectDomainError(residentBookings.cancelOccurrence(orgId, lumeId, occId, lume, at('2026-11-23T15:41')), 'validation', 'cannot_cancel');
  });

  it('depois do fim, sem check-in, não dá mais', async () => {
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-25T09:00'), endAt: at('2026-11-25T10:00') }, lume, NOW);
    await expectDomainError(residentBookings.checkIn(orgId, lumeId, r.occurrences[0]!.id, 'email_link', lume, at('2026-11-25T10:00')), 'validation', 'too_late');
  });

  it('QR da sala: reserva minha no horário → check-in pendente', async () => {
    const status = await residentBookings.roomStatus(orgId, lumeId, spaceId, at('2026-11-25T08:50'));
    expect(status.state).toBe('booking');
  });

  it('QR da sala: ocupada por outro residente → até quando', async () => {
    const status = await residentBookings.roomStatus(orgId, xpoId, spaceId, at('2026-11-23T15:00'));
    expect(status).toEqual({ state: 'occupied', until: at('2026-11-23T18:00') });
  });

  it('QR da sala sem contrato nela', async () => {
    expect(await residentBookings.roomStatus(orgId, xpoId, otherSpaceId, NOW)).toEqual({ state: 'no_contract' });
  });

  it('QR da sala livre: uso avulso limitado pelo saldo e pelo fechamento, já com check-in e sem convite', async () => {
    const t = at('2026-11-23T19:07');
    const status = await residentBookings.roomStatus(orgId, xpoId, spaceId, t);
    // XPO: 4h + 4h de ajuste − 3h − 2×1h = 3h; a sala fecha às 22h (2h53 → 2h30)
    expect(status).toMatchObject({ state: 'walk_in', availableMinutes: 180, maxMinutes: 150 });
    await expectDomainError(residentBookings.walkIn(orgId, xpoId, spaceId, 180, xpo, t), 'validation', 'too_long');
    const done = await residentBookings.walkIn(orgId, xpoId, spaceId, 60, xpo, t);
    expect(done).toMatchObject({ attendance: 'checked_in', checkInMethod: 'room_qr', minutes: 60 });
    expect(await db.notificationDelivery.count({ where: { idempotencyKey: { startsWith: `booking_request:${done.id}` } } })).toBe(0);
  });

  it('a equipe registra check-in pelo painel', async () => {
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-26T09:00'), endAt: at('2026-11-26T10:00') }, lume, NOW);
    const done = await residentBookings.checkIn(orgId, null, r.occurrences[0]!.id, 'staff', staff, at('2026-11-26T09:20'));
    expect(done.checkInMethod).toBe('staff');
  });
});

describe('encerramento', () => {
  it('encerrar cancela as reservas depois do fim; mensalidade já paga fica', async () => {
    const r = await residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-28T15:00'), endAt: at('2026-11-28T16:00') }, lume, NOW);
    await contracts.end(orgId, contractId, '2026-11-27', staff, NOW);
    const occ = await db.bookingOccurrence.findUniqueOrThrow({ where: { id: r.occurrences[0]!.id } });
    expect(occ.status).toBe('cancelled');
    // Dezembro já foi pago (teste acima): recebida não é cancelada pelo encerramento.
    const dec = await db.income.findFirstOrThrow({ where: { contractId, competence: '2026-12' } });
    expect(dec.status).toBe('received');
    await expectDomainError(residentBookings.book(orgId, lumeId, { contractId, startAt: at('2026-11-28T17:00'), endAt: at('2026-11-28T18:00') }, lume, NOW), 'validation', 'cycle_closed');
  });
});

describe('remover', () => {
  it('contrato cadastrado por engano sai com ajustes e mensalidades não pagas; com pagamento ou reserva, não', async () => {
    await expectDomainError(contracts.remove(orgId, contractId, staff), 'validation', 'contract_has_payments');

    const remoId = (await residents.create(orgId, { name: 'Remo', phone: `1197${suffix}8`, email: 'remo@teste.art' }, staff)).id;
    const c = await contracts.create(orgId, remoId, { spaceId: otherSpaceId, monthlyMinutes: 600, monthlyAmountCents: 40000, cycleDay: 1, startsOn: '2026-11-01' }, staff, at('2026-11-01T09:00'));
    await contracts.adjust(orgId, c.id, { minutes: 60, note: 'Teste' }, staff, NOW);
    const incomeIds = (await db.income.findMany({ where: { contractId: c.id }, select: { id: true } })).map((i) => i.id);
    expect(incomeIds.length).toBeGreaterThan(0);
    await contracts.remove(orgId, c.id, staff);
    expect(await db.residentContract.count({ where: { id: c.id } })).toBe(0);
    expect(await db.income.count({ where: { id: { in: incomeIds } } })).toBe(0);
    expect(await db.hourGrant.count({ where: { contractId: c.id } })).toBe(0);

    // Com reserva ativa: cancelar as reservas ou encerrar.
    const d = await contracts.create(orgId, remoId, { spaceId: otherSpaceId, monthlyMinutes: 600, cycleDay: 1, startsOn: '2026-11-01' }, staff, NOW);
    await residentBookings.book(orgId, remoId, { contractId: d.id, startAt: at('2026-11-30T20:00'), endAt: at('2026-11-30T21:00') }, { channel: 'resident', residentAccountId: 'acc-remo' }, NOW);
    await expectDomainError(contracts.remove(orgId, d.id, staff), 'validation', 'contract_has_bookings');
  });
});

describe('horas consumidas registradas pela equipe', () => {
  it('contam como usadas no mês atual; só até hoje, dentro do mês e da vigência', async () => {
    const ritaId = (await residents.create(orgId, { name: 'Rita', phone: `1197${suffix}9`, email: 'rita@teste.art' }, staff)).id;
    const c = await contracts.create(orgId, ritaId, { spaceId: otherSpaceId, monthlyMinutes: 600, cycleDay: 1, startsOn: '2026-11-05' }, staff, NOW);
    events.length = 0;
    await contracts.recordUsage(orgId, c.id, { minutes: 120, usedOn: '2026-11-20', note: '  usou sem reservar ' }, staff, NOW);
    expect(events.map((e) => e.type)).toContain('hours.changed');
    const cycle = (await contracts.balance(orgId, c.id, NOW)).cycles[0]!;
    expect(cycle).toMatchObject({ grantedMinutes: 600, adjustedMinutes: 0, usedMinutes: 120, availableMinutes: 480 });
    expect(cycle.ledger.find((e) => e.kind === 'usage')).toMatchObject({ minutes: -120, note: 'usou sem reservar', at: at('2026-11-20T00:00') });
    // A reserva pelo workspace respeita o saldo que sobrou.
    await expectDomainError(
      residentBookings.book(orgId, ritaId, { contractId: c.id, startAt: at('2026-11-25T09:00'), endAt: at('2026-11-25T17:30') }, { channel: 'resident', residentAccountId: 'acc-rita' }, NOW),
      'validation',
      'insufficient_hours',
    );

    await expectDomainError(contracts.recordUsage(orgId, c.id, { minutes: 45, usedOn: '2026-11-20' }, staff, NOW), 'validation');
    await expectDomainError(contracts.recordUsage(orgId, c.id, { minutes: 0, usedOn: '2026-11-20' }, staff, NOW), 'validation');
    await expectDomainError(contracts.recordUsage(orgId, c.id, { minutes: 60, usedOn: '2026-11-22' }, staff, NOW), 'validation', 'usage_in_future');
    await expectDomainError(contracts.recordUsage(orgId, c.id, { minutes: 60, usedOn: '2026-10-31' }, staff, NOW), 'validation', 'usage_outside_cycle');
    await expectDomainError(contracts.recordUsage(orgId, c.id, { minutes: 60, usedOn: '2026-11-04' }, staff, NOW), 'validation', 'usage_outside_contract');
  });
});
