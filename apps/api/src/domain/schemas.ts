import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { type Actor, EXPENSE_ICONS, SPACE_COLORS, SPACE_ICONS, SPACE_STATUSES } from '@coxia/domain';

export const isoDateTime = z.string().datetime({ offset: true }).transform((s) => new Date(s));
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use HH:mm');
export const phone = z.string().transform((s) => s.replace(/\D/g, '')).pipe(z.string().min(10).max(15));
export const competence = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use YYYY-MM');

export const rangeQuery = z.object({
  from: isoDateTime,
  to: isoDateTime,
  spaceId: z.string().optional(),
});

const weeklySlot = z.object({ weekday: z.number().int().min(1).max(7), start: hhmm, end: hhmm });

/**
 * Reserva pelo painel: única (startAt/endAt, com ou sem `recurrence`) ou semanal em vários dias
 * com horário por dia (`weekly`). Sempre com quem vai usar a sala: contato ou nome + telefone.
 */
export const createBookingSchema = z
  .object({
  spaceId: z.string().min(1),
  startAt: isoDateTime.optional(),
  endAt: isoDateTime.optional(),
  weekly: z.object({ startsOn: isoDate, until: isoDate.nullish(), slots: z.array(weeklySlot).min(1).max(7) }).nullish(),
  title: z.string().max(120).nullish(),
  contactId: z.string().nullish(),
  responsibleName: z.string().max(120).nullish(),
  responsiblePhone: phone.nullish(),
  hourlyRateCents: z.number().int().positive().nullish(),
  periodRateCents: z.number().int().positive().nullish(),
  notes: z.string().max(1000).nullish(),
  status: z.enum(['confirmed', 'tentative']).optional(),
  recurrence: z.object({ rule: z.string().min(5), until: isoDate.nullish() }).nullish(),
  notifyOneHourBefore: z.boolean().optional(),
  onConflict: z.enum(['fail', 'skip']).optional(),
})
  .refine((b) => !!b.weekly || (!!b.startAt && !!b.endAt), { message: 'Informe início e fim, ou os dias da semana', path: ['startAt'] })
  .refine((b) => !!b.contactId || (!!b.responsibleName?.trim() && !!b.responsiblePhone), {
    message: 'Informe o nome e o telefone de quem vai usar a sala',
    path: ['responsiblePhone'],
  });

/** Dados da reserva (valem para todas as datas dela). Campo ausente fica como está. */
const bookingDetails = z
  .object({
    title: z.string().max(120).nullish(),
    contactId: z.string().min(1).optional(),
    responsibleName: z.string().max(120).optional(),
    responsiblePhone: phone.optional(),
    hourlyRateCents: z.number().int().positive().nullish(),
    periodRateCents: z.number().int().positive().nullish(),
    notifyOneHourBefore: z.boolean().optional(),
  })
  .refine((d) => !!d.contactId || !!d.responsibleName?.trim() === !!d.responsiblePhone, {
    message: 'Informe o nome e o telefone de quem vai usar a sala',
    path: ['responsiblePhone'],
  });

export const updateOccurrenceSchema = z.object({
  startAt: isoDateTime.optional(),
  endAt: isoDateTime.optional(),
  spaceId: z.string().min(1).optional(),
  details: bookingDetails.optional(),
});

export const updateSeriesSchema = z.object({
  localStartTime: hhmm,
  localEndTime: hhmm,
  fromDate: isoDate,
  spaceId: z.string().min(1).optional(),
  onConflict: z.enum(['fail', 'skip']).optional(),
  details: bookingDetails.optional(),
});

export const cancelSeriesSchema = z.object({ fromDate: isoDate, wholeGroup: z.boolean().optional() });

export const spaceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  /** Também é o texto da página da sala no site público. */
  description: z.string().max(3000).nullish(),
  aliases: z.array(z.string().max(40)).max(10).optional(),
  capacity: z.number().int().positive().nullish(),
  sortOrder: z.number().int().optional(),
  status: z.enum(SPACE_STATUSES).optional(),
  color: z.enum(SPACE_COLORS).optional(),
  icon: z.enum(SPACE_ICONS).optional(),
  hourlyRateCents: z.number().int().positive().nullish(),
  periodRateCents: z.number().int().positive().nullish(),
  rentAmountCents: z.number().int().positive().nullish(),
  rentDueDay: z.number().int().min(1).max(31).nullish(),
  tenantName: z.string().max(120).nullish(),
  showOnSite: z.boolean().optional(),
});

