import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { monthGrid, WEEKDAY_HEADERS } from '@coxia/ui/calendar/calendar';
import { toast } from 'sonner';
import { PageHeader } from '@coxia/ui/components/empty-state';
import { Button } from '@coxia/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@coxia/ui/components/ui/card';
import { Skeleton } from '@coxia/ui/components/ui/input';
import { shiftDate, todayIn } from '@coxia/ui/lib/format';
import { cn } from '@coxia/ui/lib/utils';
import { UserAvatar } from '@/components/user-avatar';
import { api, apiSend, type AttendanceMonth, type AttendancePeriod } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import { dayLabel, daysDesc, dayTitle, monthTitle, PERIODS, periodsByDay, periodsText, presenceKey, presenceSet, shiftMonth } from './attendance-utils';

const BACKFILL_DAYS = 7;

const fetchMonth = (month: string) => ({ queryKey: ['attendance', month], queryFn: () => api<AttendanceMonth>(`/attendance?month=${month}`) });

/**
 * Presença da administração, como um ponto: cada pessoa marca os períodos em que esteve na
 * Kaju (manhã, tarde, noite), hoje ou até 7 dias atrás, e vê os dias de todos no mês.
 */
export function AttendancePage() {
  const { session } = useAuth();
  const tz = session?.organization.timezone ?? 'America/Sao_Paulo';
  const today = todayIn(tz);
  const thisMonth = today.slice(0, 7);
  const from = shiftDate(today, -BACKFILL_DAYS);
  const [month, setMonth] = useState(thisMonth);

  // "Minha presença" pode cruzar a virada do mês: busca os dois meses.
  const recentMonths = [...new Set([thisMonth, from.slice(0, 7)])];
  const current = useQuery(fetchMonth(month));
  const rest = useQueries({ queries: recentMonths.map(fetchMonth) });

  return (
    <>
      <PageHeader eyebrow="Administração" title="Presença." description="Marque os períodos em que você esteve na Kaju. Dá para marcar hoje e até 7 dias atrás." />
      <div className="grid gap-6">
        <MyAttendance memberId={session?.user.memberId} today={today} from={from} months={rest.map((q) => q.data).filter((d): d is AttendanceMonth => !!d)} loading={rest.some((q) => q.isPending)} />
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{monthTitle(month)}</CardTitle>
              <CardDescription>Seus dias na Kaju e quem mais da administração veio.</CardDescription>
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Mês">
              <Button variant="ghost" size="icon" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior">
                <ChevronLeft aria-hidden />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Próximo mês">
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {current.isPending ? (
              <Skeleton className="h-64" />
            ) : current.isError ? (
              <p role="alert" className="text-sm text-destructive">
                Não foi possível carregar a presença.
              </p>
            ) : (
              <MonthCalendar data={current.data} today={today} memberId={session?.user.memberId} />
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** Hoje e os 7 dias anteriores, com um botão por período (marcar/desmarcar). */
function MyAttendance({ memberId, today, from, months, loading }: { memberId: string | undefined; today: string; from: string; months: AttendanceMonth[]; loading: boolean }) {
  const qc = useQueryClient();
  const present = presenceSet(months.flatMap((m) => m.entries));
  const mark = useMutation({
    mutationFn: (v: { date: string; period: AttendancePeriod; present: boolean }) => apiSend('/attendance', 'PUT', v),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['attendance'] });
      if (v.present && v.date === today) toast.success(`Presença marcada: ${PERIODS.find((p) => p.id === v.period)!.label.toLowerCase()} de hoje.`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível marcar a presença.'),
  });
  const pendingKey = mark.isPending && mark.variables ? `${mark.variables.date}|${mark.variables.period}` : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Minha presença</CardTitle>
        <CardDescription>Toque no período para marcar que esteve na casa; toque de novo para desmarcar.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading || !memberId ? (
          <Skeleton className="h-48" />
        ) : (
          <ul className="divide-y">
            {daysDesc(from, today).map((date) => (
              <li key={date} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className={cn('min-w-24 text-sm', date === today ? 'font-semibold' : 'text-muted-foreground')}>{dayLabel(date, today)}</span>
                <div className="grid flex-1 grid-cols-3 gap-2 sm:max-w-md">
                  {PERIODS.map((p) => {
                    const on = present.has(presenceKey(memberId, date, p.id));
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${p.label}, ${dayLabel(date, today).toLowerCase()}: ${on ? 'presente' : 'não marcado'}`}
                        disabled={pendingKey === `${date}|${p.id}`}
                        onClick={() => mark.mutate({ date, period: p.id, present: !on })}
                        className={cn(
                          'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border text-sm font-medium transition-colors disabled:opacity-60',
                          on ? 'border-transparent bg-primary text-primary-foreground' : 'bg-card text-muted-foreground hover:bg-muted',
                        )}
                      >
                        {on ? <Check size={16} aria-hidden /> : null}
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Totais por pessoa e o calendário do mês: ✓/✗ da própria presença e as fotos de quem mais veio. */
function MonthCalendar({ data, today, memberId }: { data: AttendanceMonth; today: string; memberId: string | undefined }) {
  const byDay = periodsByDay(data.entries);
  if (!data.members.length) return <p className="text-sm text-muted-foreground">Ninguém da administração ainda.</p>;
  const others = data.members.filter((m) => m.memberId !== memberId);
  return (
    <div className="grid gap-5">
      <ul className="flex flex-wrap gap-3" aria-label="Totais do mês">
        {data.members.map((m) => (
          <li key={m.memberId} className="flex items-center gap-2.5 rounded-md border px-3 py-2">
            <UserAvatar userId={m.userId} name={m.name} version={m.avatarUpdatedAt} className="size-8 text-xs" />
            <div className="leading-tight">
              <p className="text-sm font-medium">
                {m.name}
                {m.memberId === memberId ? <span className="font-normal text-muted-foreground"> (você)</span> : null}
              </p>
              <p className="tabular text-xs text-muted-foreground">
                {m.days} {m.days === 1 ? 'dia' : 'dias'} · {m.periods} {m.periods === 1 ? 'período' : 'períodos'}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <div className="rounded-lg border">
        <div className="grid grid-cols-7 border-b text-center text-xs font-semibold text-muted-foreground" aria-hidden>
          {WEEKDAY_HEADERS.map((w) => (
            <div key={w} className="py-2">
              {w}
            </div>
          ))}
        </div>
        <ol className="grid grid-cols-7" aria-label={`Presença em ${monthTitle(data.month).toLowerCase()}`}>
          {monthGrid(`${data.month}-01`).map(({ date, inMonth }, index) => {
            // Colunas da borda: a dica abre para dentro (não vaza da tela no celular).
            const col = index % 7;
            const align: TipAlign = col <= 1 ? 'start' : col >= 5 ? 'end' : 'center';
            if (!inMonth) return <li key={date} aria-hidden className="min-h-16 border-b border-r bg-muted/40 [&:nth-child(7n)]:border-r-0 lg:min-h-24" />;
            const day = byDay.get(date);
            const mine = (memberId && day?.get(memberId)) || [];
            const came = others.filter((m) => day?.has(m.memberId));
            const past = date <= today;
            const label = [
              dayTitle(date),
              past ? (mine.length ? `você veio (${periodsText(mine)})` : 'você não veio') : null,
              ...came.map((m) => `${m.name} (${periodsText(day!.get(m.memberId)!)})`),
            ]
              .filter(Boolean)
              .join('; ');
            return (
              <li key={date} aria-label={label} className="flex min-h-16 min-w-0 flex-col gap-1 border-b border-r p-1 [&:nth-child(7n)]:border-r-0 lg:min-h-24 lg:p-1.5">
                <div className="flex items-center justify-between lg:gap-1">
                  <span className={cn('tabular grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold lg:size-6 lg:text-xs', date === today && 'bg-primary text-primary-foreground')}>
                    {Number(date.slice(8, 10))}
                  </span>
                  {past ? (
                    <Tip align={align} text={mine.length ? `Você: ${periodsText(mine)}` : 'Você não marcou presença'}>
                      {mine.length ? (
                        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground lg:size-5">
                          <Check className="size-2.5 lg:size-3.5" strokeWidth={3} aria-hidden />
                        </span>
                      ) : (
                        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground lg:size-5">
                          <X className="size-2.5 lg:size-3.5" strokeWidth={3} aria-hidden />
                        </span>
                      )}
                    </Tip>
                  ) : null}
                </div>
                {came.length ? (
                  <div className="mt-auto flex flex-wrap items-center gap-0.5 lg:gap-0 lg:-space-x-1.5">
                    {came.slice(0, MAX_FACES).map((m) => (
                      <Tip key={m.memberId} align={align} text={`${m.name}: ${periodsText(day!.get(m.memberId)!)}`}>
                        <UserAvatar userId={m.userId} name={m.name} version={m.avatarUpdatedAt} className="size-5 text-[9px] ring-2 ring-card lg:size-7 lg:text-[10px]" />
                      </Tip>
                    ))}
                    {came.length > MAX_FACES ? (
                      <Tip align={align} text={came.slice(MAX_FACES).map((m) => `${m.name}: ${periodsText(day!.get(m.memberId)!)}`).join(' · ')}>
                        <span className="tabular grid size-5 place-items-center rounded-full bg-muted text-[9px] font-semibold ring-2 ring-card lg:size-7 lg:text-[10px]">
                          +{came.length - MAX_FACES}
                        </span>
                      </Tip>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground">
            <Check size={10} strokeWidth={3} />
          </span>
          Você veio
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="grid size-4 place-items-center rounded-full bg-muted">
            <X size={10} strokeWidth={3} />
          </span>
          Você não veio
        </span>
        <span>Fotos: quem mais da administração veio (toque ou passe o mouse para ver os períodos)</span>
      </p>
    </div>
  );
}

const MAX_FACES = 3;

type TipAlign = 'start' | 'center' | 'end';
const TIP_ALIGN: Record<TipAlign, string> = { start: 'left-0', center: 'left-1/2 -translate-x-1/2', end: 'right-0' };

/** Dica ao passar o mouse (ou focar pelo teclado/tocar): os períodos daquela pessoa no dia. */
function Tip({ text, align = 'center', children }: { text: string; align?: TipAlign; children: ReactNode }) {
  return (
    <span tabIndex={0} className="group/tip relative inline-flex rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute bottom-full z-20 mb-1.5 hidden w-max max-w-48 rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background shadow-md group-hover/tip:block group-focus/tip:block',
          TIP_ALIGN[align],
        )}
      >
        {text}
      </span>
    </span>
  );
}
