import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { formatRange, local } from '@coxia/ui/lib/format';
import { apiSend, type Occurrence, type Space } from '@/lib/api';
import { BookingEditDialog, type EditScope } from './booking-edit-form';

export interface BookingDialogState {
  occ: Occurrence;
  mode: 'edit' | 'cancel';
  /** Numa série, o que já vem marcado ao abrir a edição. */
  scope?: EditScope;
}

/** Editar e cancelar uma reserva já marcada (agenda e ficha do residente): a edição leva ao cancelamento. */
export function BookingDialogs({
  state,
  onChange,
  spaces,
  timezone,
}: {
  state: BookingDialogState | null;
  onChange: (s: BookingDialogState | null) => void;
  spaces: Space[];
  timezone: string;
}) {
  if (!state) return null;
  const close = () => onChange(null);
  if (state.mode === 'cancel') return <CancelDialog occ={state.occ} tz={timezone} onClose={close} />;
  return (
    <BookingEditDialog occ={state.occ} initialScope={state.scope} spaces={spaces} timezone={timezone} onClose={close} onCancelBooking={() => onChange({ occ: state.occ, mode: 'cancel' })} />
  );
}

function CancelDialog({ occ, tz, onClose }: { occ: Occurrence; tz: string; onClose: () => void }) {
  const qc = useQueryClient();
  const done = (msg: string) => {
    for (const key of ['bookings', 'overview', 'residents', 'resident', 'contracts', 'contract', 'contract-availability']) void qc.invalidateQueries({ queryKey: [key] });
    toast.success(msg);
    onClose();
  };
  const one = useMutation({
    mutationFn: (id: string) => apiSend(`/bookings/occurrences/${id}/cancel`, 'POST'),
    onSuccess: () => done('Reserva cancelada.'),
    onError: (e) => toast.error(e.message),
  });
  const series = useMutation({
    mutationFn: ({ o, wholeGroup }: { o: Occurrence; wholeGroup?: boolean }) =>
      apiSend(`/bookings/${o.bookingId}/cancel-series`, 'POST', { fromDate: local(o.startAt, tz).toISODate(), wholeGroup: !!wholeGroup }),
    onSuccess: (_d, v) => done(v.wholeGroup ? 'A reserva foi cancelada em todos os dias, desta data em diante.' : 'Esta e as próximas datas foram canceladas.'),
    onError: (e) => toast.error(e.message),
  });
  const isSeries = !!occ.booking.recurrenceRule;
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title="Cancelar reserva?"
      description={`${occ.space.name}, ${local(occ.startAt, tz).toFormat('dd/LL')}, ${formatRange(occ.startAt, occ.endAt, tz)}${occ.booking.title ? ` — ${occ.booking.title}` : ''}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Manter
          </Button>
          {isSeries && occ.booking.groupId ? (
            <Button variant="destructive" loading={series.isPending && series.variables?.wholeGroup} onClick={() => series.mutate({ o: occ, wholeGroup: true })}>
              Todos os dias, daqui em diante
            </Button>
          ) : null}
          {isSeries ? (
            <Button variant="destructive" loading={series.isPending && !series.variables?.wholeGroup} onClick={() => series.mutate({ o: occ })}>
              {occ.booking.groupId ? 'Este dia da semana em diante' : 'Esta e as próximas'}
            </Button>
          ) : null}
          <Button variant="destructive" loading={one.isPending} onClick={() => one.mutate(occ.id)}>
            {isSeries ? 'Só esta data' : 'Cancelar reserva'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        {isSeries ? 'Esta reserva faz parte de uma série semanal. Escolha o que cancelar.' : 'O horário fica livre para novas reservas.'}
      </p>
    </Dialog>
  );
}
