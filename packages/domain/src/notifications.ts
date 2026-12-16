import type { NotificationKind, PaymentMethod, Prisma } from '@coxia/database';
import { enqueueDelivery, isUniqueViolation } from '@coxia/database';
import { composeProjectCheckIn, loadProjectState, type ProjectState } from './projects';
import { addDays, formatBRL, formatShortDate, formatTimeRange, type IsoDate, localDateOf, localDayBoundsUtc } from '@coxia/shared';
import { DateTime } from 'luxon';
import { BillingService, billLabel, howToPay, installmentOf } from './bills';
import { APPOINTMENT_KIND_LABEL, AppointmentService, appointmentInclude } from './appointments';
import { composeMorningBriefing, loadBriefingState, participantNames } from './briefing';
import { type Db, fromIsoDate, getOrganization, toIsoDate } from './common';
import { ReminderService, reminderPerson, reminderText } from './reminders';
import { adminEmails, enqueueStaffEmail } from './staff-emails';

/**
 * Planejamento de notificações — função pura: dado o estado e o "agora", decide o que deve sair.
 * A deduplicação (dedupeKey) garante que cada aviso saia uma única vez, mesmo com o job
 * rodando a cada minuto ou em várias réplicas.
 *
 * Política anti-spam:
 * - Quem recebe o briefing matinal já vê nele contas e reservas do dia/seguinte:
 *   avisos separados de conta e de véspera de reserva vão só para quem NÃO recebe o briefing.
 * - Contas atrasadas são reavisadas a cada `overdueEveryDays` dias.
 * - Avisos diários só saem a partir do horário do briefing (nada de mensagem de madrugada).
 */
export interface PlannerInput {
  now: Date;
  timezone: string;
  briefingTime: string; // HH:mm
  briefingRecipients: string[];
  briefingText: () => string;
  bookingsTomorrow: Array<{ occurrenceId: string; startAt: Date; endAt: Date; spaceName: string; title: string | null; responsiblePhone: string | null }>;
  bookingsSoon: Array<{ occurrenceId: string; startAt: Date; endAt: Date; spaceName: string; title: string | null; responsiblePhone: string | null; notifyOneHourBefore: boolean }>;
  bills: Array<{
    occurrenceId: string;
    name: string;
    competence: string;
    dueDate: IsoDate;
    expectedCents: number | null;
    paidCents: number;
    /** Valor variável: o previsto é estimativa ("cerca de"). */
    isVariableAmount?: boolean;
    /** Multa por atraso (mencionada no aviso de atraso). */
    lateFeeCents?: number | null;
    /** Para quem pagar, como, e a parcela (contas parceladas). */
    payeeName?: string | null;
    paymentDetails?: string | null;
    paymentMethod?: PaymentMethod | null;
    installment?: { number: number; total: number } | null;
    status: string;
    recipientPhones: string[];
    overdueEveryDays: number;
    lastOverdueNoticeAt: Date | null;
  }>;
  remindersDue: Array<{ id: string; title: string; text?: string; message: string | null; recipientPhones: string[]; runAt: Date }>;
  /** Compromissos da equipe com aviso antecipado (para quem da equipe vai). */
  appointmentsSoon?: Array<{
    id: string;
    kindLabel: string;
    title: string;
    startAt: Date;
    endAt: Date;
    location: string | null;
    notifyMinutesBefore: number | null;
    recipients: string[];
    who: string[];
  }>;
  /** E-mail das administradoras: lembretes, contas e compromissos vão também por e-mail. */
  adminEmails?: string[];
  /** Projetos ativos com check-in no grupo ligado. `text` null = nada relevante hoje (silêncio). */
  projectCheckIns?: Array<{ projectId: string; groupChatId: string; text: () => string | null }>;
}

export interface PlannedNotification {
  kind: NotificationKind;
  dedupeKey: string;
  targetType: string;
  targetId: string;
  recipients: string[];
  text: string;
  /** Também por e-mail para as administradoras (assunto e tela do painel). */
  email?: { to: string[]; subject: string; path: string };
}

