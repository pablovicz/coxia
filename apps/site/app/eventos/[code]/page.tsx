import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CheckinForm } from '@/components/checkin-form';
import { eventWhen } from '@/lib/checkin';
import { fetchHouseEvent } from '@/lib/house-events';

// Página do QR code: sempre atual (feirantes e check-in aberto/fechado) e fora dos buscadores.
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await fetchHouseEvent((await params).code);
  return {
    title: event ? event.name : 'Evento não encontrado',
    description: event ? `Feirantes do ${event.name} na Casa Kaju. Confirme sua presença e avalie o evento.` : undefined,
    robots: { index: false, follow: false },
  };
}

export default async function EventCheckinPage({ params }: Props) {
  const event = await fetchHouseEvent((await params).code);
  if (!event) notFound();

  return (
    <>
      <section className="bg-kaju-green px-4 pb-12 pt-8 text-kaju-cream sm:px-6 sm:pt-12">
        <div className="mx-auto max-w-3xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-kaju-pink first-letter:uppercase">{eventWhen(event)}</p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight text-kaju-pink sm:text-5xl">{event.name}</h1>
          {event.cancelled ? <p className="mt-4 inline-flex rounded-full bg-kaju-wine px-4 py-1.5 text-sm font-bold text-kaju-cream">Evento cancelado</p> : null}
          {event.description ? <p className="mt-5 whitespace-pre-line text-[15px] leading-relaxed text-kaju-cream/90 sm:text-base">{event.description}</p> : null}

          <h2 className="mt-10 font-display text-2xl font-extrabold text-kaju-cream">Feirantes</h2>
          {event.vendors.length ? (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {event.vendors.map((v, i) => (
                <li key={`${v.name}-${i}`} className="rounded-2xl bg-kaju-green-deep px-4 py-3">
                  <p className="font-semibold text-kaju-cream">{v.name}</p>
                  {v.description ? <p className="mt-0.5 text-sm text-kaju-cream/75">{v.description}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-kaju-cream/80">A lista de feirantes sai em breve.</p>
          )}
        </div>
      </section>
      <section aria-label="Check-in" className="bg-kaju-pink bg-[url(/img/padrao-azulejo.webp)] bg-size-[680px] bg-repeat px-4 py-12 sm:px-6 sm:py-16">
        {event.checkinOpen ? (
          <CheckinForm code={event.code} eventName={event.name} />
        ) : (
          <div className="mx-auto max-w-xl rounded-4xl bg-kaju-green p-8 text-center text-kaju-cream shadow-2xl sm:p-12">
            <h2 className="font-display text-3xl font-extrabold">{event.cancelled ? 'Este evento foi cancelado' : 'Check-in fechado'}</h2>
            <p className="mt-4 text-lg">
              {event.cancelled ? 'Fique de olho nos próximos eventos da Casa Kaju.' : 'O check-in abre na véspera do evento e fica aberto até uma semana depois.'}
            </p>
            <a href="/" className="btn btn-rose mt-8">
              Conhecer a Casa Kaju
            </a>
          </div>
        )}
      </section>
    </>
  );
}
