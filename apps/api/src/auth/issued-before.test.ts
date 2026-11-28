import { describe, expect, it } from 'vitest';
import { issuedBefore } from './guards';

describe('sessão válida a partir da troca de senha', () => {
  const validFrom = new Date('2026-11-28T12:00:00.500Z');

  it('com iatMs: separa o token emitido no mesmo segundo, antes e depois da troca', () => {
    expect(issuedBefore({ iat: 1795953600, iatMs: validFrom.getTime() - 200 }, validFrom)).toBe(true);
    expect(issuedBefore({ iat: 1795953600, iatMs: validFrom.getTime() + 1 }, validFrom)).toBe(false);
    expect(issuedBefore({ iatMs: validFrom.getTime() }, validFrom)).toBe(false);
  });

  it('token antigo (só iat, em segundos) compara como antes', () => {
    const second = Math.floor(validFrom.getTime() / 1000);
    expect(issuedBefore({ iat: second - 1 }, validFrom)).toBe(true);
    expect(issuedBefore({ iat: second }, validFrom)).toBe(false);
    expect(issuedBefore({}, validFrom)).toBe(true);
  });
});
