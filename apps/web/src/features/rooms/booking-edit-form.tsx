import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Field, Select } from '@coxia/ui/components/ui/field';
import { Input } from '@coxia/ui/components/ui/input';
import { centsToInput, formatPhone, formatRange, local, parseBRL, toZonedIso } from '@coxia/ui/lib/format';
import { cn } from '@coxia/ui/lib/utils';
import { ApiBodyError, apiSend, type Conflict, isBookable, type Occurrence, type Space } from '@/lib/api';
import {
  addMinutes,
  ConflictList,
  durationLabel,
  DURATIONS,
  endLabel,
  NO_PERSON,
  type Person,
  PERSON_REQUIRED,
  personComplete,
  PersonFields,
  personPayload,
  RateFields,
  ReminderOption,
} from './booking-form';

/** Reserva de residente segue as regras do workspace: só muda antes de começar e sem check-in. */
export const canEdit = (o: Occurrence) => !o.booking.contractId || (!o.checkedInAt && new Date(o.startAt) > new Date());

export type EditScope = 'one' | 'series';

interface BookingEditProps {
  occ: Occurrence;
  initialScope?: EditScope;
  spaces: Space[];
  timezone: string;
  onClose: () => void;
  onCancelBooking: () => void;
}

const describe = (occ: Occurrence, tz: string) =>
  `${occ.space.name}, ${local(occ.startAt, tz).toFormat('ccc dd/LL')}, ${formatRange(occ.startAt, occ.endAt, tz)}${occ.booking.title ? ` — ${occ.booking.title}` : ''}`;

/** Abre a edição; se a reserva não pode mais mudar, diz o motivo em vez de cair no cancelamento. */
export function BookingEditDialog(props: BookingEditProps) {
  return canEdit(props.occ) ? <BookingEditForm {...props} /> : <LockedBooking {...props} />;
}

function LockedBooking({ occ, timezone, onClose, onCancelBooking }: BookingEditProps) {
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Reserva de residente"
      description={describe(occ, timezone)}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button variant="ghost" className="text-destructive" onClick={onCancelBooking}>
            Cancelar reserva
          </Button>
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
        </div>
      }
    >
      <p className="text-sm">
        {occ.checkedInAt ? 'O check-in já foi feito' : 'Esta reserva já começou ou já passou'}, então o dia e o horário não mudam mais: as horas já saíram do saldo do contrato.
      </p>
      {occ.booking.recurrenceRule ? <p className="mt-2 text-sm text-muted-foreground">Para mudar as próximas datas da série, abra a próxima delas na agenda.</p> : null}
    </Dialog>
  );
}

/**
 * Editar reserva: dia, horário e sala (desta data ou, na série, desta em diante) e os dados da
 * reserva inteira (atividade, responsável, valores, lembrete). Só o que mudou vai para a api.
 */
