import { randomInt } from 'node:crypto';
import type { HouseEventStatus, IncomeStatus, Prisma } from '@coxia/database';
import { addDays, type IsoDate, localDateOf, parsePanelPhone } from '@coxia/shared';
import { type Actor, audit, type Db, DomainError, type DomainEventPublisher, emit, fromIsoDate, getOrganization, NO_EVENTS, toIsoDate, type Tx } from './common';
import { ContactService } from './contacts';

export const HOUSE_EVENT_NAME_MAX = 200;
export const HOUSE_EVENT_DESCRIPTION_MAX = 4000;
export const HOUSE_EVENT_VENDOR_TEXT_MAX = 200;
export const CHECKIN_NAME_MAX = 80;
export const CHECKIN_COMMENT_MAX = 1000;
/** Tipo de contato dado a quem é cadastrado como feirante pela tela do evento. */
export const VENDOR_CONTACT_TYPE = 'Feirantes';
/** O check-in abre um dia antes do evento e fecha uma semana depois do fim. */
export const CHECKIN_OPENS_DAYS_BEFORE = 1;
export const CHECKIN_CLOSES_DAYS_AFTER = 7;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Sem 0/o, 1/l/i: o código pode ser digitado à mão. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 8;

export interface HouseEventInput {
  name: string;
  description?: string | null;
  startsOn: IsoDate;
  /** Padrão: o mesmo dia do início. */
  endsOn?: IsoDate | null;
  startTime?: string | null;
  endTime?: string | null;
}

export interface HouseEventVendorInput {
  feeCents: number;
  publicName?: string | null;
  description?: string | null;
}

/** Feirante: um contato existente, ou um novo (nome + WhatsApp) com o tipo "Feirantes". */
export type HouseEventVendorContact = { contactId: string } | { newContact: { name: string; phone: string } };

export interface HouseEventCheckinInput {
  name?: string | null;
  rating: number;
  comment?: string | null;
}

const VENDOR_INCLUDE = {
  contact: { select: { id: true, name: true, whatsappName: true, phone: true } },
  income: { select: { id: true, status: true, amountCents: true, receivedAmountCents: true, expectedOn: true, receivedOn: true, proofFileName: true } },
} satisfies Prisma.HouseEventVendorInclude;

type VendorRow = Prisma.HouseEventVendorGetPayload<{ include: typeof VENDOR_INCLUDE }>;

const EVENT_INCLUDE = {
  vendors: { include: VENDOR_INCLUDE, orderBy: { createdAt: 'asc' } },
  cafeIncome: { select: { id: true, status: true, amountCents: true, receivedAmountCents: true } },
  checkins: { select: { rating: true } },
} satisfies Prisma.HouseEventInclude;

type EventRow = Prisma.HouseEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

function contactLabel(c: { name: string | null; whatsappName: string | null; phone: string }) {
  return c.name ?? c.whatsappName ?? c.phone;
}

function received(i: { status: IncomeStatus; amountCents: number; receivedAmountCents: number | null } | null) {
  return i?.status === 'received' ? (i.receivedAmountCents ?? i.amountCents) : 0;
}

function toVendor(v: VendorRow) {
  return {
    id: v.id,
    contact: { id: v.contact.id, name: contactLabel(v.contact), phone: v.contact.phone },
    publicName: v.publicName,
    description: v.description,
    feeCents: v.feeCents,
    income: v.income
      ? {
          id: v.income.id,
          status: v.income.status,
          amountCents: v.income.amountCents,
          receivedAmountCents: v.income.receivedAmountCents,
          expectedOn: toIsoDate(v.income.expectedOn),
          receivedOn: v.income.receivedOn ? toIsoDate(v.income.receivedOn) : null,
          proofFileName: v.income.proofFileName,
        }
      : null,
  };
}

