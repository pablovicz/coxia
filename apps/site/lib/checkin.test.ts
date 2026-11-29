import { describe, expect, it } from 'vitest';
import { eventWhen, hour, readCheckinForm } from './checkin';

const form = (entries: Array<[string, string]>) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe('check-in do evento', () => {
  it('nota obrigatória; nome e comentário opcionais (vazio vira null)', () => {
    expect(readCheckinForm(form([['rating', '5'], ['name', '  Joana '], ['comment', ' Lindo! '], ['website', '']]))).toEqual({
      payload: { rating: 5, name: 'Joana', comment: 'Lindo!', website: '' },
      errors: {},
    });
    expect(readCheckinForm(form([['rating', '3']])).payload).toEqual({ rating: 3, name: null, comment: null, website: '' });
  });

  it('sem nota, nota fora de 1 a 5 e textos longos', () => {
    expect(readCheckinForm(form([])).errors.rating).toBeTruthy();
    expect(readCheckinForm(form([['rating', '6']])).errors.rating).toBeTruthy();
    expect(readCheckinForm(form([['rating', '2.5']])).errors.rating).toBeTruthy();
    const { errors } = readCheckinForm(form([['rating', '4'], ['name', 'x'.repeat(81)], ['comment', 'y'.repeat(1001)]]));
    expect(Object.keys(errors).sort()).toEqual(['comment', 'name']);
  });
});

describe('data do evento', () => {
  it('um dia com horário; vários dias', () => {
    expect(eventWhen({ startsOn: '2026-12-12', endsOn: '2026-12-12', startTime: '10:00', endTime: '18:30' })).toBe('sábado, 12 de dezembro · 10h às 18h30');
    expect(eventWhen({ startsOn: '2026-12-12', endsOn: '2026-12-14', startTime: null, endTime: null })).toBe('12 a 14 de dezembro');
    expect(eventWhen({ startsOn: '2026-11-30', endsOn: '2026-12-01', startTime: '09:00', endTime: null })).toBe('30 de novembro a 1 de dezembro · 9h');
    expect(hour('08:05')).toBe('8h05');
  });
});
