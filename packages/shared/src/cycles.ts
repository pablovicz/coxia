import { addDays, dueDateForCompetence, type IsoDate } from './time';

/**
 * Meses de um contrato de horas de residente (internamente, "ciclos").
 *
 * - O contrato tem um dia de pagamento (`cycleDay`): nele entram as horas do mês. O mês "YYYY-MM"
 *   começa nesse dia (29–31 caem no último dia em meses curtos) e termina na véspera do seguinte.
 * - As horas não acumulam: o que sobra expira quando entram as do mês seguinte.
 * - O residente reserva só dentro do mês atual; o seguinte abre no dia em que as horas dele entram.
 */

export interface ContractCycle {
  /** YYYY-MM do mês em que o ciclo começa. */
  key: string;
  /** Primeiro dia do ciclo (local). */
  startsOn: IsoDate;
  /** Último dia do ciclo (local, inclusive). */
  endsOn: IsoDate;
}

const CYCLE_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

function parseKey(key: string): { year: number; month: number } {
  const m = CYCLE_KEY.exec(key);
  if (!m) throw new RangeError(`ciclo inválido: ${key}`);
  return { year: Number(m[1]), month: Number(m[2]) };
}

function keyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function assertDay(day: number, label: string) {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError(`${label} inválido: ${day}`);
}

/** Ciclo `n` meses depois (ou antes, com n negativo). */
export function shiftCycleKey(key: string, n: number): string {
  const { year, month } = parseKey(key);
  const index = year * 12 + (month - 1) + n;
  return keyOf(Math.floor(index / 12), (index % 12) + 1);
}

/** Primeiro dia do ciclo. */
export function cycleStartsOn(key: string, cycleDay: number): IsoDate {
  assertDay(cycleDay, 'dia do ciclo');
  const { year, month } = parseKey(key);
  return dueDateForCompetence(year, month, cycleDay);
}

export function cycleBounds(key: string, cycleDay: number): ContractCycle {
  const startsOn = cycleStartsOn(key, cycleDay);
  const endsOn = addDays(cycleStartsOn(shiftCycleKey(key, 1), cycleDay), -1);
  return { key, startsOn, endsOn };
}

/** Ciclo que contém a data local informada. */
export function cycleForDate(date: IsoDate, cycleDay: number): ContractCycle {
  const key = date.slice(0, 7);
  parseKey(key);
  return date >= cycleStartsOn(key, cycleDay) ? cycleBounds(key, cycleDay) : cycleBounds(shiftCycleKey(key, -1), cycleDay);
}

export interface CycleContractTerms {
  cycleDay: number;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
}

/** Ciclo aberto para reservas, já recortado ao período do contrato. */
export interface OpenCycle extends ContractCycle {
  /** Primeira e última data reservável (ciclo ∩ vigência do contrato). */
  bookableFrom: IsoDate;
  bookableUntil: IsoDate;
}

/**
 * Mês em que o residente pode reservar hoje: o atual, recortado à vigência do contrato e a partir de
 * hoje. Lista vazia se o contrato ainda não começou ou já terminou.
 */
export function openCycles(terms: CycleContractTerms, today: IsoDate): OpenCycle[] {
  const c = cycleForDate(today, terms.cycleDay);
  const from = [c.startsOn, terms.startsOn, today].reduce((a, b) => (a > b ? a : b));
  const until = terms.endsOn && terms.endsOn < c.endsOn ? terms.endsOn : c.endsOn;
  if (terms.startsOn > today || from > until) return [];
  return [{ ...c, bookableFrom: from, bookableUntil: until }];
}

/** Ciclos que cruzam a vigência do contrato entre duas datas (inclusive). */
export function cyclesBetween(from: IsoDate, until: IsoDate, cycleDay: number): ContractCycle[] {
  const out: ContractCycle[] = [];
  let c = cycleForDate(from, cycleDay);
  while (c.startsOn <= until) {
    out.push(c);
    c = cycleBounds(shiftCycleKey(c.key, 1), cycleDay);
  }
  return out;
}
