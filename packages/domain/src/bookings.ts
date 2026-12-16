import { isBookingOverlapError, type Prisma } from '@coxia/database';
import {
  addDays,
  assertValidInterval,
  expandDates,
  formatRRule,
  type IsoDate,
  localDateOf,
  localDayBoundsUtc,
  normalizeBrPhone,
  normalizeText,
  parseRRule,
  zonedToUtc,
} from '@coxia/shared';
import { randomUUID } from 'node:crypto';
import { DateTime } from 'luxon';
import {
  clipIntervals,
  type Interval,
  type OpeningRule,
  openIntervals,
  subtractIntervals,
  withinOperatingHours,
} from './availability';
import {
  type Actor,
  audit,
  type Db,
  type DomainEvent,
  type DomainEventPublisher,
  DomainError,
  emit,
  fromIsoDate,
  getOrganization,
  NO_EVENTS,
  toIsoDate,
  type Tx,
} from './common';
import { enqueueBookingEmails } from './resident-emails';
import { ensureResident } from './residents';
import { assertBookable } from './spaces';

/** Quanto à frente as ocorrências de séries sem fim ficam materializadas. */
export const SERIES_HORIZON_DAYS = 182;

/**
 * Até onde materializar uma série nova: o horizonte conta a partir de hoje ou, se a série só
 * começa no futuro (ex.: criada em dezembro para começar em janeiro), a partir do início dela.
 * O job diário segue estendendo quando hoje + horizonte passar desse ponto.
 */
function seriesHorizon(startsOn: IsoDate, until: IsoDate | null, tz: string, now: Date): IsoDate {
  const today = localDateOf(now, tz);
  const limit = addDays(startsOn > today ? startsOn : today, SERIES_HORIZON_DAYS);
  return until && until < limit ? until : limit;
}

export type ConflictReason = 'overlap' | 'blocked' | 'outside_hours';

export interface Conflict {
  startAt: Date;
  endAt: Date;
  reason: ConflictReason;
  /** Reserva com que conflita (quando reason = overlap). */
  with?: { occurrenceId: string; bookingId: string; title: string | null; responsibleName: string | null; startAt: Date; endAt: Date };
  /** Bloqueio com que conflita (quando reason = blocked). */
  block?: { id: string; reason: string | null };
}

/** Um dia da semana com o seu horário, em hora local (reserva semanal com horários diferentes por dia). */
export interface WeeklySlot {
  /** ISO: 1 = segunda … 7 = domingo. */
  weekday: number;
  start: string; // HH:mm
  end: string; // HH:mm
}

export interface CreateBookingInput {
  spaceId: string;
  /** Reserva única (ou primeira data da série de `recurrence`). Dispensado quando há `weekly`. */
  startAt?: Date;
  endAt?: Date;
  /**
   * Semanal em vários dias, cada um com seu horário (ex.: seg e qua 14h–17h, sex 9h–12h).
   * Vira uma série por horário, todas no mesmo grupo.
   */
  weekly?: { startsOn: IsoDate; until?: IsoDate | null; slots: WeeklySlot[] } | null;
  title?: string | null;
  /** Quem vai usar a sala: contato cadastrado ou nome + telefone (vira contato). */
  contactId?: string | null;
  responsibleName?: string | null;
  responsiblePhone?: string | null;
  /** Valor da hora desta reserva; ausente = o da sala (desconto pontual = valor menor). */
  hourlyRateCents?: number | null;
  /** Valor do período (4h) desta reserva; ausente = o da sala. */
  periodRateCents?: number | null;
  notes?: string | null;
  status?: 'confirmed' | 'tentative';
  /** RRULE semanal/mensal em datas locais; a primeira ocorrência é startAt/endAt. */
  recurrence?: { rule: string; until?: IsoDate | null } | null;
  notifyOneHourBefore?: boolean;
  /** "fail": qualquer conflito rejeita tudo; "skip": cria o que couber e relata o resto. */
  onConflict?: 'fail' | 'skip';
  /** Reserva de residente: consome as horas do contrato (ResidentBookingService). */
  contractId?: string | null;
  source?: 'staff' | 'resident';
  /** Nome e descrição internos do residente (a equipe não vê). */
  residentLabel?: string | null;
  residentNotes?: string | null;
  /**
   * Chamado dentro da transação, antes de gravar, com os intervalos que serão criados
   * (ex.: trava o contrato e confere o saldo). Lançar desfaz tudo.
   */
  beforeInsert?: (tx: Tx, intervals: Interval[]) => Promise<void>;
  /** Reserva de contrato: manda o convite .ics por e-mail (padrão). O uso avulso pelo QR não manda. */
  sendInvites?: boolean;
}

const hhmm = (instant: Date, timezone: string) => DateTime.fromJSDate(instant, { zone: timezone }).toFormat('HH:mm');
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Dados da reserva que não são "quando e onde". Campo ausente fica como está. */
export type BookingDetailsInput = Pick<
  CreateBookingInput,
  'title' | 'contactId' | 'responsibleName' | 'responsiblePhone' | 'hourlyRateCents' | 'periodRateCents' | 'notifyOneHourBefore'
>;

