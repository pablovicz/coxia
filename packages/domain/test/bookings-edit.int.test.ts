/**
 * Editar reserva pelo painel: dados (atividade, responsável, valores), horário e sala, de uma data
 * ou da série. Relógio fixo: sexta, 13/11/2026 (America/Sao_Paulo).
 */
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@coxia/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Actor, BookingService, type DomainEvent, DomainError, SpaceService } from '../src';

const db = createPrismaClient();
const actor: Actor = { channel: 'web', userId: null };
const at = (local: string) => new Date(`${local}-03:00`);
const NOW = at('2026-11-13T08:00');
const events: DomainEvent[] = [];
const bookings = new BookingService(db, { publish: (e: DomainEvent) => events.push(e) });
const spaces = new SpaceService(db);
const suffix = String(Date.now()).slice(-6);
let orgId: string;
let grande: string;
let pequena: string;

async function expectDomainError(p: Promise<unknown>, code: string) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
}

beforeAll(async () => {
  orgId = (await db.organization.create({ data: { name: 'Casa Teste', slug: `edit-${randomUUID()}` } })).id;
  const rules = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: '08:00', closesAt: '22:00' }));
  grande = (await spaces.create(orgId, { name: 'Sala Grande' }, actor)).id;
  pequena = (await spaces.create(orgId, { name: 'Sala Pequena' }, actor)).id;
  await spaces.setAvailability(orgId, grande, rules, actor);
  await spaces.setAvailability(orgId, pequena, rules, actor);
});

afterAll(async () => {
  await db.organization.delete({ where: { id: orgId } }).catch(() => undefined);
  await db.$disconnect();
});

describe('editar uma reserva avulsa', () => {
  it('só os dados: não mexe no horário e guarda o responsável novo', async () => {
    const r = await bookings.create(orgId, { spaceId: grande, startAt: at('2026-11-16T09:00'), endAt: at('2026-11-16T11:00'), title: 'Ensaio', responsibleName: 'Bia', hourlyRateCents: 8000 }, actor, NOW);
    const id = r.occurrences[0]!.id;
    const edited = await bookings.updateOccurrence(
      orgId,
      id,
      { details: { title: ' Ensaio aberto ', responsibleName: 'Micaela', responsiblePhone: `1198${suffix}1`, hourlyRateCents: null, notifyOneHourBefore: true } },
      actor,
    );
    expect(edited).toMatchObject({ startAt: at('2026-11-16T09:00'), endAt: at('2026-11-16T11:00') });
    expect(edited.booking).toMatchObject({ title: 'Ensaio aberto', responsibleName: 'Micaela', responsiblePhone: `551198${suffix}1`, hourlyRateCents: null, notifyOneHourBefore: true });
    expect(edited.booking.contactId).toBeTruthy();
    expect(await db.auditEvent.count({ where: { organizationId: orgId, action: 'booking.update_occurrence', entityId: id } })).toBe(0);
    await expectDomainError(bookings.updateOccurrence(orgId, id, { details: { hourlyRateCents: -1 } }, actor), 'validation');
  });

  it('muda de dia, horário e sala, e avisa as duas salas', async () => {
    const r = await bookings.create(orgId, { spaceId: grande, startAt: at('2026-11-17T09:00'), endAt: at('2026-11-17T11:00'), title: 'Dança' }, actor, NOW);
    events.length = 0;
    const moved = await bookings.updateOccurrence(orgId, r.occurrences[0]!.id, { startAt: at('2026-11-18T10:00'), endAt: at('2026-11-18T13:00'), spaceId: pequena }, actor);
    expect(moved).toMatchObject({ startAt: at('2026-11-18T10:00'), endAt: at('2026-11-18T13:00'), spaceId: pequena, isException: false });
    expect((await db.booking.findUniqueOrThrow({ where: { id: r.booking.id } })).spaceId).toBe(pequena);
    expect(new Set(events.map((e) => e.spaceId))).toEqual(new Set([grande, pequena]));
  });

  it('conflito desfaz tudo, inclusive os dados', async () => {
    const r = await bookings.create(orgId, { spaceId: grande, startAt: at('2026-11-19T09:00'), endAt: at('2026-11-19T10:00'), title: 'Leitura' }, actor, NOW);
    await bookings.create(orgId, { spaceId: grande, startAt: at('2026-11-19T14:00'), endAt: at('2026-11-19T16:00') }, actor, NOW);
    const id = r.occurrences[0]!.id;
    await expectDomainError(bookings.updateOccurrence(orgId, id, { startAt: at('2026-11-19T15:00'), endAt: at('2026-11-19T17:00'), details: { title: 'Outro' } }, actor), 'conflict');
    expect(await bookings.getOccurrence(orgId, id)).toMatchObject({ startAt: at('2026-11-19T09:00'), booking: { title: 'Leitura' } });
    // Esticar por cima do próprio horário não é conflito.
    await bookings.updateOccurrence(orgId, id, { endAt: at('2026-11-19T11:00') }, actor);
  });
});

describe('editar uma série', () => {
  it('dados numa data valem para a série e para os outros dias do grupo; a data não vira exceção', async () => {
    const r = await bookings.create(
      orgId,
      {
        spaceId: pequena,
        weekly: { startsOn: '2026-11-23', until: '2026-12-04', slots: [{ weekday: 1, start: '09:00', end: '10:00' }, { weekday: 5, start: '18:00', end: '20:00' }] },
        title: 'Aulas',
        responsibleName: 'Lume',
      },
      actor,
      NOW,
    );
    expect(r.bookings).toHaveLength(2);
    const edited = await bookings.updateOccurrence(orgId, r.occurrences[0]!.id, { details: { title: 'Aulas de voz', responsibleName: 'Lume', responsiblePhone: `1198${suffix}2` } }, actor);
    expect(edited.isException).toBe(false);
    const all = await db.booking.findMany({ where: { groupId: r.booking.groupId } });
    expect(all.map((b) => b.title)).toEqual(['Aulas de voz', 'Aulas de voz']);
    expect(await db.resident.count({ where: { contactId: edited.booking.contactId! } })).toBe(1);
  });

  it('horário e sala desta data em diante; as anteriores ficam como estavam', async () => {
    const r = await bookings.create(
      orgId,
      { spaceId: grande, startAt: at('2026-11-25T10:00'), endAt: at('2026-11-25T11:00'), recurrence: { rule: 'FREQ=WEEKLY;BYDAY=WE', until: '2026-12-16' } },
      actor,
      NOW,
    );
    const res = await bookings.updateSeries(
      orgId,
      r.booking.id,
      { localStartTime: '15:00', localEndTime: '17:00', fromDate: '2026-12-02', spaceId: pequena, details: { title: 'Teatro' } },
      actor,
    );
    expect(res).toEqual({ updated: 3, skipped: [] });
    const occs = await db.bookingOccurrence.findMany({ where: { bookingId: r.booking.id }, orderBy: { startAt: 'asc' } });
    expect(occs.map((o) => [o.startAt, o.spaceId])).toEqual([
      [at('2026-11-25T10:00'), grande],
      [at('2026-12-02T15:00'), pequena],
      [at('2026-12-09T15:00'), pequena],
      [at('2026-12-16T15:00'), pequena],
    ]);
    expect(await db.booking.findUniqueOrThrow({ where: { id: r.booking.id } })).toMatchObject({ localStartTime: '15:00', localEndTime: '17:00', spaceId: pequena, title: 'Teatro' });
  });
});
