import type { AttendancePeriod } from '@coxia/database';
import { addDays, dueDateForCompetence, type IsoDate, localDateOf } from '@coxia/shared';
import { type Actor, audit, type Db, DomainError, fromIsoDate, getOrganization, toIsoDate } from './common';

export const ATTENDANCE_PERIODS: AttendancePeriod[] = ['morning', 'afternoon', 'evening'];
/** Quem esqueceu de marcar ainda marca até 7 dias depois; dia futuro, nunca. */
export const ATTENDANCE_BACKFILL_DAYS = 7;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface AttendanceMark {
  date: IsoDate;
  period: AttendancePeriod;
  present: boolean;
}

/**
 * Presença da administração (owner e admin), como um ponto: cada pessoa marca que esteve na
 * casa de manhã, à tarde e/ou à noite. Marca hoje e até 7 dias para trás; todos veem todos.
 */
export class AttendanceService {
  constructor(private readonly db: Db) {}

  /** Mês (YYYY-MM): quem é da administração (e quem marcou no mês), as marcações e os totais. */
  async month(organizationId: string, month: string, now = new Date()) {
    if (!MONTH.test(month)) throw new DomainError('validation', 'Mês inválido (use YYYY-MM)');
    const org = await getOrganization(this.db, organizationId);
    const [y, m] = month.split('-').map(Number) as [number, number];
    const start = fromIsoDate(`${month}-01`);
    const end = fromIsoDate(dueDateForCompetence(y, m, 31));
    const rows = await this.db.staffAttendance.findMany({
      where: { organizationId, date: { gte: start, lte: end } },
      orderBy: [{ date: 'asc' }, { period: 'asc' }],
    });
    const markedIds = [...new Set(rows.map((r) => r.memberId))];
    const members = await this.db.organizationMember.findMany({
      where: { organizationId, OR: [{ role: { in: ['owner', 'admin'] } }, { id: { in: markedIds } }] },
      include: { user: { select: { id: true, name: true, avatarUpdatedAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const today = localDateOf(now, org.timezone);
    return {
      month,
      today,
      editableFrom: addDays(today, -ATTENDANCE_BACKFILL_DAYS),
      members: members
        .map((mb) => {
          const mine = rows.filter((r) => r.memberId === mb.id);
          return {
            memberId: mb.id,
            userId: mb.user.id,
            name: mb.user.name,
            avatarUpdatedAt: mb.user.avatarUpdatedAt,
            role: mb.role,
            days: new Set(mine.map((r) => toIsoDate(r.date))).size,
            periods: mine.length,
          };
        })
        .sort((a, b) => b.periods - a.periods || a.name.localeCompare(b.name, 'pt-BR')),
      entries: rows.map((r) => ({ memberId: r.memberId, date: toIsoDate(r.date), period: r.period })),
    };
  }

  /** Marca (ou desmarca) a própria presença num período. Repetir a mesma marcação não duplica. */
  async mark(organizationId: string, memberId: string, input: AttendanceMark, actor: Actor, now = new Date()) {
    if (!ISO_DATE.test(input.date)) throw new DomainError('validation', 'Data inválida');
    if (!ATTENDANCE_PERIODS.includes(input.period)) throw new DomainError('validation', 'Período inválido');
    const org = await getOrganization(this.db, organizationId);
    const today = localDateOf(now, org.timezone);
    if (input.date > today) throw new DomainError('validation', 'Não dá para marcar presença em dia futuro');
    if (input.date < addDays(today, -ATTENDANCE_BACKFILL_DAYS)) {
      throw new DomainError('validation', `Só dá para marcar presença até ${ATTENDANCE_BACKFILL_DAYS} dias atrás`);
    }
    const member = await this.db.organizationMember.findFirst({ where: { id: memberId, organizationId }, select: { id: true } });
    if (!member) throw new DomainError('not_found', 'Pessoa da equipe não encontrada');
    const key = { memberId, date: fromIsoDate(input.date), period: input.period };
    await this.db.$transaction(async (tx) => {
      const existing = await tx.staffAttendance.findUnique({ where: { memberId_date_period: key } });
      if (input.present && !existing) {
        const row = await tx.staffAttendance.create({ data: { organizationId, ...key } });
        await audit(tx, organizationId, actor, 'attendance.mark', 'staff_attendance', row.id, { after: { memberId, date: input.date, period: input.period } });
      } else if (!input.present && existing) {
        await tx.staffAttendance.delete({ where: { id: existing.id } });
        await audit(tx, organizationId, actor, 'attendance.unmark', 'staff_attendance', existing.id, { before: { memberId, date: input.date, period: input.period } });
      }
    }).catch((err: unknown) => {
      // Dois cliques ao mesmo tempo: a outra marcação já gravou.
      if ((err as { code?: string }).code !== 'P2002') throw err;
    });
    return { date: input.date, period: input.period, present: input.present };
  }
}