type BookingDetailsData = Pick<
  Prisma.BookingUncheckedUpdateManyInput,
  'title' | 'responsibleName' | 'responsiblePhone' | 'hourlyRateCents' | 'periodRateCents' | 'notifyOneHourBefore'
> & { contactId?: string | null };

export interface UpdateOccurrenceInput {
  startAt?: Date;
  endAt?: Date;
  spaceId?: string;
  details?: BookingDetailsInput;
}

export interface UpdateSeriesInput {
  localStartTime: string;
  localEndTime: string;
  fromDate: IsoDate;
  spaceId?: string;
  onConflict?: 'fail' | 'skip';
  details?: BookingDetailsInput;
}

/** Uma data da série que muda: de `before` para `start`–`end`. */
export interface SeriesMove extends Interval {
  id: string;
  before: { startAt: Date; endAt: Date };
}

type BookingPlan = {
  intervals: Interval[];
  series: { rule: string; startsOn: IsoDate; localStart: string; localEnd: string; until: IsoDate | null; horizon: IsoDate } | null;
};

const occurrenceInclude = {
  booking: {
    select: {
      id: true,
      title: true,
      responsibleName: true,
      responsiblePhone: true,
      contactId: true,
      hourlyRateCents: true,
      periodRateCents: true,
      groupId: true,
      notes: true,
      notifyOneHourBefore: true,
      recurrenceRule: true,
      status: true,
      contractId: true,
      source: true,
    },
  },
  space: { select: { id: true, name: true, color: true, icon: true } },
} satisfies Prisma.BookingOccurrenceInclude;

export type OccurrenceWithBooking = Prisma.BookingOccurrenceGetPayload<{ include: typeof occurrenceInclude }>;

export class BookingService {
  constructor(
    private readonly db: Db,
    private readonly events: DomainEventPublisher = NO_EVENTS,
  ) {}

