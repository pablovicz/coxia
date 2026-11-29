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

/** Dias do mês até hoje (mês atual) ou o mês inteiro (passado); mês futuro: nenhum. */
export function monthDays(month: string, today: string): string[] {
  const first = `${month}-01`;
  if (first > today) return [];
  const last = DateTime.fromISO(first).endOf('month').toISODate()!;
  return daysDesc(first, last < today ? last : today);
}

/** "memberId|data|período" → presente. */
export function presenceSet(entries: AttendanceMonth['entries']): Set<string> {
  return new Set(entries.map((e) => presenceKey(e.memberId, e.date, e.period)));
}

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