const openingRule = z.object({ weekday: z.number().int().min(1).max(7), opensAt: hhmm, closesAt: hhmm });

export const availabilitySchema = z.object({
  rules: z.array(openingRule).max(21),
});

/** Criação: os dados da sala e, opcionalmente, o horário (senão, seg–sáb 08:00–22:00). */
export const createSpaceSchema = spaceSchema.extend({ availability: z.array(openingRule).max(21).optional() });

export const blockSchema = z.object({ startAt: isoDateTime, endAt: isoDateTime, reason: z.string().max(200).nullish() });

export const billSchema = z.object({
  name: z.string().min(1).max(80),
  /** Mensal (vencimento todo mês) ou pontual (uma data em `dueOn`). */
  kind: z.enum(['monthly', 'one_time']).optional(),
  /** Uso interno; quando não vem, é deduzido do nome. */
  category: z.enum(['aluguel', 'energia', 'agua', 'internet', 'telefone', 'outros']).optional(),
  expenseCategoryId: z.string().nullish(),
  lateFeeCents: z.number().int().nonnegative().nullish(),
  dueOn: isoDate.nullish(),
  dueDay: z.number().int().min(1).max(31),
  estimatedAmountCents: z.number().int().nonnegative().nullish(),
  isVariableAmount: z.boolean().optional(),
  responsibleName: z.string().max(120).nullish(),
  responsiblePhone: phone.nullish(),
  /** Mensal parcelada: total de parcelas a partir do mês de `startsOn`. */
  installments: z.number().int().min(1).max(120).nullish(),
  payeeName: z.string().max(120).nullish(),
  paymentDetails: z.string().max(500).nullish(),
  paymentMethod: z.enum(['boleto', 'pix', 'credit_card']).nullish(),
  recipientPhones: z.array(phone).max(10).optional(),
  overdueReminderEveryDays: z.number().int().min(1).max(30).optional(),
  startsOn: isoDate,
  endsOn: isoDate.nullish(),
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z.enum(EXPENSE_ICONS).optional(),
  color: z.enum(SPACE_COLORS).optional(),
});

export const paymentSchema = z.object({
  amountCents: z.number().int().positive().nullish(),
  paidOn: isoDate.nullish(),
  notes: z.string().max(500).nullish(),
});

export const reminderSchema = z.object({
  type: z.enum(['general', 'call', 'message']).optional(),
  title: z.string().max(120).nullish(),
  message: z.string().max(1000).nullish(),
  dueAt: isoDateTime,
  recurrenceRule: z.string().nullish(),
  recipientPhones: z.array(phone).min(1).max(10),
  contactId: z.string().nullish(),
  personName: z.string().max(120).nullish(),
  personPhone: phone.nullish(),
  projectId: z.string().nullish(),
});

// ───────────── Compromissos ─────────────

export const appointmentSchema = z
  .object({
    kind: z.enum(['meeting', 'visit', 'event', 'other']).optional(),
    title: z.string().min(1).max(120),
    location: z.string().max(200).nullish(),
    notes: z.string().max(2000).nullish(),
    startAt: isoDateTime,
    endAt: isoDateTime,
    allTeam: z.boolean().optional(),
    memberIds: z.array(z.string()).max(50).optional(),
    contactIds: z.array(z.string()).max(50).optional(),
    guests: z.array(z.object({ name: z.string().min(1).max(120), phone: z.string().max(30).nullish() })).max(30).optional(),
    notifyMinutesBefore: z.number().int().min(0).max(10080).nullable().optional(),
    projectId: z.string().nullish(),
  })
  .refine((a) => a.endAt > a.startAt, { message: 'O fim precisa ser depois do início', path: ['endAt'] });

export const calendarQuery = z.object({ from: isoDateTime, to: isoDateTime });

export function webActor(user: AuthUser): Actor {
  return { channel: 'web', userId: user.userId };
}

// ───────────── Projetos ─────────────

export const projectPatchSchema = z.object({
  title: z.string().min(1).max(120).optional(),
  objective: z.string().max(2000).nullish(),
  estimatedBudgetCents: z.number().int().nonnegative().nullish(),
  groupCheckIns: z.boolean().optional(),
  startsOn: isoDate.nullish(),
});

export const taskSchema = z.object({
  title: z.string().min(1).max(500),
  assigneeName: z.string().max(120).nullish(),
  dueDate: isoDate.nullish(),
});

export const taskPatchSchema = taskSchema.partial().extend({
  status: z.enum(['proposed', 'open', 'done', 'cancelled']).optional(),
});