/** Nota média e distribuição (1 a 5). */
function ratingSummary(rows: { rating: number }[]) {
  const distribution = [0, 0, 0, 0, 0];
  for (const r of rows) distribution[r.rating - 1]! += 1;
  const count = rows.length;
  return { count, average: count ? Math.round((rows.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10 : null, distribution };
}

function toEvent(e: EventRow) {
  const vendors = e.vendors.map(toVendor);
  const feesExpectedCents = e.vendors.reduce((s, v) => s + (v.income && v.income.status !== 'cancelled' ? (v.income.status === 'received' ? received(v.income) : v.income.amountCents) : 0), 0);
  const feesReceivedCents = e.vendors.reduce((s, v) => s + received(v.income), 0);
  const cafeCents = received(e.cafeIncome);
  return {
    id: e.id,
    name: e.name,
    description: e.description,
    startsOn: toIsoDate(e.startsOn),
    endsOn: toIsoDate(e.endsOn),
    startTime: e.startTime,
    endTime: e.endTime,
    status: e.status,
    audienceCount: e.audienceCount,
    cafeSalesCents: e.cafeSalesCents,
    checkinCode: e.checkinCode,
    vendors,
    ratings: ratingSummary(e.checkins),
    totals: { feesExpectedCents, feesReceivedCents, cafeCents, receivedCents: feesReceivedCents + cafeCents },
    createdAt: e.createdAt,
  };
}

function newCode() {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

function text(value: string | null | undefined, max: number, label: string) {
  const t = value?.trim() || null;
  if (t && t.length > max) throw new DomainError('validation', `${label}: no máximo ${max} caracteres`);
  return t;
}

/**
 * Eventos da casa (feiras, ocupações). Cada feirante é um contato e paga uma taxa por evento,
 * que vira uma entrada prevista (marcada como recebida pela tela de entradas). As vendas do
 * café entram como um total por evento (uma entrada recebida). O público faz check-in pelo
 * QR code: nome opcional, nota de 1 a 5 e comentário sobre o evento.
 */
export class HouseEventService {
  constructor(
    private readonly db: Db,
    private readonly events: DomainEventPublisher = NO_EVENTS,
  ) {}

  /** Eventos do ano (pela data de início), do mais recente para o mais antigo. */
  async list(organizationId: string, opts: { year?: number } = {}) {
    const where: Prisma.HouseEventWhereInput = { organizationId };
    if (opts.year !== undefined) {
      if (!Number.isInteger(opts.year) || opts.year < 2000 || opts.year > 2100) throw new DomainError('validation', 'Ano inválido');
      where.startsOn = { gte: fromIsoDate(`${opts.year}-01-01`), lte: fromIsoDate(`${opts.year}-12-31`) };
    }
    const rows = await this.db.houseEvent.findMany({ where, include: EVENT_INCLUDE, orderBy: [{ startsOn: 'desc' }, { createdAt: 'desc' }] });
    return rows.map((e) => {
      const { vendors, ...rest } = toEvent(e);
      return { ...rest, vendorCount: vendors.length };
    });
  }

  async get(organizationId: string, eventId: string) {
    return toEvent(await this.load(this.db, organizationId, eventId));
  }

  async create(organizationId: string, input: HouseEventInput, actor: Actor) {
    const data = this.validate(input);
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await this.db.$transaction(async (tx) => {
          const e = await tx.houseEvent.create({ data: { organizationId, ...data, checkinCode: newCode() } });
          await audit(tx, organizationId, actor, 'house_event.create', 'house_event', e.id, { after: e });
          return e;
        });
        this.changed(organizationId);
        return this.get(organizationId, created.id);
      } catch (err) {
        // Colisão do código aleatório: tenta outro.
        if ((err as { code?: string }).code === 'P2002' && attempt < 4) continue;
        throw err;
      }
    }
  }

  /** Nome, datas, horários e descrição. Datas novas movem as taxas previstas e o café. */
  async update(organizationId: string, eventId: string, patch: Partial<HouseEventInput>, actor: Actor) {
    const before = await this.load(this.db, organizationId, eventId);
    const data = this.validate({
      name: patch.name ?? before.name,
      description: patch.description !== undefined ? patch.description : before.description,
      startsOn: patch.startsOn ?? toIsoDate(before.startsOn),
      endsOn: patch.endsOn !== undefined ? patch.endsOn : patch.startsOn && toIsoDate(before.startsOn) === toIsoDate(before.endsOn) ? null : toIsoDate(before.endsOn),
      startTime: patch.startTime !== undefined ? patch.startTime : before.startTime,
      endTime: patch.endTime !== undefined ? patch.endTime : before.endTime,
    });
    await this.db.$transaction(async (tx) => {
      const after = await tx.houseEvent.update({ where: { id: eventId }, data });
      for (const v of before.vendors) {
        if (v.income?.status !== 'expected') continue;
        await tx.income.update({ where: { id: v.income.id }, data: { expectedOn: data.startsOn, description: feeDescription(data.name, v) } });
      }
      if (before.cafeIncomeId) {
        await tx.income.update({ where: { id: before.cafeIncomeId }, data: { expectedOn: data.endsOn, receivedOn: data.endsOn, description: cafeDescription(data.name) } });
      }
      await audit(tx, organizationId, actor, 'house_event.update', 'house_event', eventId, { before: strip(before), after });
    });
    this.changed(organizationId, true);
    return this.get(organizationId, eventId);
  }

  /** Cancela o evento e as taxas ainda previstas. O que já foi recebido fica. */
  async cancel(organizationId: string, eventId: string, actor: Actor) {
    const before = await this.load(this.db, organizationId, eventId);
    if (before.status === 'cancelled') throw new DomainError('validation', 'O evento já está cancelado');
    await this.db.$transaction(async (tx) => {
      await tx.houseEvent.update({ where: { id: eventId }, data: { status: 'cancelled' } });
      for (const v of before.vendors) {
        if (v.income?.status === 'expected') await cancelIncome(tx, organizationId, actor, v.income.id);
      }
      await audit(tx, organizationId, actor, 'house_event.cancel', 'house_event', eventId, { before: { status: before.status } });
    });
    this.changed(organizationId, true);
    return this.get(organizationId, eventId);
  }

  /** Exclui o evento: só sem nada recebido (senão, cancele). As taxas previstas somem junto. */
  async remove(organizationId: string, eventId: string, actor: Actor) {
    const before = await this.load(this.db, organizationId, eventId);
    const hasReceived = before.vendors.some((v) => v.income?.status === 'received') || !!before.cafeIncomeId;
    if (hasReceived) throw new DomainError('conflict', 'Este evento já tem valores recebidos: cancele em vez de excluir', { code: 'has_received' });
    await this.db.$transaction(async (tx) => {
      const ids = before.vendors.filter((v) => v.income?.status === 'expected').map((v) => v.income!.id);
      await tx.houseEvent.delete({ where: { id: eventId } });
      if (ids.length) await tx.income.deleteMany({ where: { id: { in: ids }, organizationId, status: 'expected' } });
      await audit(tx, organizationId, actor, 'house_event.delete', 'house_event', eventId, { before: strip(before) });
    });
    this.changed(organizationId, true);
  }

  // ───────────── feirantes ─────────────

  async addVendor(organizationId: string, eventId: string, who: HouseEventVendorContact, input: HouseEventVendorInput, actor: Actor) {
    const event = await this.load(this.db, organizationId, eventId);
    if (event.status === 'cancelled') throw new DomainError('validation', 'Evento cancelado não recebe feirantes');
    const data = this.validateVendor(input);
    const contactId = await this.resolveContact(organizationId, who, actor);
    if (event.vendors.some((v) => v.contactId === contactId)) throw new DomainError('conflict', 'Este feirante já está no evento', { code: 'vendor_exists' });
    let vendorId: string;
    try {
      vendorId = await this.db.$transaction(async (tx) => {
        const v = await tx.houseEventVendor.create({ data: { organizationId, eventId, contactId, ...data }, include: VENDOR_INCLUDE });
        let incomeId: string | null = null;
        if (data.feeCents > 0) incomeId = await createFeeIncome(tx, organizationId, actor, event, v);
        if (incomeId) await tx.houseEventVendor.update({ where: { id: v.id }, data: { incomeId } });
        await audit(tx, organizationId, actor, 'house_event.vendor_add', 'house_event', eventId, { after: { vendorId: v.id, contactId, ...data } });
        return v.id;
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') throw new DomainError('conflict', 'Este feirante já está no evento', { code: 'vendor_exists' });
      throw err;
    }
    this.changed(organizationId, data.feeCents > 0);
    return this.vendor(organizationId, vendorId);
  }

  /** Taxa, nome da banca e descrição. A taxa só muda enquanto não foi recebida. */
  async updateVendor(organizationId: string, eventId: string, vendorId: string, patch: Partial<HouseEventVendorInput>, actor: Actor) {
    const event = await this.load(this.db, organizationId, eventId);
    const before = event.vendors.find((v) => v.id === vendorId);
    if (!before) throw new DomainError('not_found', 'Feirante não encontrado neste evento');
    const data = this.validateVendor({
      feeCents: patch.feeCents ?? before.feeCents,
      publicName: patch.publicName !== undefined ? patch.publicName : before.publicName,
      description: patch.description !== undefined ? patch.description : before.description,
    });
    const feeChanged = data.feeCents !== before.feeCents;
    if (feeChanged && before.income?.status === 'received') throw new DomainError('conflict', 'Taxa já recebida: não pode mais ser alterada', { code: 'fee_received' });
    if (feeChanged && event.status === 'cancelled') throw new DomainError('validation', 'Evento cancelado');
    await this.db.$transaction(async (tx) => {
      const v = await tx.houseEventVendor.update({ where: { id: vendorId }, data, include: VENDOR_INCLUDE });
      const open = before.income?.status === 'expected' ? before.income : null;
      if (open && !(feeChanged && data.feeCents === 0)) {
        // Taxa prevista acompanha valor e nome da banca (descrição e quem paga).
        const income = { amountCents: data.feeCents, description: feeDescription(event.name, v), payerName: data.publicName ?? contactLabel(v.contact) };
        await tx.income.update({ where: { id: open.id }, data: income });
        if (feeChanged) await audit(tx, organizationId, actor, 'income.update', 'income', open.id, { before: { amountCents: open.amountCents }, after: { amountCents: data.feeCents } });
      }
      if (feeChanged) {
        if (data.feeCents === 0) {
          if (open) await cancelIncome(tx, organizationId, actor, open.id);
        } else if (!open) {
          // Sem taxa antes (ou cancelada pela tela de entradas): nova entrada prevista.
          const incomeId = await createFeeIncome(tx, organizationId, actor, event, v);
          await tx.houseEventVendor.update({ where: { id: vendorId }, data: { incomeId } });
        }
      }
      await audit(tx, organizationId, actor, 'house_event.vendor_update', 'house_event', eventId, {
        before: { vendorId, feeCents: before.feeCents, publicName: before.publicName, description: before.description },
        after: { vendorId, ...data },
      });
    });
    this.changed(organizationId, feeChanged);
    return this.vendor(organizationId, vendorId);
  }

  /** Tira o feirante do evento e cancela a taxa prevista. Taxa recebida: não sai. */
  async removeVendor(organizationId: string, eventId: string, vendorId: string, actor: Actor) {
    const event = await this.load(this.db, organizationId, eventId);
    const v = event.vendors.find((x) => x.id === vendorId);
    if (!v) throw new DomainError('not_found', 'Feirante não encontrado neste evento');
    if (v.income?.status === 'received') throw new DomainError('conflict', 'A taxa deste feirante já foi recebida', { code: 'fee_received' });
    await this.db.$transaction(async (tx) => {
      if (v.income?.status === 'expected') await cancelIncome(tx, organizationId, actor, v.income.id);
      await tx.houseEventVendor.delete({ where: { id: vendorId } });
      await audit(tx, organizationId, actor, 'house_event.vendor_remove', 'house_event', eventId, { before: { vendorId, contactId: v.contactId, feeCents: v.feeCents } });
    });
    this.changed(organizationId, !!v.income);
  }

  // ───────────── café e público ─────────────

  /** Total vendido no café: uma entrada recebida na data de fim do evento. Zero ou vazio apaga a entrada. */
  async setCafeSales(organizationId: string, eventId: string, cents: number | null, actor: Actor) {
    if (cents !== null && (!Number.isInteger(cents) || cents < 0)) throw new DomainError('validation', 'Valor do café inválido');
    const event = await this.load(this.db, organizationId, eventId);
    const value = cents || null;
    await this.db.$transaction(async (tx) => {
      if (value && event.cafeIncomeId) {
        await tx.income.update({ where: { id: event.cafeIncomeId }, data: { amountCents: value, receivedAmountCents: value } });
        await tx.houseEvent.update({ where: { id: eventId }, data: { cafeSalesCents: value } });
      } else if (value) {
        const income = await tx.income.create({
          data: {
            organizationId,
            source: 'event_cafe',
            description: cafeDescription(event.name),
            amountCents: value,
            receivedAmountCents: value,
            status: 'received',
            expectedOn: event.endsOn,
            receivedOn: event.endsOn,
            houseEventId: eventId,
          },
        });
        await audit(tx, organizationId, actor, 'income.create', 'income', income.id, { after: income });
        await tx.houseEvent.update({ where: { id: eventId }, data: { cafeSalesCents: value, cafeIncomeId: income.id } });
      } else {
        await tx.houseEvent.update({ where: { id: eventId }, data: { cafeSalesCents: null, cafeIncomeId: null } });
        if (event.cafeIncomeId) {
          await tx.income.delete({ where: { id: event.cafeIncomeId } });
          await audit(tx, organizationId, actor, 'income.delete', 'income', event.cafeIncomeId, { before: { amountCents: event.cafeSalesCents } });
        }
      }
      await audit(tx, organizationId, actor, 'house_event.cafe_sales', 'house_event', eventId, { before: { cafeSalesCents: event.cafeSalesCents }, after: { cafeSalesCents: value } });
    });
    this.changed(organizationId, true);
    return this.get(organizationId, eventId);
  }

  /** Público informado pela equipe (histórico). Vazio limpa. */
  async setAudience(organizationId: string, eventId: string, count: number | null, actor: Actor) {
    if (count !== null && (!Number.isInteger(count) || count < 0 || count > 1_000_000)) throw new DomainError('validation', 'Público inválido');
    const event = await this.load(this.db, organizationId, eventId);
    await this.db.$transaction(async (tx) => {
      await tx.houseEvent.update({ where: { id: eventId }, data: { audienceCount: count } });
      await audit(tx, organizationId, actor, 'house_event.audience', 'house_event', eventId, { before: { audienceCount: event.audienceCount }, after: { audienceCount: count } });
    });
    this.changed(organizationId);
    return this.get(organizationId, eventId);
  }

  // ───────────── check-in do público ─────────────

  /** Check-ins do evento, do mais recente para o mais antigo. */
  async checkins(organizationId: string, eventId: string) {
    await this.load(this.db, organizationId, eventId);
    const rows = await this.db.houseEventCheckin.findMany({ where: { organizationId, eventId }, orderBy: { createdAt: 'desc' } });
    return rows.map((c) => ({ id: c.id, name: c.name, rating: c.rating, comment: c.comment, createdAt: c.createdAt }));
  }

  /** O que a página pública mostra: nada de telefone nem de valores. */
  async publicView(code: string, now = new Date()) {
    const e = await this.byCode(code);
    const org = await getOrganization(this.db, e.organizationId);
    return {
      code: e.checkinCode,
      name: e.name,
      description: e.description,
      startsOn: toIsoDate(e.startsOn),
      endsOn: toIsoDate(e.endsOn),
      startTime: e.startTime,
      endTime: e.endTime,
      cancelled: e.status === 'cancelled',
      checkinOpen: checkinOpen(e, localDateOf(now, org.timezone)),
      vendors: e.vendors.map((v) => ({ name: v.publicName ?? v.contact.name ?? v.contact.whatsappName ?? 'Feirante', description: v.description })),
    };
  }

  /** Check-in pelo QR code: nota de 1 a 5 (obrigatória), nome e comentário opcionais. */
  async checkIn(code: string, input: HouseEventCheckinInput, now = new Date()) {
    const e = await this.byCode(code);
    const org = await getOrganization(this.db, e.organizationId);
    if (!checkinOpen(e, localDateOf(now, org.timezone))) throw new DomainError('validation', 'O check-in deste evento está encerrado', { code: 'checkin_closed' });
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) throw new DomainError('validation', 'Dê uma nota de 1 a 5');
    const name = text(input.name, CHECKIN_NAME_MAX, 'Nome');
    const comment = text(input.comment, CHECKIN_COMMENT_MAX, 'Comentário');
    const c = await this.db.houseEventCheckin.create({ data: { organizationId: e.organizationId, eventId: e.id, name, rating: input.rating, comment } });
    this.changed(e.organizationId);
    return { id: c.id };
  }

  // ───────────── internos ─────────────

  private async vendor(organizationId: string, vendorId: string) {
    const v = await this.db.houseEventVendor.findFirst({ where: { id: vendorId, organizationId }, include: VENDOR_INCLUDE });
    if (!v) throw new DomainError('not_found', 'Feirante não encontrado');
    return toVendor(v);
  }

  private async load(db: Tx, organizationId: string, eventId: string) {
    const e = await db.houseEvent.findFirst({ where: { id: eventId, organizationId }, include: EVENT_INCLUDE });
    if (!e) throw new DomainError('not_found', 'Evento não encontrado');
    return e;
  }

  private async byCode(code: string) {
    const clean = code.trim().toLowerCase();
    const e = /^[a-z0-9]{4,32}$/.test(clean)
      ? await this.db.houseEvent.findUnique({
          where: { checkinCode: clean },
          include: { vendors: { include: { contact: { select: { name: true, whatsappName: true } } }, orderBy: { createdAt: 'asc' } } },
        })
      : null;
    if (!e) throw new DomainError('not_found', 'Evento não encontrado');
    return e;
  }

  /** Contato existente da organização, ou um novo com o tipo "Feirantes" (número já cadastrado: usa o contato). */
  private async resolveContact(organizationId: string, who: HouseEventVendorContact, actor: Actor) {
    if ('contactId' in who) {
      const c = await this.db.contact.findFirst({ where: { id: who.contactId, organizationId }, select: { id: true } });
      if (!c) throw new DomainError('not_found', 'Contato não encontrado');
      return c.id;
    }
    const phone = parsePanelPhone(who.newContact.phone);
    if (!phone) throw new DomainError('validation', 'WhatsApp inválido: use DDD e número, ou + e o código do país');
    const existing = await this.db.contact.findUnique({ where: { organizationId_phone: { organizationId, phone } }, select: { id: true } });
    if (existing) return existing.id;
    const type = await this.db.contactType.upsert({
      where: { organizationId_name: { organizationId, name: VENDOR_CONTACT_TYPE } },
      create: { organizationId, name: VENDOR_CONTACT_TYPE },
      update: {},
    });
    const created = await new ContactService(this.db).create(organizationId, { name: who.newContact.name, phone: who.newContact.phone, typeId: type.id }, actor);
    return created.id;
  }

  private validate(input: HouseEventInput) {
    const name = input.name?.trim();
    if (!name) throw new DomainError('validation', 'Dê um nome ao evento');
    if (name.length > HOUSE_EVENT_NAME_MAX) throw new DomainError('validation', `Nome: no máximo ${HOUSE_EVENT_NAME_MAX} caracteres`);
    if (!ISO_DATE.test(input.startsOn)) throw new DomainError('validation', 'Informe a data do evento');
    const endsOn = input.endsOn || input.startsOn;
    if (!ISO_DATE.test(endsOn)) throw new DomainError('validation', 'Data de fim inválida');
    if (endsOn < input.startsOn) throw new DomainError('validation', 'O fim do evento não pode ser antes do início');
    const startTime = input.startTime?.trim() || null;
    const endTime = input.endTime?.trim() || null;
    if ((startTime && !HH_MM.test(startTime)) || (endTime && !HH_MM.test(endTime))) throw new DomainError('validation', 'Horário inválido (use HH:mm)');
    return {
      name,
      description: text(input.description, HOUSE_EVENT_DESCRIPTION_MAX, 'Descrição'),
      startsOn: fromIsoDate(input.startsOn),
      endsOn: fromIsoDate(endsOn),
      startTime,
      endTime,
    };
  }

  private validateVendor(input: HouseEventVendorInput) {
    if (!Number.isInteger(input.feeCents) || input.feeCents < 0) throw new DomainError('validation', 'Taxa inválida');
    return {
      feeCents: input.feeCents,
      publicName: text(input.publicName, HOUSE_EVENT_VENDOR_TEXT_MAX, 'Nome da banca'),
      description: text(input.description, HOUSE_EVENT_VENDOR_TEXT_MAX, 'Descrição'),
    };
  }

  private changed(organizationId: string, money = false) {
    emit(this.events, { organizationId, type: 'house_event.changed' }, ...(money ? [{ organizationId, type: 'income.changed' as const }] : []));
  }
}

/** Aberto de um dia antes do início até uma semana depois do fim, se o evento não foi cancelado. */
export function checkinOpen(e: { status: HouseEventStatus; startsOn: Date; endsOn: Date }, today: IsoDate) {
  if (e.status !== 'scheduled') return false;
  return today >= addDays(toIsoDate(e.startsOn), -CHECKIN_OPENS_DAYS_BEFORE) && today <= addDays(toIsoDate(e.endsOn), CHECKIN_CLOSES_DAYS_AFTER);
}

function feeDescription(eventName: string, v: { publicName: string | null; contact: { name: string | null; whatsappName: string | null; phone: string } }) {
  return `Taxa · ${eventName} · ${v.publicName ?? contactLabel(v.contact)}`;
}

function cafeDescription(eventName: string) {
  return `Café · ${eventName}`;
}

async function createFeeIncome(tx: Tx, organizationId: string, actor: Actor, event: { id: string; name: string; startsOn: Date }, v: VendorRow) {
  const income = await tx.income.create({
    data: {
      organizationId,
      source: 'event_vendor_fee',
      description: feeDescription(event.name, v),
      amountCents: v.feeCents,
      expectedOn: event.startsOn,
      contactId: v.contactId,
      payerName: v.publicName ?? contactLabel(v.contact),
      houseEventId: event.id,
    },
  });
  await audit(tx, organizationId, actor, 'income.create', 'income', income.id, { after: income });
  return income.id;
}

async function cancelIncome(tx: Tx, organizationId: string, actor: Actor, incomeId: string) {
  await tx.income.update({ where: { id: incomeId }, data: { status: 'cancelled' } });
  await audit(tx, organizationId, actor, 'income.cancel', 'income', incomeId, { before: { status: 'expected' } });
}

/** Evento sem as listas (para a auditoria). */
function strip(e: EventRow) {
  const { vendors: _v, checkins: _c, cafeIncome: _i, ...rest } = e;
  return rest;
}
