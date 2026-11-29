import { DateTime } from 'luxon';
import type { AttendanceMonth, AttendancePeriod } from '@/lib/api';

export const PERIODS: Array<{ id: AttendancePeriod; label: string; short: string }> = [
  { id: 'morning', label: 'Manhã', short: 'M' },
  { id: 'afternoon', label: 'Tarde', short: 'T' },
  { id: 'evening', label: 'Noite', short: 'N' },
];

/** Dias de `from` até `to` (YYYY-MM-DD), do mais recente para o mais antigo. */
export function daysDesc(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = DateTime.fromISO(to); d.toISODate()! >= from; d = d.minus({ days: 1 })) out.push(d.toISODate()!);
  return out;
}

/** "memberId|data|período" → presente. */
export function presenceSet(entries: AttendanceMonth['entries']): Set<string> {
  return new Set(entries.map((e) => presenceKey(e.memberId, e.date, e.period)));
}

/** Dia → pessoa → períodos (na ordem manhã, tarde, noite). */
export function periodsByDay(entries: AttendanceMonth['entries']): Map<string, Map<string, AttendancePeriod[]>> {
  const out = new Map<string, Map<string, AttendancePeriod[]>>();
  const order = PERIODS.map((p) => p.id);
  for (const e of entries) {
    const day = out.get(e.date) ?? new Map<string, AttendancePeriod[]>();
    const list = day.get(e.memberId) ?? [];
    list.push(e.period);
    list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    day.set(e.memberId, list);
    out.set(e.date, day);
  }
  return out;
}

/** ['morning', 'evening'] → "manhã e noite"; os três → "manhã, tarde e noite". */
export function periodsText(periods: AttendancePeriod[]): string {
  const names = PERIODS.filter((p) => periods.includes(p.id)).map((p) => p.label.toLowerCase());
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** "sexta, 6 de novembro". */
export const dayTitle = (date: string) => DateTime.fromISO(date).setLocale('pt-BR').toFormat("cccc, d 'de' LLLL").replace('-feira', '');

export const presenceKey = (memberId: string, date: string, period: AttendancePeriod) => `${memberId}|${date}|${period}`;

/** "Hoje", "Ontem" ou "qui, 26/11". */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoje';
  if (date === DateTime.fromISO(today).minus({ days: 1 }).toISODate()) return 'Ontem';
  return DateTime.fromISO(date).setLocale('pt-BR').toFormat('ccc, dd/LL').replace('.', '');
}

/** Mês anterior/seguinte (YYYY-MM). */
export const shiftMonth = (month: string, n: number) => DateTime.fromISO(`${month}-01`).plus({ months: n }).toFormat('yyyy-MM');

export const monthTitle = (month: string) => {
  const s = DateTime.fromISO(`${month}-01`).setLocale('pt-BR').toFormat("LLLL 'de' yyyy");
  return s.charAt(0).toUpperCase() + s.slice(1);
};