const UNPAID = new Set(['pending', 'partially_paid', 'overdue']);

export function planNotifications(input: PlannerInput): PlannedNotification[] {
  const tz = input.timezone;
  const local = DateTime.fromJSDate(input.now, { zone: tz });
  const today = local.toISODate()!;
  const tomorrow = addDays(today, 1);
  const dailyWindowOpen = local.toFormat('HH:mm') >= input.briefingTime;
  const briefed = new Set(input.briefingRecipients);
  const notBriefed = (phones: Array<string | null>) => [...new Set(phones.filter((p): p is string => !!p && !briefed.has(p)))];
  const out: PlannedNotification[] = [];
  const emails = [...new Set(input.adminEmails ?? [])];
  const email = (subject: string, path: string) => (emails.length ? { email: { to: emails, subject, path } } : {});

  if (dailyWindowOpen) {
    if (input.briefingRecipients.length) {
      out.push({
        kind: 'morning_briefing',
        dedupeKey: `morning_briefing:${today}`,
        targetType: 'organization',
        targetId: today,
        recipients: [...briefed],
        text: input.briefingText(),
      });
    }

    for (const b of input.bookingsTomorrow) {
      const recipients = notBriefed([b.responsiblePhone]);
      if (!recipients.length) continue;
      out.push({
        kind: 'booking_day_before',
        // O início entra na chave: reserva remarcada depois do aviso avisa de novo, com a data nova.
        dedupeKey: `booking_day_before:${b.occurrenceId}:${b.startAt.toISOString()}`,
        targetType: 'booking_occurrence',
        targetId: b.occurrenceId,
        recipients,
        text: `Lembrete: amanhã (${formatShortDate(tomorrow)}) você tem a ${b.spaceName} das ${formatTimeRange(b.startAt, b.endAt, tz)}${b.title ? ` — ${b.title}` : ''}.`,
      });
    }

    for (const bill of input.bills) {
      if (!UNPAID.has(bill.status)) continue;
      // O briefing já fala das contas no WhatsApp; o e-mail vai para todas as administradoras.
      const recipients = notBriefed(bill.recipientPhones);
      if (!recipients.length && !emails.length) continue;
      const billPath = `/contas/${bill.competence}`;
      const amount =
        bill.expectedCents === null
          ? 'valor a confirmar'
          : bill.isVariableAmount && bill.paidCents === 0
            ? `cerca de ${formatBRL(bill.expectedCents)}`
            : formatBRL(Math.max(bill.expectedCents - bill.paidCents, 0));
      const label = billLabel(bill.name, bill);
      const how = howToPay(bill);
      const howTo = how ? `\nComo pagar: ${how}` : '';
      if (bill.dueDate === tomorrow) {
        out.push({
          kind: 'bill_day_before',
          dedupeKey: `bill_day_before:${bill.occurrenceId}`,
          targetType: 'bill_occurrence',
          targetId: bill.occurrenceId,
          recipients,
          text: `A conta de ${label} vence amanhã (${formatShortDate(bill.dueDate)}): ${amount}. Quando pagar, me mande o comprovante.${howTo}`,
          ...email(`Conta vence amanhã: ${label} · ${amount}`, billPath),
        });
      } else if (bill.dueDate === today) {
        out.push({
          kind: 'bill_due_today',
          dedupeKey: `bill_due_today:${bill.occurrenceId}`,
          targetType: 'bill_occurrence',
          targetId: bill.occurrenceId,
          recipients,
          text: `A conta de ${label} vence hoje: ${amount}. Se já pagou, me mande o comprovante.${howTo}`,
          ...email(`Conta vence hoje: ${label} · ${amount}`, billPath),
        });
      } else if (bill.dueDate < today) {
        const last = bill.lastOverdueNoticeAt ? localDateOf(bill.lastOverdueNoticeAt, tz) : null;
        if (last && addDays(last, bill.overdueEveryDays) > today) continue;
        out.push({
          kind: 'bill_overdue',
          dedupeKey: `bill_overdue:${bill.occurrenceId}:${today}`,
          targetType: 'bill_occurrence',
          targetId: bill.occurrenceId,
          recipients,
          text: `A conta de ${label} está atrasada desde ${formatShortDate(bill.dueDate)}: ${amount} em aberto${bill.lateFeeCents ? ` (+ multa de ${formatBRL(bill.lateFeeCents)})` : ''}.`,
          ...email(`Conta atrasada: ${label} · ${amount}`, billPath),
        });
      }
    }

    // Check-in de projeto no próprio grupo: uma vez por dia, só com pendência relevante.
    for (const c of input.projectCheckIns ?? []) {
      const text = c.text();
      if (!text) continue;
      out.push({
        kind: 'project_checkin',
        dedupeKey: `project_checkin:${c.projectId}:${today}`,
        targetType: 'project',
        targetId: c.projectId,
        recipients: [c.groupChatId],
        text,
      });
    }
  }

  for (const b of input.bookingsSoon) {
    if (!b.notifyOneHourBefore || !b.responsiblePhone) continue;
    const minutes = (b.startAt.getTime() - input.now.getTime()) / 60_000;
    if (minutes <= 0 || minutes > 60) continue;
    out.push({
      kind: 'booking_one_hour_before',
      dedupeKey: `booking_one_hour_before:${b.occurrenceId}:${b.startAt.toISOString()}`,
      targetType: 'booking_occurrence',
      targetId: b.occurrenceId,
      recipients: [b.responsiblePhone],
      text: `Daqui a pouco: ${b.spaceName}, ${formatTimeRange(b.startAt, b.endAt, tz)}${b.title ? ` — ${b.title}` : ''}.`,
    });
  }

  // Aviso antes do compromisso, na antecedência escolhida. Mudou o horário → novo aviso.
  for (const a of input.appointmentsSoon ?? []) {
    if (a.notifyMinutesBefore === null || (!a.recipients.length && !emails.length)) continue;
    const minutes = (a.startAt.getTime() - input.now.getTime()) / 60_000;
    if (minutes <= 0 || minutes > a.notifyMinutesBefore) continue;
    const day = localDateOf(a.startAt, tz);
    const when = day === today ? 'hoje' : day === tomorrow ? 'amanhã' : formatShortDate(day);
    const lines = [`📅 ${a.kindLabel} ${when}, ${formatTimeRange(a.startAt, a.endAt, tz)}: ${a.title}`];
    if (a.location) lines.push(`Local: ${a.location}`);
    if (a.who.length) lines.push(`Com: ${a.who.join(', ')}`);
    out.push({
      kind: 'appointment_before',
      dedupeKey: `appointment_before:${a.id}:${a.startAt.toISOString()}`,
      targetType: 'appointment',
      targetId: a.id,
      recipients: [...new Set(a.recipients)],
      text: lines.join('\n'),
      ...email(`${a.kindLabel} ${when}, ${formatTimeRange(a.startAt, a.endAt, tz)}: ${a.title}`, '/calendario'),
    });
  }

  for (const r of input.remindersDue) {
    if (!r.recipientPhones.length && !emails.length) continue;
    out.push({
      kind: 'ad_hoc',
      dedupeKey: `reminder:${r.id}:${r.runAt.toISOString()}`,
      targetType: 'reminder',
      targetId: r.id,
      recipients: [...new Set(r.recipientPhones)],
      text: r.text ?? (r.message ? `Lembrete: ${r.title}\n${r.message}` : `Lembrete: ${r.title}`),
      ...email(`Lembrete: ${r.title}`, '/lembretes'),
    });
  }
  return out;
}

