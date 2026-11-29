import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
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
import { dayLabel, daysDesc, monthDays, monthTitle, PERIODS, presenceKey, presenceSet, shiftMonth } from './attendance-utils';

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
              <CardDescription>Dias e períodos de toda a administração.</CardDescription>
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Mês">
              <Button variant="ghost" size="icon" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior">
                <ChevronLeft aria-hidden />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth} aria-label="Próximo mês">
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
              <MonthTable data={current.data} today={today} />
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

/** Totais por pessoa e, por dia, os períodos de cada uma (M, T, N). */
function MonthTable({ data, today }: { data: AttendanceMonth; today: string }) {
  const present = presenceSet(data.entries);
  const days = monthDays(data.month, today);
  if (!data.members.length) return <p className="text-sm text-muted-foreground">Ninguém da administração ainda.</p>;
  return (
    <div className="grid gap-5">
      <ul className="flex flex-wrap gap-3" aria-label="Totais do mês">
        {data.members.map((m) => (
          <li key={m.memberId} className="flex items-center gap-2.5 rounded-md border px-3 py-2">
            <UserAvatar userId={m.userId} name={m.name} version={m.avatarUpdatedAt} className="size-8 text-xs" />
            <div className="leading-tight">
              <p className="text-sm font-medium">{m.name}</p>
              <p className="tabular text-xs text-muted-foreground">
                {m.days} {m.days === 1 ? 'dia' : 'dias'} · {m.periods} {m.periods === 1 ? 'período' : 'períodos'}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {days.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este mês ainda não começou.</p>
      ) : (
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-max border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Presença por dia: M manhã, T tarde, N noite</caption>
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 bg-card py-2 pr-4 text-left font-medium text-muted-foreground">
                  Dia
                </th>
                {data.members.map((m) => (
                  <th key={m.memberId} scope="col" className="px-2 py-2 text-left font-medium">
                    {m.name.split(' ')[0]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((date) => {
                const any = data.members.some((m) => PERIODS.some((p) => present.has(presenceKey(m.memberId, date, p.id))));
                return (
                  <tr key={date} className={cn(!any && 'text-muted-foreground')}>
                    <th scope="row" className="sticky left-0 border-t bg-card py-2 pr-4 text-left font-normal">
                      {dayLabel(date, today)}
                    </th>
                    {data.members.map((m) => {
                      const marked = PERIODS.filter((p) => present.has(presenceKey(m.memberId, date, p.id)));
                      return (
                        <td key={m.memberId} className="border-t px-2 py-2">
                          <span className="sr-only">{marked.length ? marked.map((p) => p.label).join(', ') : 'Ausente'}</span>
                          <span aria-hidden className="flex gap-1">
                            {PERIODS.map((p) => {
                              const on = marked.includes(p);
                              return (
                                <span key={p.id} title={p.label} className={cn('grid size-6 place-items-center rounded text-[11px] font-semibold', on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground/60')}>
                                  {p.short}
                                </span>
                              );
                            })}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
