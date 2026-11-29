import { describe, expect, it } from 'vitest';
import { eventPhase, eventWhen, formatRating, hour, vendorLabel } from './event-utils';

const base = { status: 'scheduled' as const, startsOn: '2026-12-12', endsOn: '2026-12-13' };

describe('eventos: fase pela data', () => {
  it('próximo, acontecendo (todos os dias), realizado e cancelado', () => {
    expect(eventPhase(base, '2026-12-11')).toBe('upcoming');
    expect(eventPhase(base, '2026-12-12')).toBe('today');
    expect(eventPhase(base, '2026-12-13')).toBe('today');
    expect(eventPhase(base, '2026-12-14')).toBe('done');
    expect(eventPhase({ ...base, status: 'cancelled' }, '2026-12-12')).toBe('cancelled');
  });
});

describe('eventos: textos', () => {
  it('data de um dia com horário; vários dias no mesmo mês e em meses diferentes', () => {
    expect(eventWhen({ startsOn: '2026-12-12', endsOn: '2026-12-12', startTime: '10:00', endTime: '18:30' })).toBe('sábado, 12 de dezembro · 10h–18h30');
    expect(eventWhen({ startsOn: '2026-12-12', endsOn: '2026-12-13', startTime: null, endTime: null })).toBe('12 a 13 de dezembro');
    expect(eventWhen({ startsOn: '2026-11-30', endsOn: '2026-12-01', startTime: '09:00', endTime: null })).toBe('30 de novembro a 1 de dezembro · 9h');
  });

  it('hora, nota e nome do feirante', () => {
    expect(hour('08:00')).toBe('8h');
    expect(hour('19:45')).toBe('19h45');
    expect(formatRating(4)).toBe('4,0');
    expect(formatRating(4.25)).toBe('4,3');
    expect(vendorLabel({ publicName: 'Ateliê Ana', contact: { name: 'Ana' } })).toBe('Ateliê Ana');
    expect(vendorLabel({ publicName: null, contact: { name: 'Ana' } })).toBe('Ana');
  });
});
