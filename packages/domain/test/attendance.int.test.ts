/**
 * Presença da administração: marcar/desmarcar por período, janela de 7 dias para trás,
 * sem duplicar, e o mês com todos (totais de dias e períodos).
 * Relógio fixo: sábado, 28/11/2026, 10h (America/Sao_Paulo).
 */
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@coxia/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Actor, AttendanceService, DomainError } from '../src';

const db = createPrismaClient();
const attendance = new AttendanceService(db);
const NOW = new Date('2026-11-28T10:00:00-03:00');
const suffix = String(Date.now()).slice(-7);
let orgId: string;
let ana: { memberId: string; actor: Actor };
let bia: { memberId: string; actor: Actor };
let staffMember: string;

async function expectDomainError(p: Promise<unknown>, code: string) {
  const err = await p.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
}

beforeAll(async () => {
  orgId = (await db.organization.create({ data: { name: 'Casa Presença', slug: `pr-${randomUUID()}` } })).id;
  const mk = async (name: string, role: 'owner' | 'admin' | 'staff') => {
    const u = await db.user.create({ data: { name: `${name} ${suffix}` } });
    const m = await db.organizationMember.create({ data: { organizationId: orgId, userId: u.id, role } });
    return { memberId: m.id, actor: { channel: 'web', userId: u.id } as Actor };
  };
  ana = await mk('Ana', 'owner');
  bia = await mk('Bia', 'admin');
  staffMember = (await mk('Caio', 'staff')).memberId;
});

afterAll(async () => {
  await db.organization.deleteMany({ where: { id: orgId } });
  await db.user.deleteMany({ where: { name: { endsWith: suffix } } });
  await db.$disconnect();
});

describe('presença', () => {
  it('marca e desmarca períodos; repetir não duplica', async () => {
    await attendance.mark(orgId, ana.memberId, { date: '2026-11-28', period: 'morning', present: true }, ana.actor, NOW);
    await attendance.mark(orgId, ana.memberId, { date: '2026-11-28', period: 'morning', present: true }, ana.actor, NOW);
    await attendance.mark(orgId, ana.memberId, { date: '2026-11-28', period: 'evening', present: true }, ana.actor, NOW);
    await attendance.mark(orgId, ana.memberId, { date: '2026-11-27', period: 'afternoon', present: true }, ana.actor, NOW);
    expect(await db.staffAttendance.count({ where: { memberId: ana.memberId } })).toBe(3);

    await attendance.mark(orgId, ana.memberId, { date: '2026-11-28', period: 'evening', present: false }, ana.actor, NOW);
    await attendance.mark(orgId, ana.memberId, { date: '2026-11-26', period: 'evening', present: false }, ana.actor, NOW);
    expect(await db.staffAttendance.count({ where: { memberId: ana.memberId } })).toBe(2);
  });

  it('hoje e até 7 dias atrás; dia futuro e mais antigo, não', async () => {
    await attendance.mark(orgId, bia.memberId, { date: '2026-11-21', period: 'afternoon', present: true }, bia.actor, NOW);
    await expectDomainError(attendance.mark(orgId, bia.memberId, { date: '2026-11-20', period: 'afternoon', present: true }, bia.actor, NOW), 'validation');
    await expectDomainError(attendance.mark(orgId, bia.memberId, { date: '2026-11-29', period: 'morning', present: true }, bia.actor, NOW), 'validation');
    await expectDomainError(attendance.mark(orgId, bia.memberId, { date: '28/11/2026', period: 'morning', present: true }, bia.actor, NOW), 'validation');
    await expectDomainError(attendance.mark(orgId, 'outro', { date: '2026-11-28', period: 'morning', present: true }, bia.actor, NOW), 'not_found');
  });

  it('mês com toda a administração (staff fica de fora) e os totais', async () => {
    const m = await attendance.month(orgId, '2026-11', NOW);
    expect(m).toMatchObject({ month: '2026-11', today: '2026-11-28', editableFrom: '2026-11-21' });
    expect(m.members.map((x) => [x.name.split(' ')[0], x.days, x.periods])).toEqual([
      ['Ana', 2, 2],
      ['Bia', 1, 1],
    ]);
    expect(m.members.some((x) => x.memberId === staffMember)).toBe(false);
    expect(m.entries).toEqual([
      { memberId: bia.memberId, date: '2026-11-21', period: 'afternoon' },
      { memberId: ana.memberId, date: '2026-11-27', period: 'afternoon' },
      { memberId: ana.memberId, date: '2026-11-28', period: 'morning' },
    ]);
    expect((await attendance.month(orgId, '2026-10', NOW)).entries).toEqual([]);
    await expectDomainError(attendance.month(orgId, '2026-13', NOW), 'validation');
  });
});
