import { describe, expect, it } from 'vitest';
import { dayLabel, daysDesc, dayTitle, monthTitle, periodsByDay, periodsText, presenceKey, presenceSet, shiftMonth } from './attendance-utils';

describe('presença: dias', () => {
  it('dias do mais recente ao mais antigo, cruzando o mês', () => {
    expect(daysDesc('2026-11-29', '2026-12-02')).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29']);
  });

  it('períodos por dia e pessoa, em ordem; texto dos períodos', () => {
    const byDay = periodsByDay([
      { memberId: 'a', date: '2026-11-06', period: 'evening' },
      { memberId: 'a', date: '2026-11-06', period: 'morning' },
      { memberId: 'b', date: '2026-11-06', period: 'afternoon' },
    ]);
    expect(byDay.get('2026-11-06')?.get('a')).toEqual(['morning', 'evening']);
    expect(byDay.get('2026-11-05')).toBeUndefined();
    expect(periodsText(['afternoon'])).toBe('tarde');
    expect(periodsText(['evening', 'morning'])).toBe('manhã e noite');
    expect(periodsText(['morning', 'afternoon', 'evening'])).toBe('manhã, tarde e noite');
    expect(dayTitle('2026-11-06')).toBe('sexta, 6 de novembro');
  });

  it('rótulos e meses', () => {
    expect(dayLabel('2026-11-28', '2026-11-28')).toBe('Hoje');
    expect(dayLabel('2026-11-27', '2026-11-28')).toBe('Ontem');
    expect(dayLabel('2026-11-26', '2026-11-28')).toBe('qui, 26/11');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(monthTitle('2026-11')).toBe('Novembro de 2026');
  });

  it('conjunto de presenças por pessoa, dia e período', () => {
    const set = presenceSet([{ memberId: 'a', date: '2026-11-28', period: 'evening' }]);
    expect(set.has(presenceKey('a', '2026-11-28', 'evening'))).toBe(true);
    expect(set.has(presenceKey('a', '2026-11-28', 'morning'))).toBe(false);
  });
});
