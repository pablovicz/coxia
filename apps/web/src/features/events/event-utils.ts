import { DateTime } from 'luxon';
import type { HouseEventSummary } from '@/lib/api';

export type EventPhase = 'cancelled' | 'upcoming' | 'today' | 'done';

/** Fase do evento pela data (no fuso da casa): "realizado" não é guardado. */
export function eventPhase(e: Pick<HouseEventSummary, 'status' | 'startsOn' | 'endsOn'>, today: string): EventPhase {
  if (e.status === 'cancelled') return 'cancelled';
  if (today > e.endsOn) return 'done';
  if (today >= e.startsOn) return 'today';
  return 'upcoming';
}

export const PHASE: Record<EventPhase, { label: string; variant: 'active' | 'pending' | 'archived' | 'info' | 'neutral' }> = {
  upcoming: { label: '◷ Próximo', variant: 'info' },
  today: { label: '● Acontecendo', variant: 'active' },
  done: { label: 'Realizado', variant: 'neutral' },
  cancelled: { label: 'Cancelado', variant: 'archived' },
};

const fmt = (iso: string, f: string) => DateTime.fromISO(iso).setLocale('pt-BR').toFormat(f);

/** "sábado, 12 de dezembro · 10h–18h" ou "12 a 14 de dezembro". */
export function eventWhen(e: Pick<HouseEventSummary, 'startsOn' | 'endsOn' | 'startTime' | 'endTime'>): string {
  const time = e.startTime ? ` · ${hour(e.startTime)}${e.endTime ? `–${hour(e.endTime)}` : ''}` : '';
  if (e.startsOn === e.endsOn) return `${fmt(e.startsOn, "cccc, d 'de' LLLL")}${time}`;
  const sameMonth = e.startsOn.slice(0, 7) === e.endsOn.slice(0, 7);
  return `${sameMonth ? fmt(e.startsOn, 'd') : fmt(e.startsOn, "d 'de' LLLL")} a ${fmt(e.endsOn, "d 'de' LLLL")}${time}`;
}

/** "10:00" → "10h"; "18:30" → "18h30". */
export function hour(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}

/** Nota média com vírgula: 4.5 → "4,5". */
export const formatRating = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const vendorLabel = (v: { publicName: string | null; contact: { name: string } }) => v.publicName ?? v.contact.name;