export const expenseReviewSchema = z.object({ action: z.enum(['confirm', 'reject', 'mark_paid']) });
export const eventReviewSchema = z.object({ decision: z.enum(['confirm', 'reject']) });

export const contactsQuery = z.object({
  q: z.string().max(80).optional(),
  groupId: z.string().optional(),
  kind: z.enum(['contact', 'resident', 'lead']).optional(),
  /** Tipo cadastrado; "none" = sem tipo. */
  typeId: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const contactCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().min(8).max(30),
  notes: z.string().max(2000).nullish(),
  typeId: z.string().max(40).nullish(),
});

export const contactTypeSchema = z.object({ name: z.string().trim().min(1).max(60) });

export const residentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().min(8).max(30),
  description: z.string().max(4000).nullish(),
  instagram: z.string().max(200).nullish(),
  email: z.string().max(200).nullish(),
  status: z.enum(['active', 'disabled']).optional(),
  paymentDay: z.number().int().min(1).max(31).nullish(),
});

export const contactPatchSchema = z.object({
  name: z.string().max(120).nullish(),
  notes: z.string().max(2000).nullish(),
  typeId: z.string().max(40).nullish(),
});

export const incomeSchema = z.object({
  source: z.enum(['project', 'room_rental', 'other']),
  description: z.string().trim().min(1).max(160),
  amountCents: z.number().int().positive(),
  expectedOn: isoDate,
  payerName: z.string().max(120).nullish(),
  notes: z.string().max(1000).nullish(),
  projectId: z.string().nullish(),
  spaceId: z.string().nullish(),
  contactId: z.string().nullish(),
});

export const receiveIncomeSchema = z.object({
  amountCents: z.number().int().positive().optional(),
  receivedOn: isoDate.optional(),
});

// ───────────── Tarefas ─────────────

const teamTaskComplexity = z.enum(['low', 'medium', 'high']);

export const teamTaskSchema = z.object({
  title: z.string().min(1).max(500),
  description: z.string().max(4000).nullish(),
  complexity: teamTaskComplexity,
  status: z.enum(['pending', 'in_progress']).optional(),
  projectId: z.string().nullish(),
  assigneeIds: z.array(z.string().min(1)).max(50).optional(),
});

export const teamTasksQuery = z.object({
  status: z.enum(['pending', 'in_progress', 'done']).optional(),
  projectId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  complexity: teamTaskComplexity.optional(),
  completedBy: z.string().min(1).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().max(120).optional(),
});

export const completeTeamTaskSchema = z.object({
  completedOn: isoDate.nullish(),
  memberIds: z.array(z.string().min(1)).max(50).optional(),
});

export const teamTaskNoteSchema = z.object({ body: z.string().min(1).max(4000) });

// ───────────── Eventos ─────────────

export const houseEventSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(4000).nullish(),
  startsOn: isoDate,
  endsOn: isoDate.nullish(),
  startTime: hhmm.nullish(),
  endTime: hhmm.nullish(),
});

export const houseEventPatchSchema = houseEventSchema.partial();

export const houseEventsQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

const houseEventVendorFields = {
  feeCents: z.number().int().min(0).max(100_000_000),
  publicName: z.string().max(200).nullish(),
  description: z.string().max(200).nullish(),
};

/** Feirante: contato existente (`contactId`) ou novo (`newContact`: nome + WhatsApp). */
export const houseEventVendorSchema = z
  .object({
    ...houseEventVendorFields,
    contactId: z.string().min(1).max(40).optional(),
    newContact: z.object({ name: z.string().trim().min(1).max(120), phone: z.string().min(8).max(30) }).optional(),
  })
  .refine((b) => !!b.contactId !== !!b.newContact, { message: 'Escolha um contato ou cadastre um novo feirante' });

export const houseEventVendorPatchSchema = z.object(houseEventVendorFields).partial();

export const cafeSalesSchema = z.object({ cents: z.number().int().min(0).max(100_000_000).nullable() });

export const audienceSchema = z.object({ count: z.number().int().min(0).max(1_000_000).nullable() });

/** Check-in pela página do QR code (site, sem login). */
export const publicCheckinSchema = z.object({
  name: z.string().max(80).nullish(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).nullish(),
  /** Campo escondido no site: gente não preenche, robô sim. */
  website: z.string().max(500).optional(),
});

// ───────────── Presença da administração ─────────────

export const attendanceQuery = z.object({ month: competence });

export const attendanceMarkSchema = z.object({
  date: isoDate,
  period: z.enum(['morning', 'afternoon', 'evening']),
  present: z.boolean(),
});
