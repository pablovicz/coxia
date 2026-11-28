import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Field } from '@coxia/ui/components/ui/field';
import { Input, Textarea } from '@coxia/ui/components/ui/input';
import { apiSend, type HouseEvent } from '@/lib/api';

/** Cadastro e edição do evento: nome, datas (fim opcional), horários e descrição (aparece no site). */
export function EventForm({ event, onClose }: { event: HouseEvent | null; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(event?.name ?? '');
  const [startsOn, setStartsOn] = useState(event?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(event && event.endsOn !== event.startsOn ? event.endsOn : '');
  const [startTime, setStartTime] = useState(event?.startTime ?? '');
  const [endTime, setEndTime] = useState(event?.endTime ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        startsOn,
        endsOn: endsOn || null,
        startTime: startTime || null,
        endTime: endTime || null,
        description: description.trim() || null,
      };
      return event ? apiSend<HouseEvent>(`/house-events/${event.id}`, 'PATCH', body) : apiSend<HouseEvent>('/house-events', 'POST', body);
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['house-events'] });
      qc.invalidateQueries({ queryKey: ['incomes'] });
      toast.success(event ? 'Evento atualizado.' : 'Evento cadastrado. Agora inclua os feirantes.');
      onClose();
      if (!event) navigate(`/eventos/${saved.id}`);
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Não foi possível salvar o evento.'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNameError(null);
    if (!name.trim()) return setNameError('Dê um nome ao evento.');
    if (!startsOn) return setError('Informe a data do evento.');
    if (endsOn && endsOn < startsOn) return setError('O fim do evento não pode ser antes do início.');
    if (startTime && endTime && endsOn === '' && endTime <= startTime) return setError('O horário de fim deve ser depois do início.');
    save.mutate();
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={event ? 'Editar evento' : 'Novo evento'}
      description="Feira ou ocupação da casa. Nome, data e descrição aparecem na página do QR code."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="event-form" loading={save.isPending}>
            {event ? 'Salvar' : 'Cadastrar evento'}
          </Button>
        </>
      }
    >
      <form id="event-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="Nome" error={nameError} className="sm:col-span-2">
          {(id, describedBy) => <Input id={id} aria-describedby={describedBy} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Feira de Natal" />}
        </Field>
        <Field label="Data">
          {(id) => <Input id={id} type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />}
        </Field>
        <Field label="Até (opcional)" hint="Para eventos de mais de um dia.">
          {(id, describedBy) => <Input id={id} type="date" aria-describedby={describedBy} value={endsOn} min={startsOn || undefined} onChange={(e) => setEndsOn(e.target.value)} />}
        </Field>
        <Field label="Começa às (opcional)">
          {(id) => <Input id={id} type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />}
        </Field>
        <Field label="Termina às (opcional)">
          {(id) => <Input id={id} type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />}
        </Field>
        <Field label="Descrição (opcional)" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