function BookingEditForm({ occ, initialScope = 'one', spaces, timezone, onClose, onCancelBooking }: BookingEditProps) {
  const qc = useQueryClient();
  const { booking } = occ;
  const ofResident = !!booking.contractId;
  const isSeries = !!booking.recurrenceRule;
  const initial = {
    date: local(occ.startAt, timezone).toISODate()!,
    start: local(occ.startAt, timezone).toFormat('HH:mm'),
    duration: Math.round((new Date(occ.endAt).getTime() - new Date(occ.startAt).getTime()) / 60_000),
    title: booking.title ?? '',
    rate: booking.hourlyRateCents != null ? centsToInput(booking.hourlyRateCents) : '',
    periodRate: booking.periodRateCents != null ? centsToInput(booking.periodRateCents) : '',
    notifyHour: !!booking.notifyOneHourBefore,
  };
  // A série só muda daqui para a frente; uma data já alterada sozinha não a acompanha mais.
  const maySeries = isSeries && !occ.isException && new Date(occ.startAt) > new Date();

  const [scope, setScope] = useState<EditScope>(initialScope);
  const [spaceId, setSpaceId] = useState(occ.spaceId);
  const [date, setDate] = useState(initial.date);
  const [start, setStart] = useState(initial.start);
  const [duration, setDuration] = useState(initial.duration);
  const [title, setTitle] = useState(initial.title);
  /** null = mantém o responsável atual. */
  const [person, setPerson] = useState<Person | null>(null);
  const [rate, setRate] = useState(initial.rate);
  const [periodRate, setPeriodRate] = useState(initial.periodRate);
  const [notifyHour, setNotifyHour] = useState(initial.notifyHour);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wholeSeries = maySeries && scope === 'series';
  const end = addMinutes(start, duration);
  const timeChanged = start !== initial.start || duration !== initial.duration || (!wholeSeries && date !== initial.date);
  const moved = timeChanged || spaceId !== occ.spaceId;
  const rateCents = rate.trim() ? parseBRL(rate) : null;
  const periodCents = periodRate.trim() ? parseBRL(periodRate) : null;
  const details = {
    ...(title.trim() !== initial.title ? { title: title.trim() || null } : {}),
    ...(person ? personPayload(person) : {}),
    ...(rate !== initial.rate ? { hourlyRateCents: rateCents } : {}),
    ...(periodRate !== initial.periodRate ? { periodRateCents: periodCents } : {}),
    ...(notifyHour !== initial.notifyHour ? { notifyOneHourBefore: notifyHour } : {}),
  };
  const detailsChanged = Object.keys(details).length > 0;
  const options = spaces.filter((s) => isBookable(s) || s.id === occ.spaceId);
  const durations = DURATIONS.includes(initial.duration) ? DURATIONS : [...DURATIONS, initial.duration].sort((a, b) => a - b);

  const save = useMutation({
    mutationFn: async (onConflict: 'fail' | 'skip') => {
      const common = { ...(spaceId !== occ.spaceId ? { spaceId } : {}), ...(detailsChanged ? { details } : {}) };
      if (wholeSeries && moved) {
        return apiSend<{ updated: number; skipped: Conflict[] }>(`/bookings/${occ.bookingId}/series`, 'PATCH', {
          ...common,
          localStartTime: start,
          localEndTime: end,
          fromDate: initial.date,
          onConflict,
        });
      }
      await apiSend(`/bookings/occurrences/${occ.id}`, 'PATCH', {
        ...common,
        ...(timeChanged ? { startAt: toZonedIso(date, start, timezone), endAt: toZonedIso(date, end!, timezone) } : {}),
      });
      return null;
    },
    onSuccess: (series) => {
      for (const key of ['bookings', 'overview', 'contacts', 'residents', 'resident', 'contracts', 'contract', 'contract-availability']) void qc.invalidateQueries({ queryKey: [key] });
      toast.success(
        series ? `${series.updated} data(s) alterada(s)${series.skipped.length ? `; ${series.skipped.length} ficaram como estavam, por conflito` : ''}.` : 'Reserva atualizada.',
      );
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiBodyError && err.body.details?.conflicts?.length) {
        setConflicts(err.body.details.conflicts);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
      }
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setConflicts(null);
    if (timeChanged && (!date || !start)) return setError('Informe a data e o horário.');
    if ((timeChanged || (wholeSeries && moved)) && !end) return setError('A reserva precisa terminar no mesmo dia: diminua a duração ou comece mais cedo.');
    if (person && !personComplete(person)) return setError(PERSON_REQUIRED);
    if (rate.trim() && !rateCents) return setError('Valor da hora inválido. Use, por exemplo, 80,00.');
    if (periodRate.trim() && !periodCents) return setError('Valor do período inválido. Use, por exemplo, 300,00.');
    save.mutate('fail');
  }

  // Outro horário, outra checagem: o aviso de conflito antigo não vale mais.
  const change =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setConflicts(null);
      setError(null);
    };

  const scopeLabel = ofResident ? 'Mudar horário de' : 'Mudar horário e sala de';
  const formId = 'booking-edit-form';
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      size={ofResident ? 'default' : 'wide'}
      title="Editar reserva"
      description={describe(occ, timezone)}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Button variant="ghost" className="text-destructive" onClick={onCancelBooking}>
            Cancelar reserva
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={onClose}>
              Fechar
            </Button>
            {wholeSeries && conflicts?.length ? (
              <Button variant="secondary" loading={save.isPending} onClick={() => save.mutate('skip')}>
                Alterar só as datas livres
              </Button>
            ) : null}
            <Button type="submit" form={formId} disabled={!moved && !detailsChanged} loading={save.isPending}>
              Salvar
            </Button>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className={cn('grid gap-x-8 gap-y-5', !ofResident && 'lg:grid-cols-2')} noValidate>
        <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2">
          {maySeries ? (
            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-sm font-medium">{scopeLabel}</legend>
              <div role="radiogroup" aria-label={scopeLabel} className="grid grid-cols-2 gap-1 rounded-md border bg-card p-1">
                {(
                  [
                    ['one', 'Só esta data'],
                    ['series', 'Esta e as próximas'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={scope === value}
                    onClick={() => change(setScope)(value)}
                    className={cn('min-h-11 rounded-sm text-sm font-medium text-muted-foreground', scope === value && 'bg-primary text-primary-foreground')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {wholeSeries ? (
            <p className="text-sm text-muted-foreground sm:col-span-2">
              O dia da semana continua o mesmo; para trocá-lo, cancele a série e crie outra. Datas que você já alterou sozinhas não mudam.
              {booking.groupId ? ' Os dias desta reserva com outro horário também não.' : ''}
            </p>
          ) : (
            <Field label="Data" className="sm:col-span-2">
              {(id) => <Input id={id} type="date" value={date} onChange={(e) => change(setDate)(e.target.value)} required />}
            </Field>
          )}
          <Field label="Horário">{(id) => <Input id={id} type="time" step={900} value={start} onChange={(e) => change(setStart)(e.target.value)} required />}</Field>
          <Field label="Duração" hint={end ? `Termina às ${endLabel(end)}` : 'Passa da meia-noite'}>
            {(id, describedBy) => (
              <Select id={id} value={String(duration)} aria-describedby={describedBy} onChange={(e) => change(setDuration)(Number(e.target.value))}>
                {durations.map((m) => (
                  <option key={m} value={m}>
                    {durationLabel(m)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {ofResident ? (
            <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground sm:col-span-2">
              Reserva de residente: usa o saldo de horas do contrato e muda dentro do mês atual, em horas cheias ou meias (mínimo 1h). Sala e responsável vêm do contrato. O
              residente recebe o convite atualizado{wholeSeries ? ' de cada data' : ''} por e-mail.
            </p>
          ) : (
            <Field label="Sala" className="sm:col-span-2">
              {(id) => (
                <Select id={id} value={spaceId} onChange={(e) => change(setSpaceId)(e.target.value)} required>
                  {options.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </div>

        {ofResident ? null : (
          <div className="flex min-w-0 flex-col gap-4">
            {isSeries ? <p className="text-sm text-muted-foreground">Atividade, responsável, valores e lembrete valem para todas as datas da série.</p> : null}
            <Field label="Atividade">
              {(id) => <Input id={id} value={title} maxLength={120} placeholder="Ex.: Ensaio" onChange={(e) => setTitle(e.target.value)} />}
            </Field>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">Responsável</legend>
              {person ? (
                <>
                  <PersonFields value={person} onChange={setPerson} />
                  <button type="button" className="min-h-11 self-start text-sm font-medium text-primary underline-offset-4 hover:underline" onClick={() => setPerson(null)}>
                    Manter o atual
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{booking.responsibleName ?? 'Sem responsável'}</p>
                    {booking.responsiblePhone ? <p className="tabular text-sm text-muted-foreground">{formatPhone(booking.responsiblePhone)}</p> : null}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setPerson(NO_PERSON)}>
                    {booking.responsibleName ? 'Trocar' : 'Escolher'}
                  </Button>
                </div>
              )}
            </fieldset>
            <RateFields space={spaces.find((s) => s.id === spaceId)} rate={rate} periodRate={periodRate} onRate={setRate} onPeriodRate={setPeriodRate} />
            <ReminderOption checked={notifyHour} onChange={setNotifyHour} />
          </div>
        )}
      </form>

      {conflicts?.length ? <ConflictList conflicts={conflicts} timezone={timezone} /> : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
