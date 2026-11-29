import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, Star, Store, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { EmptyState, PageHeader } from '@coxia/ui/components/empty-state';
import { Badge } from '@coxia/ui/components/ui/badge';
import { Button } from '@coxia/ui/components/ui/button';
import { Card } from '@coxia/ui/components/ui/card';
import { Skeleton } from '@coxia/ui/components/ui/input';
import { formatBRL, formatDueDate, todayIn } from '@coxia/ui/lib/format';
import { cn } from '@coxia/ui/lib/utils';
import { api, canManage, type HouseEventSummary } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import { EventForm } from './event-form';
import { eventPhase, eventWhen, formatRating, PHASE } from './event-utils';

/** Eventos da casa por ano: feirantes, público, avaliação e quanto entrou (taxas + café). */
export function EventsPage() {
  const { session } = useAuth();
  const admin = canManage(session?.user.role);
  const tz = session?.organization.timezone ?? 'America/Sao_Paulo';
  const today = todayIn(tz);
  const [params, setParams] = useSearchParams();
  const year = Number(params.get('ano')) || Number(today.slice(0, 4));
  const setYear = (y: number) => setParams((p) => (p.set('ano', String(y)), p), { replace: true });
  const [creating, setCreating] = useState(false);
  const events = useQuery({ queryKey: ['house-events', 'list', year], queryFn: () => api<HouseEventSummary[]>(`/house-events?year=${year}`) });

  const list = events.data ?? [];
  const received = list.reduce((s, e) => s + e.totals.receivedCents, 0);

  return (
    <>
      <PageHeader
        eyebrow="Feiras e ocupações"
        title="Eventos."
        description="Feirantes e taxas por evento, vendas do café e o check-in do público pelo QR code."
        action={
          admin ? (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> Novo evento
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1" role="group" aria-label="Ano">
          <Button variant="ghost" size="icon" onClick={() => setYear(year - 1)} aria-label={`Ano anterior (${year - 1})`}>
            <ChevronLeft aria-hidden />
          </Button>
          <span className="tabular min-w-14 text-center font-semibold">{year}</span>
          <Button variant="ghost" size="icon" onClick={() => setYear(year + 1)} aria-label={`Próximo ano (${year + 1})`}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {list.length ? (
          <p className="text-sm text-muted-foreground">
            {list.length} {list.length === 1 ? 'evento' : 'eventos'} · <span className="tabular font-medium text-foreground">{formatBRL(received)}</span> recebidos
          </p>
        ) : null}
      </div>

      {events.isPending ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true" aria-label="Carregando eventos">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : events.isError ? (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar os eventos.
        </p>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Store}
          title={`Nenhum evento em ${year}`}
          action={
            admin ? (
              <Button onClick={() => setCreating(true)}>
                <Plus aria-hidden /> Novo evento
              </Button>
            ) : null
          }
        >
          Cadastre a feira, inclua os feirantes com a taxa de cada um e gere o QR code de check-in do público.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {list.map((e) => (
            <li key={e.id}>
              <EventCard event={e} today={today} />
            </li>
          ))}
        </ul>
      )}

      {creating ? <EventForm event={null} onClose={() => setCreating(false)} /> : null}
    </>
  );
}

function EventCard({ event: e, today }: { event: HouseEventSummary; today: string }) {
  const phase = eventPhase(e, today);
  const due = formatDueDate(e.startsOn);
  return (
    <Card className={cn('h-full transition-colors hover:border-foreground/30', phase === 'cancelled' && 'opacity-70')}>
      <Link to={`/eventos/${e.id}`} className="flex h-full gap-4 p-5">
        <div className="grid w-14 shrink-0 place-items-center self-start rounded-md bg-secondary py-1.5 text-center leading-tight text-secondary-foreground">
          <span className="text-[11px] uppercase">{due.month}</span>
          <span className="tabular text-xl font-semibold">{due.day}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate font-semibold">{e.name}</h2>
              <p className="text-sm text-muted-foreground first-letter:uppercase">{eventWhen(e)}</p>
            </div>
            <Badge variant={PHASE[phase].variant}>{PHASE[phase].label}</Badge>
          </div>
          <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Store size={14} aria-hidden /> {e.vendorCount} {e.vendorCount === 1 ? 'feirante' : 'feirantes'}
            </span>
            {e.audienceCount !== null ? (
              <span className="inline-flex items-center gap-1.5">
                <Users size={14} aria-hidden /> {e.audienceCount.toLocaleString('pt-BR')} pessoas
              </span>
            ) : null}
            {e.ratings.average !== null ? (
              <span className="inline-flex items-center gap-1.5">
                <Star size={14} aria-hidden /> {formatRating(e.ratings.average)} ({e.ratings.count})
              </span>
            ) : null}
            {e.totals.receivedCents ? <span className="tabular font-medium text-success">+ {formatBRL(e.totals.receivedCents)}</span> : null}
          </p>
        </div>
      </Link>
    </Card>
  );
}