/** Executa o planejamento de uma organização e grava agenda + outbox de forma idempotente. */
export class NotificationService {
  private readonly billing: BillingService;
  private readonly reminders: ReminderService;

  constructor(private readonly db: Db) {
    this.billing = new BillingService(db);
    this.reminders = new ReminderService(db);
  }

  async run(organizationId: string, now = new Date()): Promise<string[]> {
    const org = await getOrganization(this.db, organizationId);
    const tz = org.timezone;
    const today = localDateOf(now, tz);
    const tomorrowBounds = localDayBoundsUtc(addDays(today, 1), tz);

    await this.billing.markOverdue(organizationId, now);

    const staffEmails = await adminEmails(this.db, organizationId);
    const [members, bookingsTomorrow, bookingsSoon, bills, remindersDue, checkInProjects, appointmentsSoon] = await Promise.all([
      this.db.organizationMember.findMany({
        where: { organizationId, receivesMorningBriefing: true, user: { phone: { not: null } } },
        select: { user: { select: { phone: true } } },
      }),
      this.db.bookingOccurrence.findMany({
        where: { organizationId, status: { not: 'cancelled' }, startAt: { gte: tomorrowBounds.start, lt: tomorrowBounds.end } },
        include: { booking: true, space: true },
      }),
      this.db.bookingOccurrence.findMany({
        where: {
          organizationId,
          status: { not: 'cancelled' },
          startAt: { gt: now, lte: new Date(now.getTime() + 60 * 60_000) },
          booking: { notifyOneHourBefore: true },
        },
        include: { booking: true, space: true },
      }),
      this.db.billOccurrence.findMany({
        where: { organizationId, status: { in: ['pending', 'partially_paid', 'overdue'] }, dueDate: { lte: fromIsoDate(addDays(today, 1)) } },
        include: { recurringBill: true },
      }),
      this.reminders.due(organizationId, now),
      this.db.project.findMany({
        where: { organizationId, status: 'active', groupCheckIns: true },
        select: { id: true, channels: { select: { whatsappGroup: { select: { externalGroupId: true } } } } },
      }),
      // Antecedência máxima do aviso: 1 semana.
      this.db.appointment.findMany({
        where: {
          organizationId,
          status: 'scheduled',
          notifyMinutesBefore: { not: null },
          startAt: { gt: now, lte: new Date(now.getTime() + 7 * 24 * 3_600_000) },
        },
        include: appointmentInclude,
      }),
    ]);
    const appointmentService = new AppointmentService(this.db);
    const appointmentRecipients = new Map<string, string[]>();
    for (const a of appointmentsSoon) appointmentRecipients.set(a.id, await appointmentService.teamPhones(organizationId, a));

    // Estado dos projetos carregado antes do planejamento (o planner é síncrono).
    const checkInStates = new Map<string, ProjectState>();
    if (DateTime.fromJSDate(now, { zone: tz }).toFormat('HH:mm') >= org.morningBriefingTime) {
      for (const p of checkInProjects) checkInStates.set(p.id, await loadProjectState(this.db, p.id));
    }
    const tomorrow = addDays(today, 1);

    const briefingRecipients = members.map((m) => m.user.phone!);
    let briefingText: string | null = null;
    const state = await loadBriefingState(this.db, organizationId, today);

    const planned = planNotifications({
      now,
      timezone: tz,
      briefingTime: org.morningBriefingTime,
      briefingRecipients,
      briefingText: () => (briefingText ??= composeMorningBriefing(state)),
      adminEmails: staffEmails,
      bookingsTomorrow: bookingsTomorrow.map((o) => ({
        occurrenceId: o.id,
        startAt: o.startAt,
        endAt: o.endAt,
        spaceName: o.space.name,
        title: o.booking.title,
        responsiblePhone: o.booking.responsiblePhone,
      })),
      bookingsSoon: bookingsSoon.map((o) => ({
        occurrenceId: o.id,
        startAt: o.startAt,
        endAt: o.endAt,
        spaceName: o.space.name,
        title: o.booking.title,
        responsiblePhone: o.booking.responsiblePhone,
        notifyOneHourBefore: o.booking.notifyOneHourBefore,
      })),
      bills: bills.map((b) => ({
        occurrenceId: b.id,
        name: b.recurringBill.name,
        competence: b.competence,
        dueDate: toIsoDate(b.dueDate),
        expectedCents: b.expectedAmountCents,
        isVariableAmount: b.recurringBill.isVariableAmount,
        lateFeeCents: b.recurringBill.lateFeeCents,
        payeeName: b.recurringBill.payeeName,
        paymentDetails: b.recurringBill.paymentDetails,
        paymentMethod: b.recurringBill.paymentMethod,
        installment: installmentOf(b.recurringBill, b.competence),
        paidCents: b.paidAmountCents,
        status: b.status,
        recipientPhones: b.recurringBill.recipientPhones,
        overdueEveryDays: b.recurringBill.overdueReminderEveryDays,
        lastOverdueNoticeAt: b.lastOverdueNoticeAt,
      })),
      remindersDue: remindersDue.map((r) => ({
        id: r.id,
        title: r.title,
        message: r.message,
        text: reminderText({ type: r.type, title: r.title, message: r.message, person: reminderPerson(r) }),
        recipientPhones: r.recipientPhones,
        runAt: r.nextRunAt!,
      })),
      appointmentsSoon: appointmentsSoon.map((a) => ({
        id: a.id,
        kindLabel: APPOINTMENT_KIND_LABEL[a.kind],
        title: a.title,
        startAt: a.startAt,
        endAt: a.endAt,
        location: a.location,
        notifyMinutesBefore: a.notifyMinutesBefore,
        recipients: appointmentRecipients.get(a.id) ?? [],
        who: a.allTeam ? ['toda a equipe'] : participantNames(a.participants),
      })),
      projectCheckIns: checkInProjects.flatMap((p) => {
        const state = checkInStates.get(p.id);
        const group = p.channels[0]?.whatsappGroup.externalGroupId;
        if (!state || !group) return [];
        return [{ projectId: p.id, groupChatId: group, text: () => composeProjectCheckIn(state, today, tomorrow) }];
      }),
    });

    const created: string[] = [];
    for (const p of planned) {
      const dedupeKey = `${organizationId}:${p.dedupeKey}`;
      try {
        await this.db.$transaction(async (tx) => {
          const schedule = await tx.notificationSchedule.create({
            data: { organizationId, kind: p.kind, targetType: p.targetType, targetId: p.targetId, scheduledFor: now, dedupeKey, status: 'enqueued' },
          });
          for (const recipient of p.recipients) {
            await enqueueDelivery(tx, { organizationId, recipient, text: p.text, idempotencyKey: `${dedupeKey}:${recipient}`, scheduleId: schedule.id });
          }
          for (const to of p.email?.to ?? []) {
            await enqueueStaffEmail(tx, organizationId, to, { template: 'staff_notice', subject: p.email!.subject, text: p.text, path: p.email!.path }, `${dedupeKey}:email:${to}`);
          }
          if (p.kind === 'bill_overdue') {
            await tx.billOccurrence.update({ where: { id: p.targetId }, data: { lastOverdueNoticeAt: now } });
          }
          if (p.targetType === 'reminder') {
            await this.reminders.advance(tx, organizationId, p.targetId, now);
          }
          if (p.kind === 'project_checkin') {
            // Resumo gerado do estado estruturado; o snapshot fica para auditoria.
            await tx.projectSummary.create({
              data: {
                organizationId,
                projectId: p.targetId,
                kind: 'daily',
                content: p.text,
                stateSnapshot: checkInStates.get(p.targetId) as unknown as Prisma.InputJsonValue,
                generatedAt: now,
              },
            });
          }
        });
        created.push(p.dedupeKey);
      } catch (err) {
        if (!isUniqueViolation(err)) throw err; // já planejado antes: nada a fazer
      }
    }
    return created;
  }
}
