import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Coffee, Pencil, Plus, QrCode, Star, Store, Trash2, Users } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { EmptyState, PageHeader } from '@coxia/ui/components/empty-state';
import { Badge } from '@coxia/ui/components/ui/badge';
import { Button } from '@coxia/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, MetricCard } from '@coxia/ui/components/ui/card';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Field } from '@coxia/ui/components/ui/field';
import { Input, Skeleton } from '@coxia/ui/components/ui/input';
import { centsToInput, formatBRL, local, parseBRL, todayIn } from '@coxia/ui/lib/format';
import { cn } from '@coxia/ui/lib/utils';
import { api, ApiError, apiSend, canBook, canManage, type HouseEvent, type HouseEventCheckin, type HouseEventVendor } from '@/lib/api';
import { incomeStatus, ReceiveDialog } from '@/features/finance/incomes';
import { useAuth } from '@/providers/auth-provider';
import { EventForm } from './event-form';
import { EventQrDialog } from './event-qr-dialog';
import { eventPhase, eventWhen, formatRating, PHASE, vendorLabel } from './event-utils';
import { VendorDialog } from './vendor-dialog';

function useEventMutation<V>(fn: (v: V) => Promise<unknown>, success: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['house-events'] });
      qc.invalidateQueries({ queryKey: ['incomes'] });
      qc.invalidateQueries({ queryKey: ['finance'] });
      toast.success(success);
      after?.();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'),
  });
}

