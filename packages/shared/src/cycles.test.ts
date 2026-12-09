import { describe, expect, it } from 'vitest';
import { cycleBounds, cycleForDate, cyclesBetween, openCycles, shiftCycleKey } from './cycles';

describe('ciclos do contrato', () => {
  it('desloca a chave do ciclo entre anos', () => {
    expect(shiftCycleKey('2026-12', 1)).toBe('2027-01');
    expect(shiftCycleKey('2027-01', -1)).toBe('2026-12');
    expect(shiftCycleKey('2026-11', 14)).toBe('2028-01');
  });

  it.each([
    // [data, dia do ciclo, ciclo, início, fim]
    ['2026-11-21', 1, '2026-11', '2026-11-01', '2026-11-30'],
    ['2026-11-04', 5, '2026-10', '2026-10-05', '2026-11-04'],
    ['2026-11-05', 5, '2026-11', '2026-11-05', '2026-12-04'],
    // dia 31: fevereiro cai no dia 28 e o ciclo de janeiro termina na véspera
    ['2027-02-27', 31, '2027-01', '2027-01-31', '2027-02-27'],
    ['2027-02-28', 31, '2027-02', '2027-02-28', '2027-03-30'],
    ['2028-02-29', 30, '2028-02', '2028-02-29', '2028-03-29'],
  ])('%s com ciclo no dia %i → %s (%s a %s)', (date, day, key, start, end) => {
    expect(cycleForDate(date, day)).toEqual({ key, startsOn: start, endsOn: end });
  });

  it('dias consecutivos sempre caem em exatamente um ciclo', () => {
    const c = cycleBounds('2027-01', 31);
    expect(cycleForDate(c.endsOn, 31).key).toBe('2027-01');
    expect(cycleForDate('2027-02-28', 31).key).toBe('2027-02');
  });

  describe('openCycles', () => {
    const terms = { cycleDay: 1, startsOn: '2026-01-01', endsOn: null };

    it('só o mês atual, a partir de hoje', () => {
      expect(openCycles(terms, '2026-11-21')).toEqual([
        { key: '2026-11', startsOn: '2026-11-01', endsOn: '2026-11-30', bookableFrom: '2026-11-21', bookableUntil: '2026-11-30' },
      ]);
    });

    it('o mês seguinte abre no dia de pagamento, não antes', () => {
      expect(openCycles(terms, '2026-11-30').map((c) => c.key)).toEqual(['2026-11']);
      expect(openCycles(terms, '2026-12-01').map((c) => c.key)).toEqual(['2026-12']);
    });

    it('respeita o fim do contrato', () => {
      const ending = { ...terms, endsOn: '2026-11-27' };
      expect(openCycles(ending, '2026-11-26')).toEqual([
        { key: '2026-11', startsOn: '2026-11-01', endsOn: '2026-11-30', bookableFrom: '2026-11-26', bookableUntil: '2026-11-27' },
      ]);
      expect(openCycles(ending, '2026-11-28')).toEqual([]);
    });

    it('contrato que ainda não começou não abre; no início, abre o mês até o próximo dia de pagamento', () => {
      const mid = { ...terms, startsOn: '2026-11-23' };
      expect(openCycles(mid, '2026-11-21')).toEqual([]);
      expect(openCycles(mid, '2026-11-23')).toEqual([
        { key: '2026-11', startsOn: '2026-11-01', endsOn: '2026-11-30', bookableFrom: '2026-11-23', bookableUntil: '2026-11-30' },
      ]);
    });
  });

  it('cyclesBetween lista os ciclos que cruzam o período', () => {
    expect(cyclesBetween('2026-11-10', '2027-01-04', 5).map((c) => c.key)).toEqual(['2026-11', '2026-12']);
    expect(cyclesBetween('2026-11-10', '2027-01-05', 5).map((c) => c.key)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});
