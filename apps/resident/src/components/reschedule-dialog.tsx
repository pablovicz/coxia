import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Field, Select } from '@coxia/ui/components/ui/field';
import { Input, Skeleton } from '@coxia/ui/components/ui/input';
import { formatRange, local } from '@coxia/ui/lib/format';
import { MIN, slotsOf, STEP } from '@coxia/ui/lib/slots';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ApiBodyError, api, apiSend, type Availability, brDayMonth, hours, type Occurrence } from '@/lib/api';
import { useAuth, useTimezone } from '@/providers/auth';
import { SlotPicker } from './slot-picker';

/**
 * Mudar o dia, o horário ou a duração de uma reserva minha. O horário atual conta como livre e as
 * horas atuais voltam para a conta do saldo. Numa série, muda só esta data.
 */
export function RescheduleDialog({ occurrence: o, onBack, onClose }: { occurrence: Occurrence; onBack: () => void; onClose: () => void }) {
  const tz = useTimezone();
  const qc = useQueryClient();
  const { me } = useAuth();
  const contract = me?.contracts.find((c) => c.id === o.contractId);
  const cycle = contract?.balance?.open[0] ?? null;
  const current = local(o.startAt, tz);
  const [date, setDate] = useState(current.toISODate()!);
  const [start, setStart] = useState<string | null>(current.toISO());
  const [wanted, setWanted] = useState(o.minutes);
  const [error, setError] = useState<string | null>(null);

  const validDate = !!cycle && date >= cycle.bookableFrom && date <= cycle.bookableUntil;
  const availability = useQuery({
    queryKey: ['availability', o.contractId, date, o.id],
    queryFn: () => api<Availability>(`/me/contracts/${o.contractId}/availability?from=${date}&to=${date}&except=${o.id}`),
    enabled: validDate,
  });
  const free = availability.data?.days[0]?.free;
  const slots = useMemo(() => slotsOf(free ?? [], tz, DateTime.now().setZone(tz)), [free, tz]);
  const chosen = slots.find((s) => s.start.toISO() === start) ?? null;

  // As horas desta reserva já estão comprometidas: mantê-las nunca depende do saldo.
  const affordable = o.minutes + Math.max(0, contract?.balance?.current.availableMinutes ?? 0);
  const maxDuration = chosen ? Math.min(Math.floor(chosen.freeUntil.diff(chosen.start, 'minutes').minutes / STEP) * STEP, Math.floor(affordable / STEP) * STEP, 12 * 60) : 0;
  const durations = Array.from({ length: Math.max(0, (maxDuration - MIN) / STEP + 1) }, (_, i) => MIN + i * STEP);
  const duration = Math.max(MIN, Math.min(wanted, maxDuration));
  const changed = !!chosen && (chosen.start.toMillis() !== current.toMillis() || duration !== o.minutes);
  const diff = duration - o.minutes;

  const save = useMutation({
    mutationFn: () =>
      apiSend(`/me/bookings/occurrences/${o.id}`, 'PATCH', {
        startAt: chosen!.start.toISO({ suppressMilliseconds: true }),
        endAt: chosen!.start.plus({ minutes: duration }).toISO({ suppressMilliseconds: true }),
      }),
    onSuccess: () => {
      toast.success('Reserva alterada. O convite atualizado vai para o seu e-mail.');
      void qc.invalidateQueries();
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiBodyError && err.status === 409) {
        setError('Esse horário acabou de ser ocupado. Escolha outro.');
        void qc.invalidateQueries({ queryKey: ['availability'] });
        return;
      }
      setError(err instanceof ApiBodyError ? err.message : 'Não foi possível alterar agora.');
    },
  });

  return (
    <Dialog
      open
      size="wide"
      onOpenChange={(v) => !v && onClose()}
      title="Mudar dia ou horário"
      description={`${o.label ? `${o.label} · ` : ''}marcada para ${current.toFormat('cccc, dd/MM')} · ${formatRange(o.startAt, o.endAt, tz)} · ${o.space.name}`}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="outline" onClick={onBack}>
            Voltar
          </Button>
          <Button disabled={!changed || maxDuration < MIN} loading={save.isPending} onClick={() => (setError(null), save.mutate())}>
            Salvar
          </Button>
        </div>
      }
    >
      {!cycle ? (
        <p className="text-sm text-muted-foreground">A agenda deste contrato não está aberta agora.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="flex flex-col gap-4">
            <Field label="Dia" hint={`De ${brDayMonth(cycle.bookableFrom)} a ${brDayMonth(cycle.bookableUntil)}`}>
              {(id, d) => (
                <Input
                  id={id}
                  type="date"
                  value={date}
                  min={cycle.bookableFrom}
                  max={cycle.bookableUntil}
                  aria-describedby={d}
                  onChange={(e) => {
                    setDate(e.target.value);
                    // Mantém a hora escolhida, se estiver livre no dia novo.
                    const time = start ? DateTime.fromISO(start, { zone: tz }).toFormat('HH:mm') : null;
                    setStart(time && e.target.value ? DateTime.fromISO(`${e.target.value}T${time}`, { zone: tz }).toISO() : null);
                    setError(null);
                  }}
                />
              )}
            </Field>
            <div>
              <h3 className="mb-2 text-sm font-medium">Início</h3>
              {!validDate ? (
                <p className="text-sm text-destructive">Escolha um dia dentro da agenda aberta.</p>
              ) : availability.isPending ? (
                <Skeleton className="h-28 w-full" />
              ) : availability.isError ? (
                <p role="alert" className="text-sm text-destructive">
                  Não foi possível carregar os horários.
                </p>
              ) : (
                <SlotPicker slots={slots} value={start} onPick={(iso) => (setStart(iso), setError(null))} />
              )}
            </div>
          </section>

          <section className="flex flex-col gap-4">
            {!chosen ? (
              <p className="text-sm text-muted-foreground">Escolha o horário de início.</p>
            ) : (
              <>
                <Field label="Duração">
                  {(id) => (
                    <Select id={id} value={duration} onChange={(e) => setWanted(Number(e.target.value))}>
                      {durations.map((m) => (
                        <option key={m} value={m}>
                          {hours(m)} · até {chosen.start.plus({ minutes: m }).toFormat('HH:mm')}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">
                  <strong className="text-foreground">
                    {chosen.start.toFormat('dd/MM')} · {chosen.start.toFormat('HH:mm')}–{chosen.start.plus({ minutes: duration }).toFormat('HH:mm')}
                  </strong>{' '}
                  · {diff === 0 ? 'usa as mesmas horas do saldo' : diff > 0 ? `usa mais ${hours(diff)} do saldo` : `${hours(-diff)} voltam para o saldo`}.
                  {o.recurring ? ' Muda só esta data; as outras da série ficam como estão.' : ''}
                </p>
              </>
            )}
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