export function EventDetailPage() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const navigate = useNavigate();
  const tz = session?.organization.timezone ?? 'America/Sao_Paulo';
  const today = todayIn(tz);
  const role = session?.user.role;
  const admin = canManage(role);
  const staff = canBook(role);
  const event = useQuery({ queryKey: ['house-events', id], queryFn: () => api<HouseEvent>(`/house-events/${id}`) });
  const [editing, setEditing] = useState(false);
  const [qr, setQr] = useState(false);
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null);

  const cancel = useEventMutation(() => apiSend(`/house-events/${id}/cancel`, 'POST'), 'Evento cancelado. As taxas ainda não pagas foram canceladas.', () => setConfirm(null));
  const remove = useEventMutation(() => apiSend(`/house-events/${id}`, 'DELETE'), 'Evento excluído.', () => navigate('/eventos'));

  if (event.isPending) {
    return (
      <div className="grid gap-3" aria-busy="true" aria-label="Carregando evento">
        <Skeleton className="h-24" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (event.isError) {
    const notFound = event.error instanceof ApiError && event.error.status === 404;
    return (
      <>
        <BackLink />
        <p role="alert" className="text-sm text-destructive">
          {notFound ? 'Evento não encontrado.' : 'Não foi possível carregar o evento.'}
        </p>
      </>
    );
  }

  const e = event.data;
  const phase = eventPhase(e, today);
  const cancelled = e.status === 'cancelled';
  const paid = e.vendors.filter((v) => v.income?.status === 'received').length;
  const charged = e.vendors.filter((v) => v.income && v.income.status !== 'cancelled').length;
  const hasReceived = paid > 0 || !!e.cafeSalesCents;

  return (
    <>
      <BackLink />
      <PageHeader
        eyebrow={eventWhen(e)}
        title={e.name}
        description={e.description ?? 'Feirantes, café e público do evento.'}
        action={
          <div className="flex flex-wrap gap-2">
            {!cancelled ? (
              <Button variant="outline" onClick={() => setQr(true)}>
                <QrCode aria-hidden /> QR code
              </Button>
            ) : null}
            {admin ? (
              <>
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Editar
                </Button>
                {!cancelled ? (
                  <Button variant="outline" onClick={() => setConfirm('cancel')}>
                    Cancelar evento
                  </Button>
                ) : null}
                {!hasReceived ? (
                  <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setConfirm('delete')}>
                    <Trash2 aria-hidden /> Excluir
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        }
      />
      <div className="-mt-3 mb-5 flex flex-wrap gap-2">
        <Badge variant={PHASE[phase].variant}>{PHASE[phase].label}</Badge>
      </div>

      <section aria-label="Resumo do evento" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard highlight compact title="Recebido" value={formatBRL(e.totals.receivedCents)} caption={`Taxas ${formatBRL(e.totals.feesReceivedCents)} · café ${formatBRL(e.totals.cafeCents)}`} />
        <MetricCard title="Feirantes" value={String(e.vendors.length)} caption={charged ? `${paid} de ${charged} taxas pagas` : 'Nenhuma taxa cobrada'} />
        <MetricCard title="Público" value={e.audienceCount !== null ? e.audienceCount.toLocaleString('pt-BR') : '—'} caption={`${e.ratings.count} check-in${e.ratings.count === 1 ? '' : 's'} pelo QR`} />
        <MetricCard title="Avaliação" value={e.ratings.average !== null ? formatRating(e.ratings.average) : '—'} caption={e.ratings.count ? `de 5, com ${e.ratings.count} nota${e.ratings.count === 1 ? '' : 's'}` : 'Sem notas ainda'} />
      </section>

      <div className="grid gap-6">
        <VendorsCard event={e} tz={tz} today={today} canEdit={admin && !cancelled} canReceive={admin} />
        <div className="grid gap-6 lg:grid-cols-2">
          <CafeCard event={e} canEdit={admin} />
          <AudienceCard event={e} canEdit={staff} />
        </div>
        <RatingsCard event={e} tz={tz} />
      </div>

      {editing ? <EventForm event={e} onClose={() => setEditing(false)} /> : null}
      {qr ? <EventQrDialog event={e} onClose={() => setQr(false)} /> : null}
      {confirm === 'cancel' ? (
        <ConfirmDialog
          title="Cancelar este evento?"
          description="As taxas ainda não pagas são canceladas no financeiro. O que já foi recebido (taxas e café) continua lá. O QR code para de aceitar check-ins."
          confirm="Cancelar evento"
          pending={cancel.isPending}
          onConfirm={() => cancel.mutate(undefined)}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {confirm === 'delete' ? (
        <ConfirmDialog
          title="Excluir este evento?"
          description="O evento, os feirantes vinculados e os check-ins somem, e as taxas previstas saem do financeiro. Os contatos dos feirantes continuam."
          confirm="Excluir evento"
          destructive
          pending={remove.isPending}
          onConfirm={() => remove.mutate(undefined)}
          onClose={() => setConfirm(null)}
        />
      ) : null}
    </>
  );
}

function BackLink() {
  return (
    <Link to="/eventos" className="mb-2 inline-flex min-h-11 items-center gap-1 rounded-md text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft size={18} aria-hidden /> Eventos
    </Link>
  );
}

function VendorsCard({ event: e, tz, today, canEdit, canReceive }: { event: HouseEvent; tz: string; today: string; canEdit: boolean; canReceive: boolean }) {
  const [editing, setEditing] = useState<HouseEventVendor | 'new' | null>(null);
  const [receiving, setReceiving] = useState<HouseEventVendor | null>(null);
  const [removing, setRemoving] = useState<HouseEventVendor | null>(null);
  const remove = useEventMutation((v: HouseEventVendor) => apiSend(`/house-events/${e.id}/vendors/${v.id}`, 'DELETE'), 'Feirante retirado do evento.', () => setRemoving(null));

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Feirantes</CardTitle>
          <CardDescription>
            {e.vendors.length
              ? `${formatBRL(e.totals.feesReceivedCents)} recebidos de ${formatBRL(e.totals.feesExpectedCents)} em taxas`
              : 'Quem expõe no evento e quanto paga. A taxa entra no financeiro como prevista.'}
          </CardDescription>
        </div>
        {canEdit ? (
          <Button size="sm" onClick={() => setEditing('new')}>
            <Plus aria-hidden /> Incluir feirante
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {e.vendors.length === 0 ? (
          <EmptyState icon={Store} title="Nenhum feirante ainda">
            Inclua um contato existente ou cadastre um novo feirante com nome e WhatsApp.
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {e.vendors.map((v) => {
              const status = v.income ? incomeStatus(v.income, today) : null;
              const amount = v.income?.status === 'received' ? (v.income.receivedAmountCents ?? v.income.amountCents) : v.feeCents;
              return (
                <li key={v.id} className={cn('flex min-h-16 flex-wrap items-center gap-3 py-3', v.income?.status === 'cancelled' && 'opacity-70')}>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate font-medium">{vendorLabel(v)}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {[v.publicName ? v.contact.name : null, v.description].filter(Boolean).join(' · ') || 'Sem descrição'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular font-semibold">{v.feeCents || v.income?.status === 'received' ? formatBRL(amount) : 'Sem taxa'}</span>
                    {status ? (
                      <Badge variant={status.variant}>
                        {status.label}
                        {v.income?.status === 'received' && v.income.receivedOn ? ` ${local(v.income.receivedOn, tz).toFormat('dd/LL')}` : ''}
                      </Badge>
                    ) : null}
                  </div>
                  {canReceive || canEdit ? (
                    <div className="ml-auto flex shrink-0 gap-1">
                      {canReceive && v.income?.status === 'expected' ? (
                        <Button variant="outline" size="sm" onClick={() => setReceiving(v)}>
                          Recebi
                        </Button>
                      ) : null}
                      {canEdit ? (
                        <Button variant="ghost" size="sm" onClick={() => setEditing(v)} aria-label={`Editar ${vendorLabel(v)}`}>
                          Editar
                        </Button>
                      ) : null}
                      {canEdit && v.income?.status !== 'received' ? (
                        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setRemoving(v)} aria-label={`Retirar ${vendorLabel(v)}`}>
                          Retirar
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
      {editing ? (
        <VendorDialog eventId={e.id} vendor={editing === 'new' ? null : editing} takenContactIds={e.vendors.map((v) => v.contact.id)} onClose={() => setEditing(null)} />
      ) : null}
      {receiving?.income ? (
        <ReceiveDialog
          income={{ id: receiving.income.id, amountCents: receiving.income.amountCents, description: `Taxa · ${vendorLabel(receiving)}` }}
          tz={tz}
          onClose={() => setReceiving(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Retirar ${vendorLabel(removing)} do evento?`}
          description={removing.income?.status === 'expected' ? 'A taxa prevista é cancelada no financeiro. O contato continua cadastrado.' : 'O contato continua cadastrado.'}
          confirm="Retirar"
          destructive
          pending={remove.isPending}
          onConfirm={() => remove.mutate(removing)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </Card>
  );
}

/** Total vendido no café da Caju no evento: uma entrada recebida no financeiro. */
function CafeCard({ event: e, canEdit }: { event: HouseEvent; canEdit: boolean }) {
  const [value, setValue] = useState(e.cafeSalesCents ? centsToInput(e.cafeSalesCents) : '');
  const [error, setError] = useState<string | null>(null);
  const save = useEventMutation((cents: number | null) => apiSend(`/house-events/${e.id}/cafe-sales`, 'PUT', { cents }), 'Vendas do café salvas.');
  function submit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    const cents = value.trim() ? parseBRL(value) : null;
    if (value.trim() && (cents === null || cents < 0)) return setError('Valor inválido. Use, por exemplo, 870,50.');
    save.mutate(cents || null);
  }
  return (
    <SideCard icon={<Coffee size={18} aria-hidden />} title="Café da Caju" description="Total vendido no café durante o evento. Entra no financeiro como recebido.">
      {canEdit ? (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate>
          <Field label="Total vendido (R$)" error={error} className="min-w-40 flex-1">
            {(id, describedBy) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" className="tabular" value={value} onChange={(x) => setValue(x.target.value)} placeholder="0,00" />}
          </Field>
          <Button type="submit" variant="outline" loading={save.isPending}>
            Salvar
          </Button>
        </form>
      ) : (
        <p className="tabular text-2xl font-semibold">{e.cafeSalesCents ? formatBRL(e.cafeSalesCents) : '—'}</p>
      )}
    </SideCard>
  );
}

/** Público informado pela equipe (histórico); os check-ins do QR aparecem ao lado. */
function AudienceCard({ event: e, canEdit }: { event: HouseEvent; canEdit: boolean }) {
  const [value, setValue] = useState(e.audienceCount !== null ? String(e.audienceCount) : '');
  const [error, setError] = useState<string | null>(null);
  const save = useEventMutation((count: number | null) => apiSend(`/house-events/${e.id}/audience`, 'PUT', { count }), 'Público salvo.');
  function submit(ev: FormEvent) {
    ev.preventDefault();
    setError(null);
    const n = value.trim() ? Number(value.trim()) : null;
    if (n !== null && (!Number.isInteger(n) || n < 0)) return setError('Informe um número inteiro de pessoas.');
    save.mutate(n);
  }
  const hint = `${e.ratings.count} pessoa${e.ratings.count === 1 ? '' : 's'} fizeram check-in pelo QR code.`;
  return (
    <SideCard icon={<Users size={18} aria-hidden />} title="Público" description="Quantas pessoas vieram, para o histórico da casa.">
      {canEdit ? (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate>
          <Field label="Pessoas" error={error} hint={hint} className="min-w-40 flex-1">
            {(id, describedBy) => <Input id={id} aria-describedby={describedBy} inputMode="numeric" className="tabular" value={value} onChange={(x) => setValue(x.target.value.replace(/\D/g, ''))} placeholder="0" />}
          </Field>
          <Button type="submit" variant="outline" loading={save.isPending} className="mb-6">
            Salvar
          </Button>
        </form>
      ) : (
        <>
          <p className="tabular text-2xl font-semibold">{e.audienceCount !== null ? e.audienceCount.toLocaleString('pt-BR') : '—'}</p>
          <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
        </>
      )}
    </SideCard>
  );
}

function SideCard({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon} {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Notas (1 a 5) e comentários deixados no check-in pelo QR code. */
function RatingsCard({ event: e, tz }: { event: HouseEvent; tz: string }) {
  const checkins = useQuery({ queryKey: ['house-events', e.id, 'check-ins'], queryFn: () => api<HouseEventCheckin[]>(`/house-events/${e.id}/check-ins`) });
  const max = Math.max(1, ...e.ratings.distribution);
  const rows = checkins.data ?? [];
  const comments = rows.filter((r) => r.comment);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Star size={18} aria-hidden /> Avaliações do público
        </CardTitle>
        <CardDescription>Quem escaneou o QR code, confirmou presença e deu uma nota ao evento.</CardDescription>
      </CardHeader>
      <CardContent>
        {e.ratings.count === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum check-in ainda. Imprima o QR code e deixe na casa durante o evento.</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
            <div>
              <p className="tabular text-[40px] font-semibold leading-none">{formatRating(e.ratings.average ?? 0)}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                média de {e.ratings.count} nota{e.ratings.count === 1 ? '' : 's'}
              </p>
              <dl className="mt-4 grid gap-1.5">
                {[5, 4, 3, 2, 1].map((n) => {
                  const count = e.ratings.distribution[n - 1] ?? 0;
                  return (
                    <div key={n} className="grid grid-cols-[2.5rem_1fr_2rem] items-center gap-2 text-sm">
                      <dt className="tabular text-muted-foreground">{n} ★</dt>
                      <dd className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${(count / max) * 100}%` }} />
                      </dd>
                      <dd className="tabular text-right">{count}</dd>
                    </div>
                  );
                })}
              </dl>
            </div>
            <div className="min-w-0">
              <h4 className="mb-2 text-sm font-semibold">Comentários</h4>
              {checkins.isPending ? (
                <Skeleton className="h-24" />
              ) : comments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Ninguém deixou comentário ainda.</p>
              ) : (
                <ul className="grid max-h-[28rem] gap-3 overflow-auto">
                  {comments.map((c) => (
                    <li key={c.id} className="rounded-md border p-3">
                      <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="font-medium">{c.name ?? 'Anônimo'}</span>
                        <span className="text-muted-foreground">
                          <span aria-label={`Nota ${c.rating} de 5`}>{'★'.repeat(c.rating)}</span> · {local(c.createdAt, tz).toFormat("dd/LL 'às' HH:mm")}
                        </span>
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm">{c.comment}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ConfirmDialog({
  title,
  description,
  confirm,
  destructive,
  pending,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirm: string;
  destructive?: boolean;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
          <Button variant={destructive ? 'destructive' : 'primary'} loading={pending} onClick={onConfirm}>
            {confirm}
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
  );
}
