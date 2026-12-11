import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Checkbox, Field, Select } from '@coxia/ui/components/ui/field';
import { Input, Skeleton, Textarea } from '@coxia/ui/components/ui/input';
import { local, todayIn } from '@coxia/ui/lib/format';
import { MIN, slotsOf, STEP } from '@coxia/ui/lib/slots';
import { cn } from '@coxia/ui/lib/utils';
import { ApiBodyError, api, apiSend, type Conflict, type ContractAvailability, formatHours, type ResidentContract } from '@/lib/api';

const brDayMonth = (iso: string) => iso.slice(5, 10).split('-').reverse().join('/');

/**
 * A administração reserva pelo residente, com as mesmas regras do workspace: sala do contrato,
 * mês atual, horários livres em blocos de 30 min (mínimo 1 h) e saldo de horas. O residente
 * recebe o convite por e-mail, como se tivesse reservado.
 */
export function ResidentBookingDialog({ contract, tz, onClose }: { contract: ResidentContract; tz: string; onClose: () => void }) {
  const qc = useQueryClient();
  const cycle = contract.balance?.open[0] ?? null;
  const balance = contract.balance?.current ?? null;
  const today = todayIn(tz);
  const minDate = cycle ? (cycle.bookableFrom > today ? cycle.bookableFrom : today) : today;
  const maxDate = cycle?.bookableUntil ?? today;
  const [date, setDate] = useState(minDate);
  const [start, setStart] = useState<string | null>(null);
  const [duration, setDuration] = useState(MIN);
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [weekly, setWeekly] = useState(false);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const validDate = !!cycle && date >= minDate && date <= maxDate;
  const availability = useQuery({
    queryKey: ['contract-availability', contract.id, date],
    queryFn: () => api<ContractAvailability>(`/contracts/${contract.id}/availability?from=${date}&to=${date}`),
    enabled: validDate,
  });
  const day = availability.data?.days.find((d) => d.date === date);
  const slots = useMemo(() => slotsOf(day?.free ?? [], tz, DateTime.now().setZone(tz)), [day, tz]);
  const busy = (availability.data?.busy ?? []).filter((b) => local(b.startAt, tz).toISODate() === date);

  const chosen = slots.find((s) => s.start.toISO() === start) ?? null;
  const available = balance?.availableMinutes ?? 0;
  const maxDuration = chosen ? Math.min(Math.floor(chosen.freeUntil.diff(chosen.start, 'minutes').minutes / STEP) * STEP, Math.floor(available / STEP) * STEP, 12 * 60) : 0;
  const durations = Array.from({ length: Math.max(0, (maxDuration - MIN) / STEP + 1) }, (_, i) => MIN + i * STEP);
  useEffect(() => {
    if (duration > maxDuration && maxDuration >= MIN) setDuration(maxDuration);
  }, [duration, maxDuration]);
  const weeks = chosen && weekly ? Math.floor(DateTime.fromISO(maxDate).diff(chosen.start.startOf('day'), 'days').days / 7) + 1 : 1;

  const book = useMutation({
    mutationFn: (onConflict: 'fail' | 'skip') =>
      apiSend<{ occurrences: Array<{ id: string }>; skipped: Conflict[] }>(`/contracts/${contract.id}/bookings`, 'POST', {
        startAt: chosen!.start.toISO({ suppressMilliseconds: true }),
        endAt: chosen!.start.plus({ minutes: duration }).toISO({ suppressMilliseconds: true }),
        repeatWeekly: weekly,
        onConflict,
        label: label.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (res) => {
      const n = res.occurrences.length;
      toast.success(n > 1 ? `${n} reservas feitas. O residente recebe o convite de cada uma por e-mail.` : 'Reserva feita. O residente recebe o convite por e-mail.');
      if (res.skipped.length) toast.message(`${res.skipped.length} data(s) puladas por conflito.`);
      void qc.invalidateQueries({ queryKey: ['contracts', contract.residentId] });
      void qc.invalidateQueries({ queryKey: ['resident', contract.residentId] });
      void qc.invalidateQueries({ queryKey: ['contract', contract.id] });
      void qc.invalidateQueries({ queryKey: ['contract-availability', contract.id] });
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiBodyError && err.status === 409) {
        const list = err.body.details?.conflicts ?? [];
        setConflicts(list);
        setError(weekly && list.length ? null : 'Esse horário acabou de ser ocupado. Escolha outro.');
        void qc.invalidateQueries({ queryKey: ['contract-availability', contract.id] });
        return;
      }
      setError(err instanceof ApiBodyError ? err.message : 'Não foi possível reservar agora.');
    },
  });

  const pickDate = (v: string) => {
    setDate(v);
    setStart(null);
    setConflicts(null);
    setError(null);
  };

  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(v) => !v && onClose()}
      title="Reservar pelo residente"
      description={`${contract.space.name} · ${balance ? `${formatHours(Math.max(0, available))} disponíveis até ${brDayMonth(balance.endsOn)}` : ''}. Mesmas regras do workspace: usa o saldo do mês e o residente recebe o convite.`}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!chosen || maxDuration < MIN} loading={book.isPending} onClick={() => (setError(null), book.mutate('fail'))}>
            Confirmar reserva
          </Button>
        </div>
      }
    >
      {!cycle ? (
        <p className="text-sm text-muted-foreground">A agenda deste contrato não está aberta agora.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="flex flex-col gap-4">
            <Field label="Dia" hint={`De ${brDayMonth(minDate)} a ${brDayMonth(maxDate)} (mês atual do contrato)`}>
              {(id, d) => <Input id={id} type="date" value={date} min={minDate} max={maxDate} aria-describedby={d} onChange={(e) => pickDate(e.target.value)} />}
            </Field>
            <div>
              <h3 id="inicio" className="mb-2 text-sm font-medium">
                Início
              </h3>
              {!validDate ? (
                <p className="text-sm text-destructive">Escolha um dia dentro do mês atual do contrato.</p>
              ) : availability.isPending ? (
                <Skeleton className="h-28 w-full" />
              ) : slots.length === 0 ? (
                <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Sem horários livres neste dia.</p>
              ) : (
                <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-labelledby="inicio">
                  {slots.map((s) => {
                    const iso = s.start.toISO()!;
                    return (
                      <button
                        key={iso}
                        type="button"
                        role="radio"
                        aria-checked={start === iso}
                        onClick={() => (setStart(iso), setConflicts(null), setError(null))}
                        className={cn('tabular min-h-11 rounded-md border text-sm font-medium transition-colors', start === iso ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
                      >
                        {s.start.toFormat('HH:mm')}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {busy.length ? (
              <div className="text-sm">
                <p className="mb-1 text-muted-foreground">Ocupado neste dia</p>
                <ul className="flex flex-col gap-1">
                  {busy.map((b) => (
                    <li key={`${b.startAt}-${b.endAt}`} className="tabular">
                      {local(b.startAt, tz).toFormat('HH:mm')}–{local(b.endAt, tz).toFormat('HH:mm')} · {b.mine ? `do residente${b.label ? ` (${b.label})` : ''}` : 'outra reserva'}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="flex flex-col gap-4">
            {!chosen ? (
              <p className="text-sm text-muted-foreground">Escolha o dia e o horário de início.</p>
            ) : maxDuration < MIN ? (
              <p role="alert" className="text-sm text-destructive">
                {available < MIN ? `Saldo insuficiente: o residente tem ${formatHours(Math.max(0, available))} disponíveis.` : 'Não há 1 hora livre a partir deste horário.'}
              </p>
            ) : (
              <>
                <Field label="Duração">
                  {(id) => (
                    <Select id={id} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                      {durations.map((m) => (
                        <option key={m} value={m}>
                          {formatHours(m)} · até {chosen.start.plus({ minutes: m }).toFormat('HH:mm')}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Nome (opcional)" hint="Aparece para o residente no workspace.">
                  {(id, d) => <Input id={id} value={label} maxLength={80} aria-describedby={d} placeholder="Ex.: Ensaio da peça" onChange={(e) => setLabel(e.target.value)} />}
                </Field>
                <Field label="Descrição (opcional)">{(id) => <Textarea id={id} rows={2} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />}</Field>
                <Checkbox label={`Repetir toda ${chosen.start.setLocale('pt-BR').toFormat('cccc')} até ${brDayMonth(maxDate)}`} checked={weekly} onChange={setWeekly} />
                <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
                  <strong className="text-foreground">
                    {chosen.start.toFormat('HH:mm')}–{chosen.start.plus({ minutes: duration }).toFormat('HH:mm')}
                    {weekly && weeks > 1 ? ` · ${weeks} semanas` : ''}
                  </strong>{' '}
                  · usa {formatHours(duration * weeks)} do saldo{weekly && duration * weeks > available ? ' (mais do que o disponível: algumas datas podem não caber)' : ''}.
                </p>
              </>
            )}
            {conflicts?.length ? (
              <div role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
                <p className="font-medium text-destructive">Algumas datas não estão livres:</p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {conflicts.slice(0, 6).map((c) => (
                    <li key={c.startAt}>
                      {local(c.startAt, tz).toFormat('dd/MM HH:mm')} — {c.reason === 'overlap' ? 'já reservado' : c.reason === 'blocked' ? 'sala bloqueada' : 'fora do horário da sala'}
                    </li>
                  ))}
                </ul>
                {weekly ? (
                  <Button className="mt-3" variant="outline" size="sm" loading={book.isPending} onClick={() => book.mutate('skip')}>
                    Reservar as outras datas
                  </Button>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </section>
        </div>
      )}
    </Dialog>
  );
}
