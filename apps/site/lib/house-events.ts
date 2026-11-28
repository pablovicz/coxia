/** Evento da casa como a página do QR code mostra: sem telefone nem valores. Buscado no servidor do Next. */
export interface PublicHouseEvent {
  code: string;
  name: string;
  description: string | null;
  startsOn: string;
  endsOn: string;
  startTime: string | null;
  endTime: string | null;
  cancelled: boolean;
  /** De um dia antes do evento até uma semana depois do fim. */
  checkinOpen: boolean;
  vendors: Array<{ name: string; description: string | null }>;
}

const API_URL = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

/** O código vem da URL do QR code: só letras e números. */
export const isEventCode = (code: string) => /^[a-zA-Z0-9]{4,32}$/.test(code);

/**
 * Evento pelo código; null quando não existe. Sem cache: feirante incluído na hora e o
 * check-in que abre/fecha aparecem já no próximo acesso.
 */
export async function fetchHouseEvent(code: string): Promise<PublicHouseEvent | null> {
  if (!isEventCode(code)) return null;
  const res = await fetch(`${API_URL}/public/house-events/${encodeURIComponent(code.toLowerCase())}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`api ${res.status}`);
  return (await res.json()) as PublicHouseEvent;
}
