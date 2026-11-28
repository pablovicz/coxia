import { describe, expect, it } from 'vitest';
import { dayLabel, daysDesc, monthDays, monthTitle, presenceKey, presenceSet, shiftMonth } from './attendance-utils';

describe('presença: dias', () => {
  it('dias do mais recente ao mais antigo, cruzando o mês', () => {
    expect(daysDesc('2026-11-29', '2026-12-02')).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29']);
  });

  it('mês atual até hoje; mês passado inteiro; mês futuro vazio', () => {
    expect(monthDays('2026-11', '2026-11-03')).toEqual(['2026-11-03', '2026-11-02', '2026-11-01']);
    expect(monthDays('2026-02', '2026-11-28')).toHaveLength(28);
    expect(monthDays('2026-12', '2026-11-28')).toEqual([]);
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
