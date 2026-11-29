'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import { CHECKIN_COMMENT_MAX, CHECKIN_NAME_MAX, type CheckinErrors, checkinStorageKey, readCheckinForm } from '@/lib/checkin';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

const field =
  'mt-1.5 block w-full rounded-md border-0 bg-kaju-field px-3 py-2.5 text-[15px] text-kaju-green-deep placeholder:text-kaju-green-deep/45 focus:outline-3 focus:outline-kaju-rose';
const label = 'block text-sm font-semibold text-kaju-cream';
const errorText = 'mt-1 text-sm font-semibold text-kaju-pink';

const RATING_LABEL = ['', 'Não gostei', 'Poderia ser melhor', 'Foi bom', 'Gostei muito', 'Amei'];

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; name: string | null } | { kind: 'failed'; message: string };

/** Lembra no aparelho quem já fez check-in (localStorage pode faltar: navegação privada). */
function remembered(code: string) {
  try {
    return window.localStorage.getItem(checkinStorageKey(code)) === '1';
  } catch {
    return false;
  }
}

function remember(code: string) {
  try {
    window.localStorage.setItem(checkinStorageKey(code), '1');
  } catch {
    // sem armazenamento: só não lembra
  }
}

/** "Estive aqui": nota de 1 a 5 para o evento, nome e comentário opcionais. Vai para a Coxia. */
export function CheckinForm({ code, eventName }: { code: string; eventName: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [errors, setErrors] = useState<CheckinErrors>({});
  const [rating, setRating] = useState(0);
  const [already, setAlready] = useState(false);

  useEffect(() => setAlready(remembered(code)), [code]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const { payload, errors: found } = readCheckinForm(new FormData(e.currentTarget));
    setErrors(found);
    if (Object.keys(found).length) {
      const first = Object.keys(found)[0];
      formRef.current?.querySelector<HTMLElement>(first === 'rating' ? '[name="rating"]' : `[name="${first}"]`)?.focus();
      return;
    }
    setState({ kind: 'sending' });
    try {
      const res = await fetch(`${API_URL}/public/house-events/${encodeURIComponent(code)}/check-ins`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        remember(code);
        setState({ kind: 'sent', name: payload.name?.split(' ')[0] ?? null });
        return;
      }
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      setState({ kind: 'failed', message: body?.message ?? 'Não foi possível enviar agora.' });
    } catch {
      setState({ kind: 'failed', message: 'Sem conexão com a Casa Kaju agora. Tente de novo em instantes.' });
    }
  }

  if (state.kind === 'sent' || (already && state.kind === 'idle')) {
    return (
      <div role="status" className="mx-auto max-w-xl rounded-4xl bg-kaju-green p-8 text-center text-kaju-cream shadow-2xl sm:p-12">
        <h2 className="font-display text-3xl font-extrabold">Obrigada pela visita{state.kind === 'sent' && state.name ? `, ${state.name}` : ''}!</h2>
        <p className="mt-4 text-lg">Sua presença no {eventName} está confirmada. Volte sempre à Casa Kaju.</p>
        {state.kind !== 'sent' ? (
          <button type="button" className="btn btn-rose mt-8" onClick={() => setAlready(false)}>
            Fazer outro check-in
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={submit}
      aria-labelledby="checkin-titulo"
      className="mx-auto flex max-w-xl flex-col gap-5 rounded-4xl bg-kaju-green p-6 shadow-2xl ring-1 ring-black/10 sm:p-9"
    >
      <div>
        <h2 id="checkin-titulo" className="font-display text-3xl font-extrabold text-kaju-cream">
          Você esteve aqui?
        </h2>
        <p className="mt-2 text-sm text-kaju-cream/80">Confirme sua presença e conte o que achou do evento. Só a nota é obrigatória.</p>
      </div>

      <fieldset aria-describedby={errors.rating ? 'rating-erro' : undefined}>
        <legend className={label}>Sua nota para o evento *</legend>
        <div className="mt-2 grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-xl text-2xl font-extrabold transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-kaju-rose ${
                n <= rating ? 'bg-kaju-pink text-kaju-green-deep' : 'bg-kaju-green-deep text-kaju-cream/70 hover:text-kaju-cream'
              }`}
            >
              <input type="radio" name="rating" value={n} className="sr-only" checked={rating === n} onChange={() => setRating(n)} aria-label={`${n} de 5: ${RATING_LABEL[n]}`} />
              <span aria-hidden>★</span>
              <span aria-hidden className="text-xs font-semibold">
                {n}
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 min-h-5 text-sm text-kaju-cream/90" aria-live="polite">
          {rating ? RATING_LABEL[rating] : ''}
        </p>
        {errors.rating ? (
          <p id="rating-erro" className={errorText}>
            {errors.rating}
          </p>
        ) : null}
      </fieldset>

      <div>
        <label htmlFor="name" className={label}>
          Seu nome (opcional)
        </label>
        <input id="name" name="name" autoComplete="name" maxLength={CHECKIN_NAME_MAX} className={field} aria-invalid={!!errors.name} aria-describedby={errors.name ? 'name-erro' : undefined} />
        {errors.name ? (
          <p id="name-erro" className={errorText}>
            {errors.name}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="comment" className={label}>
          Comentário (opcional)
        </label>
        <textarea id="comment" name="comment" rows={4} maxLength={CHECKIN_COMMENT_MAX} className={field} aria-invalid={!!errors.comment} aria-describedby={errors.comment ? 'comment-erro' : undefined} />
        {errors.comment ? (
          <p id="comment-erro" className={errorText}>
            {errors.comment}
          </p>
        ) : null}
      </div>

      {/* Robôs preenchem; pessoas não veem. */}
      <div aria-hidden className="absolute left-[-9999px] h-px w-px overflow-hidden">
        <label htmlFor="website">Site</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      {state.kind === 'failed' ? (
        <p role="alert" className="rounded-md bg-kaju-wine/30 p-3 text-sm text-kaju-cream">
          {state.message}
        </p>
      ) : null}

      <button type="submit" className="btn btn-rose w-full text-base" disabled={state.kind === 'sending'} aria-busy={state.kind === 'sending'}>
        {state.kind === 'sending' ? 'Enviando…' : 'Confirmar presença'}
      </button>
    </form>
  );
}
