export interface CheckinPayload {
  name: string | null;
  rating: number;
  comment: string | null;
  /** Armadilha para robôs: fica escondida e vazia. */
  website: string;
}

export type CheckinErrors = Partial<Record<'rating' | 'name' | 'comment', string>>;

export const CHECKIN_NAME_MAX = 80;
export const CHECKIN_COMMENT_MAX = 1000;

/** Monta o check-in a partir do formulário e confere o que a api também confere. */
export function readCheckinForm(form: FormData): { payload: CheckinPayload; errors: CheckinErrors } {
  const str = (k: string) => String(form.get(k) ?? '').trim();
  const rating = Number(str('rating'));
  const payload: CheckinPayload = {
    name: str('name') || null,
    rating,
    comment: str('comment') || null,
    website: str('website'),
  };
  const errors: CheckinErrors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Escolha uma nota de 1 a 5.';
  if ((payload.name?.length ?? 0) > CHECKIN_NAME_MAX) errors.name = `Use até ${CHECKIN_NAME_MAX} caracteres.`;
  if ((payload.comment?.length ?? 0) > CHECKIN_COMMENT_MAX) errors.comment = `Use até ${CHECKIN_COMMENT_MAX} caracteres.`;
  return { payload, errors };
}

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...opts }).format(new Date(`${iso}T12:00:00Z`));

/** "10:00" → "10h"; "18:30" → "18h30". */
export const hour = (hhmm: string) => {
  const [h, m] = hhmm.split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
};

/** "sábado, 12 de dezembro · 10h às 18h" ou "12 a 14 de dezembro". */
export function eventWhen(e: { startsOn: string; endsOn: string; startTime: string | null; endTime: string | null }): string {
  const time = e.startTime ? ` · ${hour(e.startTime)}${e.endTime ? ` às ${hour(e.endTime)}` : ''}` : '';
  if (e.startsOn === e.endsOn) return `${day(e.startsOn, { weekday: 'long', day: 'numeric', month: 'long' })}${time}`;
  const sameMonth = e.startsOn.slice(0, 7) === e.endsOn.slice(0, 7);
  const start = sameMonth ? day(e.startsOn, { day: 'numeric' }) : day(e.startsOn, { day: 'numeric', month: 'long' });
  return `${start} a ${day(e.endsOn, { day: 'numeric', month: 'long' })}${time}`;
}

/** Chave do aparelho que já fez check-in neste evento (não mostra o formulário de novo). */
export const checkinStorageKey = (code: string) => `casakaju-checkin-${code}`;