  /**
   * Avisa as telas abertas (painel e workspace do residente) que estas reservas mudaram.
   * `spaceIds`: salas afetadas além da atual da reserva (ex.: a de onde ela saiu).
   */
  async notifyChanged(bookingIds: string[], spaceIds: string[] = []) {
    if (!bookingIds.length) return;
    const bookings = await this.db.booking.findMany({
      where: { id: { in: bookingIds } },
      select: { organizationId: true, spaceId: true, contractId: true, contract: { select: { residentId: true } } },
    });
    const seen = new Set<string>();
    const list: DomainEvent[] = [];
    for (const b of bookings) {
      const key = `${b.spaceId}:${b.contractId ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ organizationId: b.organizationId, type: 'booking.changed', spaceId: b.spaceId, contractId: b.contractId, residentId: b.contract?.residentId ?? null });
      if (b.contractId) list.push({ organizationId: b.organizationId, type: 'hours.changed', contractId: b.contractId, residentId: b.contract?.residentId ?? null });
    }
    const organizationId = bookings[0]?.organizationId;
    const covered = new Set(bookings.map((b) => b.spaceId));
    for (const spaceId of new Set(spaceIds)) {
      if (organizationId && !covered.has(spaceId)) list.push({ organizationId, type: 'booking.changed', spaceId });
    }
    emit(this.events, ...list);
  }

  // ───────────── consultas ─────────────

  listOccurrences(organizationId: string, from: Date, to: Date, opts: { spaceId?: string; includeCancelled?: boolean } = {}) {
    return this.db.bookingOccurrence.findMany({
      where: {
        organizationId,
        ...(opts.spaceId ? { spaceId: opts.spaceId } : {}),
        ...(opts.includeCancelled ? {} : { status: { not: 'cancelled' } }),
        startAt: { lt: to },
        endAt: { gt: from },
      },
      include: occurrenceInclude,
      orderBy: [{ startAt: 'asc' }, { space: { sortOrder: 'asc' } }],
    });
  }

  async getOccurrence(organizationId: string, occurrenceId: string) {
    const occ = await this.db.bookingOccurrence.findFirst({ where: { id: occurrenceId, organizationId }, include: occurrenceInclude });
    if (!occ) throw new DomainError('not_found', 'Reserva não encontrada');
    return occ;
  }

  /** Reserva de residente: consome as horas de um contrato e segue as regras dele. */
  async usesContract(organizationId: string, bookingId: string) {
    return (await this.db.booking.count({ where: { id: bookingId, organizationId, contractId: { not: null } } })) > 0;
  }

  /** Próxima data de uma série, para editá-la a partir dali (as que seguem o horário da série primeiro). */
  async nextOccurrence(organizationId: string, bookingId: string, now = new Date()) {
    const occ = await this.db.bookingOccurrence.findFirst({
      where: { organizationId, bookingId, status: { not: 'cancelled' }, startAt: { gt: now } },
      include: occurrenceInclude,
      orderBy: [{ isException: 'asc' }, { startAt: 'asc' }],
    });
    if (!occ) throw new DomainError('not_found', 'Esta reserva não tem próximas datas');
    return occ;
  }

  /** Horários livres por sala num dia local, opcionalmente recortados a uma janela. */
  async availability(organizationId: string, date: IsoDate, opts: { spaceId?: string; window?: Interval } = {}) {
    const org = await getOrganization(this.db, organizationId);
    const day = localDayBoundsUtc(date, org.timezone);
    const spaces = await this.db.space.findMany({
      where: { organizationId, active: true, status: 'available', ...(opts.spaceId ? { id: opts.spaceId } : {}) },
      include: { availabilityRules: true },
      orderBy: { sortOrder: 'asc' },
    });
    const [occurrences, blocks] = await Promise.all([
      this.listOccurrences(organizationId, day.start, day.end),
      this.db.spaceBlock.findMany({ where: { organizationId, startAt: { lt: day.end }, endAt: { gt: day.start } } }),
    ]);
    return spaces.map((space) => {
      const busy = [
        ...occurrences.filter((o) => o.spaceId === space.id).map((o) => ({ start: o.startAt, end: o.endAt })),
        ...blocks.filter((b) => b.spaceId === space.id).map((b) => ({ start: b.startAt, end: b.endAt })),
      ];
      let free = subtractIntervals(openIntervals(space.availabilityRules, date, org.timezone), busy);
      if (opts.window) free = clipIntervals(free, opts.window);
      return {
        space: { id: space.id, name: space.name },
        free,
        occurrences: occurrences.filter((o) => o.spaceId === space.id),
      };
    });
  }

  /**
   * Reservas candidatas para "cancela a reserva das 15h de amanhã": no mesmo dia local,
   * contendo o horário ou começando até 30 min dele.
   */
  async findAround(organizationId: string, around: Date, spaceId?: string | null) {
    const org = await getOrganization(this.db, organizationId);
    const day = localDayBoundsUtc(localDateOf(around, org.timezone), org.timezone);
    const sameDay = await this.listOccurrences(organizationId, day.start, day.end, { spaceId: spaceId ?? undefined });
    return sameDay.filter(
      (o) => (o.startAt <= around && around < o.endAt) || Math.abs(o.startAt.getTime() - around.getTime()) <= 30 * 60_000,
    );
  }

  // ───────────── criação ─────────────

  async create(organizationId: string, input: CreateBookingInput, actor: Actor, now = new Date()) {
    const org = await getOrganization(this.db, organizationId);
    const tz = org.timezone;
    const space = await this.db.space.findFirst({
      where: { id: input.spaceId, organizationId, active: true },
      include: { availabilityRules: true },
    });
    if (!space) throw new DomainError('not_found', 'Sala não encontrada');
    assertBookable(space);
    assertRates(input);

    const plans = input.weekly ? this.planWeekly(input.weekly, tz, now) : [this.planSingle(input, tz, now)];
    const intervals = plans.flatMap((p) => p.intervals);
    const conflicts = await this.findConflicts(this.db, space.id, space.availabilityRules, intervals, tz);
    const conflictStarts = new Set(conflicts.map((c) => c.startAt.getTime()));
    const creatable = intervals.filter((i) => !conflictStarts.has(i.start.getTime()));

    if (conflicts.length > 0 && (input.onConflict ?? 'fail') === 'fail') {
      throw new DomainError('conflict', conflictMessage(conflicts), { conflicts });
    }
    if (creatable.length === 0) throw new DomainError('conflict', conflictMessage(conflicts), { conflicts });

    const person = await this.resolvePerson(organizationId, input);
    const rate = input.hourlyRateCents !== undefined ? input.hourlyRateCents : space.hourlyRateCents;
    const periodRate = input.periodRateCents !== undefined ? input.periodRateCents : space.periodRateCents;
    const groupId = plans.length > 1 ? randomUUID() : null;

    try {
      const result = await this.db.$transaction(async (tx) => {
        if (input.beforeInsert) await input.beforeInsert(tx, creatable);
        const bookings = [];
        for (const plan of plans) {
          const toCreate = plan.intervals.filter((i) => !conflictStarts.has(i.start.getTime()));
          const series = plan.series;
          const booking = await tx.booking.create({
            data: {
              organizationId,
              spaceId: space.id,
              title: input.title?.trim() || null,
              contactId: person.contactId,
              responsibleName: person.name,
              responsiblePhone: person.phone,
              hourlyRateCents: rate ?? null,
              periodRateCents: periodRate ?? null,
              groupId,
              notes: input.notes?.trim() || null,
              status: input.status ?? 'confirmed',
              notifyOneHourBefore: input.notifyOneHourBefore ?? false,
              contractId: input.contractId ?? null,
              source: input.source ?? 'staff',
              residentLabel: input.residentLabel ?? null,
              residentNotes: input.residentNotes ?? null,
              createdByPhone: actor.phone ?? null,
              sourceMessageId: actor.sourceMessageId ?? null,
              ...(series
                ? {
                    recurrenceRule: series.rule,
                    seriesStartsOn: fromIsoDate(series.startsOn),
                    seriesUntil: series.until ? fromIsoDate(series.until) : null,
                    localStartTime: series.localStart,
                    localEndTime: series.localEnd,
                    materializedUntil: fromIsoDate(series.horizon),
                  }
                : {}),
            },
          });
          if (toCreate.length) {
            await tx.bookingOccurrence.createMany({
              data: toCreate.map((i) => ({
                organizationId,
                bookingId: booking.id,
                spaceId: space.id,
                startAt: i.start,
                endAt: i.end,
                status: booking.status,
              })),
            });
          }
          bookings.push(booking);
        }
        if (person.contactId && plans.some((p) => p.series)) await this.markResident(tx, organizationId, person.contactId);
        const occurrences = await tx.bookingOccurrence.findMany({
          where: { bookingId: { in: bookings.map((b) => b.id) } },
          include: occurrenceInclude,
          orderBy: { startAt: 'asc' },
        });
        await audit(tx, organizationId, actor, 'booking.create', 'booking', bookings[0]!.id, {
          after: { bookings: bookings.map((b) => b.id), groupId, occurrences: occurrences.length, skipped: conflicts.length, contractId: input.contractId ?? null },
        });
        if (input.contractId && input.sendInvites !== false) await enqueueBookingEmails(tx, occurrences.map((o) => o.id), 'REQUEST');
        return { booking: bookings[0]!, bookings, occurrences, skipped: conflicts };
      });
      await this.notifyChanged(result.bookings.map((b) => b.id));
      return result;
    } catch (err) {
      // Outra reserva entrou entre a checagem e o insert: o banco garante a regra.
      if (isBookingOverlapError(err)) {
        throw new DomainError('conflict', 'O horário acabou de ser reservado por outra pessoa. Consulte a agenda novamente.');
      }
      throw err;
    }
  }

  /** Reserva única ou série com um só horário (RRULE). */
  private planSingle(input: CreateBookingInput, tz: string, now: Date): BookingPlan {
    if (!input.startAt || !input.endAt) throw new DomainError('validation', 'Informe início e fim da reserva');
    assertInterval(input.startAt, input.endAt);
    if (!input.recurrence) return { intervals: [{ start: input.startAt, end: input.endAt }], series: null };
    const startsOn = localDateOf(input.startAt, tz);
    if (localDateOf(input.endAt, tz) !== startsOn) {
      throw new DomainError('validation', 'Reservas recorrentes precisam começar e terminar no mesmo dia');
    }
    let rule;
    try {
      rule = parseRRule(input.recurrence.rule);
    } catch (e) {
      throw new DomainError('validation', `Recorrência inválida: ${(e as Error).message}`);
    }
    const until = input.recurrence.until ?? rule.until;
    const horizon = seriesHorizon(startsOn, until, tz, now);
    const localStart = hhmm(input.startAt, tz);
    const localEnd = hhmm(input.endAt, tz);
    const intervals = expandDates({ ...rule, until }, startsOn, startsOn, horizon).map((date) => ({
      start: zonedToUtc(date, localStart, tz),
      end: zonedToUtc(date, localEnd, tz),
    }));
    if (intervals.length === 0) throw new DomainError('validation', 'A recorrência não gera nenhuma data');
    return { intervals, series: { rule: formatRRule({ ...rule, until: null }), startsOn, localStart, localEnd, until, horizon } };
  }

  /** Semanal com horário por dia: agrupa os dias de mesmo horário numa série (BYDAY), uma por horário. */
  private planWeekly(weekly: NonNullable<CreateBookingInput['weekly']>, tz: string, now: Date): BookingPlan[] {
    if (!weekly.slots.length) throw new DomainError('validation', 'Escolha pelo menos um dia da semana');
    const seen = new Set<number>();
    for (const slot of weekly.slots) {
      if (!Number.isInteger(slot.weekday) || slot.weekday < 1 || slot.weekday > 7) throw new DomainError('validation', 'Dia da semana inválido');
      if (seen.has(slot.weekday)) throw new DomainError('validation', 'Cada dia da semana aparece uma vez só');
      seen.add(slot.weekday);
      if (!HHMM.test(slot.start) || !HHMM.test(slot.end) || slot.start >= slot.end) {
        throw new DomainError('validation', `Horário inválido: ${slot.start}–${slot.end}`);
      }
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(weekly.startsOn)) throw new DomainError('validation', 'Informe a data de início');
    const until = weekly.until ?? null;
    if (until && until < weekly.startsOn) throw new DomainError('validation', 'A data final deve ser depois do início');
    const horizon = seriesHorizon(weekly.startsOn, until, tz, now);

    const groups = new Map<string, number[]>();
    for (const slot of weekly.slots) {
      const key = `${slot.start}-${slot.end}`;
      groups.set(key, [...(groups.get(key) ?? []), slot.weekday]);
    }
    const plans: BookingPlan[] = [];
    for (const [key, days] of groups) {
      const [localStart, localEnd] = key.split('-') as [string, string];
      const byWeekday = [...days].sort((a, b) => a - b);
      const rule = { freq: 'WEEKLY' as const, interval: 1, byWeekday, byMonthDay: null, until, count: null };
      const intervals = expandDates(rule, weekly.startsOn, weekly.startsOn, horizon).map((date) => ({
        start: zonedToUtc(date, localStart, tz),
        end: zonedToUtc(date, localEnd, tz),
      }));
      if (!intervals.length) continue;
      // A série começa na primeira data real (o dia de início pode não ser um dos dias escolhidos).
      const startsOn = localDateOf(intervals[0]!.start, tz);
      plans.push({ intervals, series: { rule: formatRRule({ ...rule, until: null }), startsOn, localStart, localEnd, until, horizon } });
    }
    if (!plans.length) throw new DomainError('validation', 'A recorrência não gera nenhuma data');
    return plans;
  }

  /**
   * Quem vai usar a sala. Contato cadastrado (por id) ou nome + telefone digitados, que viram
   * contato (ou reaproveitam o existente pelo telefone). Sem telefone, fica só o nome.
   */
  private async resolvePerson(organizationId: string, input: Pick<CreateBookingInput, 'contactId' | 'responsibleName' | 'responsiblePhone'>): Promise<{ contactId: string | null; name: string | null; phone: string | null }> {
    if (input.contactId) {
      const c = await this.db.contact.findFirst({ where: { id: input.contactId, organizationId } });
      if (!c) throw new DomainError('not_found', 'Contato não encontrado');
      return { contactId: c.id, name: c.name ?? c.whatsappName ?? input.responsibleName?.trim() ?? null, phone: c.phone };
    }
    const name = input.responsibleName?.trim() || null;
    if (!input.responsiblePhone) return { contactId: null, name, phone: null };
    const phone = normalizeBrPhone(input.responsiblePhone);
    if (!phone || phone.length < 10 || phone.length > 15) throw new DomainError('validation', 'Telefone do contato inválido');
    const existing = await this.db.contact.findUnique({ where: { organizationId_phone: { organizationId, phone } } });
    if (existing) return { contactId: existing.id, name: existing.name ?? existing.whatsappName ?? name, phone };
    try {
      const created = await this.db.contact.create({ data: { organizationId, phone, name, searchName: normalizeText(name ?? '') } });
      return { contactId: created.id, name, phone };
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        const c = await this.db.contact.findUniqueOrThrow({ where: { organizationId_phone: { organizationId, phone } } });
        return { contactId: c.id, name: c.name ?? c.whatsappName ?? name, phone };
      }
      throw err;
    }
  }

  // ───────────── cancelamento ─────────────

  async cancelOccurrence(organizationId: string, occurrenceId: string, actor: Actor) {
    const occ = await this.getOccurrence(organizationId, occurrenceId);
    if (occ.status === 'cancelled') return occ;
    const result = await this.db.$transaction(async (tx) => {
      const updated = await tx.bookingOccurrence.update({
        where: { id: occurrenceId },
        data: { status: 'cancelled', cancelledAt: new Date() },
        include: occurrenceInclude,
      });
      await enqueueBookingEmails(tx, [occurrenceId], 'CANCEL');
      const remaining = await tx.bookingOccurrence.count({ where: { bookingId: occ.bookingId, status: { not: 'cancelled' } } });
      if (remaining === 0 && !occ.booking.recurrenceRule) {
        await tx.booking.update({ where: { id: occ.bookingId }, data: { status: 'cancelled' } });
      }
      await audit(tx, organizationId, actor, 'booking.cancel_occurrence', 'booking_occurrence', occurrenceId, {
        before: { status: occ.status },
        after: { status: 'cancelled' },
      });
      return updated;
    });
    await this.notifyChanged([occ.bookingId]);
    return result;
  }

  /** Cancela a série a partir de `fromDate` (local, inclusive) e impede novas ocorrências. */
  /**
   * Cancela a série a partir de `fromDate` (local, inclusive) e impede novas ocorrências.
   * `wholeGroup`: numa reserva semanal com horários por dia, cancela todos os dias juntos.
   */
  async cancelSeries(organizationId: string, bookingId: string, fromDate: IsoDate, actor: Actor, opts: { wholeGroup?: boolean } = {}) {
    const org = await getOrganization(this.db, organizationId);
    const booking = await this.db.booking.findFirst({ where: { id: bookingId, organizationId } });
    if (!booking) throw new DomainError('not_found', 'Reserva não encontrada');
    const ids =
      opts.wholeGroup && booking.groupId
        ? (await this.db.booking.findMany({ where: { organizationId, groupId: booking.groupId }, select: { id: true } })).map((b) => b.id)
        : [bookingId];
    const from = localDayBoundsUtc(fromDate, org.timezone).start;
    const result = await this.db.$transaction(async (tx) => {
      let cancelled = 0;
      for (const id of ids) {
        const where = { bookingId: id, status: { not: 'cancelled' as const }, startAt: { gte: from } };
        const targets = booking.contractId ? (await tx.bookingOccurrence.findMany({ where, select: { id: true } })).map((o) => o.id) : [];
        const { count } = await tx.bookingOccurrence.updateMany({ where, data: { status: 'cancelled', cancelledAt: new Date() } });
        await enqueueBookingEmails(tx, targets, 'CANCEL');
        cancelled += count;
        const remaining = await tx.bookingOccurrence.count({ where: { bookingId: id, status: { not: 'cancelled' } } });
        await tx.booking.update({
          where: { id },
          data: {
            seriesUntil: fromIsoDate(addDays(fromDate, -1)),
            ...(remaining === 0 ? { status: 'cancelled' } : {}),
          },
        });
      }
      await audit(tx, organizationId, actor, 'booking.cancel_series', 'booking', bookingId, { after: { fromDate, cancelled, bookings: ids } });
      return { cancelled };
    });
    await this.notifyChanged(ids);
    return result;
  }

  // ───────────── alteração ─────────────

  /**
   * Altera uma data: dia, horário e sala (numa série, ela vira exceção) e/ou os dados da reserva
   * (`details`, que valem para todas as datas dela). Só o que mudou é gravado.
   */
  async updateOccurrence(organizationId: string, occurrenceId: string, input: UpdateOccurrenceInput, actor: Actor, opts: { beforeMove?: (tx: Tx) => Promise<void> } = {}) {
    const occ = await this.getOccurrence(organizationId, occurrenceId);
    if (occ.status === 'cancelled') throw new DomainError('validation', 'Reserva cancelada não pode ser alterada');
    const startAt = input.startAt ?? occ.startAt;
    const endAt = input.endAt ?? occ.endAt;
    const spaceId = input.spaceId ?? occ.spaceId;
    assertInterval(startAt, endAt);
    if (occ.booking.contractId && spaceId !== occ.spaceId) throw new DomainError('validation', 'A sala da reserva de residente é a do contrato');
    const moves = startAt.getTime() !== occ.startAt.getTime() || endAt.getTime() !== occ.endAt.getTime() || spaceId !== occ.spaceId;

    if (moves) {
      const org = await getOrganization(this.db, organizationId);
      const space = await this.bookableSpace(organizationId, spaceId);
      const conflicts = await this.findConflicts(this.db, spaceId, space.availabilityRules, [{ start: startAt, end: endAt }], org.timezone, [occurrenceId]);
      if (conflicts.length) throw new DomainError('conflict', conflictMessage(conflicts), { conflicts });
    }
    const details = input.details ? await this.prepareDetails(organizationId, occ.booking, input.details) : null;
    if (!moves && !details) return occ;

    try {
      const result = await this.db.$transaction(async (tx) => {
        if (details) await this.applyDetails(tx, organizationId, occ.booking, details, actor);
        if (moves) {
          if (opts.beforeMove) await opts.beforeMove(tx);
          await tx.bookingOccurrence.update({ where: { id: occurrenceId }, data: { startAt, endAt, spaceId, isException: !!occ.booking.recurrenceRule } });
          if (!occ.booking.recurrenceRule && spaceId !== occ.spaceId) await tx.booking.update({ where: { id: occ.bookingId }, data: { spaceId } });
          await enqueueBookingEmails(tx, [occurrenceId], 'REQUEST', { bump: true });
          await audit(tx, organizationId, actor, 'booking.update_occurrence', 'booking_occurrence', occurrenceId, {
            before: { startAt: occ.startAt, endAt: occ.endAt, spaceId: occ.spaceId },
            after: { startAt, endAt, spaceId },
          });
        }
        return tx.bookingOccurrence.findUniqueOrThrow({ where: { id: occurrenceId }, include: occurrenceInclude });
      });
      await this.notifyChanged([occ.bookingId], [occ.spaceId, spaceId]);
      return result;
    } catch (err) {
      if (isBookingOverlapError(err)) throw new DomainError('conflict', 'O horário acabou de ser reservado por outra pessoa.');
      throw err;
    }
  }

  /**
   * Altera o horário local (e a sala) da série a partir de `fromDate`. Ocorrências marcadas como
   * exceção não mudam. Com onConflict="skip", as que não couberem ficam como estavam e são relatadas.
   * Série de residente só com `rules` (ResidentBookingService.rescheduleSeries): confere o contrato
   * e o saldo dentro da transação, e só mexe no que ainda não começou.
   */
  async updateSeries(
    organizationId: string,
    bookingId: string,
    input: UpdateSeriesInput,
    actor: Actor,
    rules?: { now: Date; beforeMove: (tx: Tx, moves: SeriesMove[]) => Promise<void> },
  ) {
    if (!HHMM.test(input.localStartTime) || !HHMM.test(input.localEndTime) || input.localStartTime >= input.localEndTime) {
      throw new DomainError('validation', 'Horário inválido');
    }
    const org = await getOrganization(this.db, organizationId);
    const tz = org.timezone;
    const booking = await this.db.booking.findFirst({
      where: { id: bookingId, organizationId },
      include: { space: { include: { availabilityRules: true } } },
    });
    if (!booking?.recurrenceRule) throw new DomainError('not_found', 'Série não encontrada');
    if (booking.contractId && !rules) throw new DomainError('validation', 'Esta série usa o saldo de um contrato de residente');
    const spaceId = input.spaceId ?? booking.spaceId;
    if (booking.contractId && spaceId !== booking.spaceId) throw new DomainError('validation', 'A sala da reserva de residente é a do contrato');
    const space = spaceId === booking.spaceId ? booking.space : await this.bookableSpace(organizationId, spaceId);

    const from = localDayBoundsUtc(input.fromDate, tz).start;
    const targets = await this.db.bookingOccurrence.findMany({
      where: { bookingId, status: { not: 'cancelled' }, isException: false, startAt: { gte: from, ...(rules ? { gt: rules.now } : {}) }, ...(rules ? { checkedInAt: null } : {}) },
      orderBy: { startAt: 'asc' },
    });
    const moved = targets
      .map((o) => {
        const date = localDateOf(o.startAt, tz);
        return { id: o.id, before: o, start: zonedToUtc(date, input.localStartTime, tz), end: zonedToUtc(date, input.localEndTime, tz) };
      })
      .filter((m) => m.start.getTime() !== m.before.startAt.getTime() || m.end.getTime() !== m.before.endAt.getTime() || m.before.spaceId !== spaceId);
    const conflicts = await this.findConflicts(
      this.db,
      spaceId,
      space.availabilityRules,
      moved,
      tz,
      targets.map((t) => t.id),
    );
    if (conflicts.length && (input.onConflict ?? 'fail') === 'fail') {
      throw new DomainError('conflict', conflictMessage(conflicts), { conflicts });
    }
    const blocked = new Set(conflicts.map((c) => c.startAt.getTime()));
    const apply = moved.filter((m) => !blocked.has(m.start.getTime()));
    const details = input.details ? await this.prepareDetails(organizationId, booking, input.details) : null;

    try {
      const result = await this.db.$transaction(async (tx) => {
        if (details) await this.applyDetails(tx, organizationId, booking, details, actor);
        if (rules) await rules.beforeMove(tx, apply);
        for (const m of apply) {
          await tx.bookingOccurrence.update({ where: { id: m.id }, data: { startAt: m.start, endAt: m.end, spaceId } });
        }
        await enqueueBookingEmails(tx, apply.map((m) => m.id), 'REQUEST', { bump: true });
        await tx.booking.update({
          where: { id: bookingId },
          data: { localStartTime: input.localStartTime, localEndTime: input.localEndTime, spaceId },
        });
        await audit(tx, organizationId, actor, 'booking.update_series', 'booking', bookingId, {
          before: { localStartTime: booking.localStartTime, localEndTime: booking.localEndTime, spaceId: booking.spaceId },
          after: { localStartTime: input.localStartTime, localEndTime: input.localEndTime, spaceId, fromDate: input.fromDate, updated: apply.length, skipped: conflicts.length },
        });
        return { updated: apply.length, skipped: conflicts };
      });
      await this.notifyChanged([bookingId], [booking.spaceId, spaceId]);
      return result;
    } catch (err) {
      if (isBookingOverlapError(err)) throw new DomainError('conflict', 'Outra reserva ocupou um desses horários. Tente de novo.');
      throw err;
    }
  }

  private async bookableSpace(organizationId: string, spaceId: string) {
    const space = await this.db.space.findFirst({ where: { id: spaceId, organizationId, active: true }, include: { availabilityRules: true } });
    if (!space) throw new DomainError('not_found', 'Sala não encontrada');
    assertBookable(space);
    return space;
  }

  /** Valida os dados novos e resolve o responsável. Em reserva de residente, tudo vem do contrato. */
  private async prepareDetails(organizationId: string, booking: { contractId: string | null }, input: BookingDetailsInput): Promise<BookingDetailsData> {
    if (booking.contractId) throw new DomainError('validation', 'Atividade, responsável e valores da reserva de residente vêm do contrato');
    assertRates(input);
    const data: BookingDetailsData = {};
    if (input.title !== undefined) data.title = input.title?.trim() || null;
    if (input.hourlyRateCents !== undefined) data.hourlyRateCents = input.hourlyRateCents;
    if (input.periodRateCents !== undefined) data.periodRateCents = input.periodRateCents;
    if (input.notifyOneHourBefore !== undefined) data.notifyOneHourBefore = input.notifyOneHourBefore;
    if (input.contactId || input.responsibleName?.trim() || input.responsiblePhone) {
      const person = await this.resolvePerson(organizationId, input);
      Object.assign(data, { contactId: person.contactId, responsibleName: person.name, responsiblePhone: person.phone });
    }
    return data;
  }

  /** Grava os dados na reserva inteira (todas as datas e, na semanal com horários por dia, o grupo). */
  private async applyDetails(tx: Tx, organizationId: string, booking: { id: string; groupId: string | null; recurrenceRule: string | null }, data: BookingDetailsData, actor: Actor) {
    const where: Prisma.BookingWhereInput = booking.groupId ? { organizationId, groupId: booking.groupId } : { id: booking.id, organizationId };
    const before = await tx.booking.findUniqueOrThrow({
      where: { id: booking.id },
      select: { title: true, contactId: true, responsibleName: true, responsiblePhone: true, hourlyRateCents: true, periodRateCents: true, notifyOneHourBefore: true },
    });
    await tx.booking.updateMany({ where, data });
    if (data.contactId && booking.recurrenceRule) await this.markResident(tx, organizationId, data.contactId);
    await audit(tx, organizationId, actor, 'booking.update_details', 'booking', booking.id, { before, after: data });
  }

  /** Reserva recorrente faz do contato um residente da casa. */
  private async markResident(tx: Tx, organizationId: string, contactId: string) {
    await tx.contact.update({ where: { id: contactId }, data: { kind: 'resident' } });
    await ensureResident(tx, organizationId, contactId);
  }

  /** Job diário: materializa ocorrências de séries sem fim até o horizonte. Conflitos são pulados e relatados. */
  async extendSeries(now = new Date()) {
    const series = await this.db.booking.findMany({
      where: { recurrenceRule: { not: null }, status: { not: 'cancelled' } },
      include: { organization: true, space: { include: { availabilityRules: true } } },
    });
    const report: Array<{ bookingId: string; created: number; skipped: Conflict[] }> = [];
    for (const b of series) {
      // Sala indisponível ou alugada: não gera datas novas; retoma de onde parou quando voltar a ficar disponível.
      if (b.space.status !== 'available' || !b.space.active) continue;
      const tz = b.organization.timezone;
      const horizonLimit = addDays(localDateOf(now, tz), SERIES_HORIZON_DAYS);
      const until = b.seriesUntil ? toIsoDate(b.seriesUntil) : null;
      const horizon = until && until < horizonLimit ? until : horizonLimit;
      const after = b.materializedUntil ? addDays(toIsoDate(b.materializedUntil), 1) : null;
      if (!after || after > horizon || !b.seriesStartsOn || !b.localStartTime || !b.localEndTime) continue;

      const rule = parseRRule(b.recurrenceRule!);
      const intervals = expandDates({ ...rule, until }, toIsoDate(b.seriesStartsOn), after, horizon).map((date) => ({
        start: zonedToUtc(date, b.localStartTime!, tz),
        end: zonedToUtc(date, b.localEndTime!, tz),
      }));
      const conflicts = await this.findConflicts(this.db, b.spaceId, b.space.availabilityRules, intervals, tz);
      const skip = new Set(conflicts.map((c) => c.startAt.getTime()));
      const toCreate = intervals.filter((i) => !skip.has(i.start.getTime()));
      try {
        await this.db.$transaction(async (tx) => {
          if (toCreate.length) {
            await tx.bookingOccurrence.createMany({
              data: toCreate.map((i) => ({
                organizationId: b.organizationId,
                bookingId: b.id,
                spaceId: b.spaceId,
                startAt: i.start,
                endAt: i.end,
                status: b.status,
              })),
            });
          }
          await tx.booking.update({ where: { id: b.id }, data: { materializedUntil: fromIsoDate(horizon) } });
        });
        report.push({ bookingId: b.id, created: toCreate.length, skipped: conflicts });
      } catch (err) {
        if (!isBookingOverlapError(err)) throw err;
        // Corrida rara: tenta de novo na próxima execução.
      }
    }
    return report;
  }

  // ───────────── regras ─────────────

  /** Para cada intervalo candidato: sobreposição, bloqueio ou fora do horário de funcionamento. */
  async findConflicts(
    db: Tx,
    spaceId: string,
    rules: OpeningRule[],
    intervals: Interval[],
    timezone: string,
    ignoreOccurrenceIds: string[] = [],
  ): Promise<Conflict[]> {
    if (intervals.length === 0) return [];
    const min = new Date(Math.min(...intervals.map((i) => i.start.getTime())));
    const max = new Date(Math.max(...intervals.map((i) => i.end.getTime())));
    const [existing, blocks] = await Promise.all([
      db.bookingOccurrence.findMany({
        where: {
          spaceId,
          status: { not: 'cancelled' },
          startAt: { lt: max },
          endAt: { gt: min },
          ...(ignoreOccurrenceIds.length ? { id: { notIn: ignoreOccurrenceIds } } : {}),
        },
        include: { booking: { select: { id: true, title: true, responsibleName: true } } },
      }),
      db.spaceBlock.findMany({ where: { spaceId, startAt: { lt: max }, endAt: { gt: min } } }),
    ]);

    const out: Conflict[] = [];
    for (const i of intervals) {
      const block = blocks.find((b) => b.startAt < i.end && i.start < b.endAt);
      if (block) {
        out.push({ startAt: i.start, endAt: i.end, reason: 'blocked', block: { id: block.id, reason: block.reason } });
        continue;
      }
      const overlap = existing.find((o) => o.startAt < i.end && i.start < o.endAt);
      if (overlap) {
        out.push({
          startAt: i.start,
          endAt: i.end,
          reason: 'overlap',
          with: {
            occurrenceId: overlap.id,
            bookingId: overlap.booking.id,
            title: overlap.booking.title,
            responsibleName: overlap.booking.responsibleName,
            startAt: overlap.startAt,
            endAt: overlap.endAt,
          },
        });
        continue;
      }
      if (!withinOperatingHours(rules, i.start, i.end, timezone)) {
        out.push({ startAt: i.start, endAt: i.end, reason: 'outside_hours' });
      }
    }
    return out;
  }
}

function assertRates(input: { hourlyRateCents?: number | null; periodRateCents?: number | null }) {
  const invalid = (cents?: number | null) => cents != null && (!Number.isInteger(cents) || cents <= 0);
  if (invalid(input.hourlyRateCents)) throw new DomainError('validation', 'Valor da hora inválido');
  if (invalid(input.periodRateCents)) throw new DomainError('validation', 'Valor do período inválido');
}

function assertInterval(start: Date, end: Date) {
  try {
    assertValidInterval(start, end);
  } catch {
    throw new DomainError('validation', 'O horário de início deve ser antes do fim');
  }
}

function conflictMessage(conflicts: Conflict[]): string {
  const reasons = new Set(conflicts.map((c) => c.reason));
  const parts = [
    reasons.has('overlap') ? 'já existe reserva no horário' : null,
    reasons.has('blocked') ? 'a sala está bloqueada' : null,
    reasons.has('outside_hours') ? 'fora do horário de funcionamento' : null,
  ].filter(Boolean);
  return `${conflicts.length === 1 ? 'Conflito' : `${conflicts.length} conflitos`}: ${parts.join('; ')}`;
}
