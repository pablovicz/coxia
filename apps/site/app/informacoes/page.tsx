import type { Metadata } from 'next';
import { InstagramIcon } from '@/components/chrome';
import { CopyButton } from '@/components/copy-button';
import { SITE } from '@/lib/content';

// Cartão online da casa: é o destino do QR code impresso, então este endereço não pode mudar.
export const metadata: Metadata = {
  title: 'Informações',
  description: `Telefone, endereço e Instagram da Casa Kaju: ${SITE.address.street}, ${SITE.address.district}, ${SITE.address.city}.`,
  alternates: { canonical: '/informacoes' },
  openGraph: { url: '/informacoes', title: 'Informações · Casa Kaju' },
};

const PHONE_LABEL = `+55 ${SITE.whatsappLabel.replace(/[()]/g, '')}`;

const { street, district, city, state, postalCode } = SITE.address;
const MAP_QUERY = encodeURIComponent(`${street}, ${district}, ${city} - ${state}, ${postalCode}`);
const MAP_EMBED = `https://www.google.com/maps?q=${MAP_QUERY}&z=16&hl=pt-BR&output=embed`;
const MAP_LINK = `https://www.google.com/maps/search/?api=1&query=${MAP_QUERY}`;

const heading = 'text-xs font-bold uppercase tracking-widest text-kaju-rose-deep';

export default function InfoPage() {
  return (
    <section className="bg-kaju-pink bg-[url(/img/padrao-azulejo.webp)] bg-size-[680px] bg-repeat px-4 py-8 sm:px-6 sm:py-16">
      <div className="mx-auto max-w-md overflow-hidden rounded-4xl bg-kaju-cream text-kaju-green-deep shadow-2xl ring-1 ring-black/10">
        <div className="bg-kaju-blush px-6 py-7 text-center">
          <h1>
            <span className="sr-only">Casa Kaju: informações</span>
            <img src="/img/kaju-logo.webp" alt="" width={1200} height={393} fetchPriority="high" className="mx-auto h-auto w-44" />
          </h1>
          <p className="mt-3 text-sm font-semibold text-kaju-green">{SITE.tagline}</p>
        </div>

        <div className="space-y-6 p-6">
          <section aria-labelledby="telefone-titulo">
            <h2 id="telefone-titulo" className={heading}>
              Telefone
            </h2>
            <p className="mt-1 text-xl font-bold">{PHONE_LABEL}</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <a href={`tel:+${SITE.whatsapp}`} aria-label={`Ligar para ${PHONE_LABEL}`} className="btn btn-green px-3">
                Ligar
              </a>
              <CopyButton value={PHONE_LABEL} label="Copiar telefone" className="btn btn-outline px-3 text-kaju-green hover:bg-kaju-blush" />
            </div>
          </section>

          <section aria-labelledby="instagram-titulo">
            <h2 id="instagram-titulo" className={heading}>
              Instagram
            </h2>
            <a href={SITE.instagram} target="_blank" rel="noopener" className="btn btn-green mt-3 w-full">
              <InstagramIcon /> {SITE.instagramHandle}
            </a>
          </section>

          <section aria-labelledby="endereco-titulo">
            <h2 id="endereco-titulo" className={heading}>
              Endereço
            </h2>
            <address className="mt-1 not-italic leading-relaxed">
              <span className="text-[15px] font-bold sm:text-base">{street}</span>
              <br />
              {district}, {city} - {state}, {postalCode}
            </address>
            <iframe
              src={MAP_EMBED}
              title={`Mapa: ${street}, ${city}`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              className="mt-3 block h-56 w-full rounded-2xl border-0 bg-kaju-blush"
            />
            <a href={MAP_LINK} target="_blank" rel="noopener" className="btn btn-green mt-3 w-full">
              Abrir no Google Maps
            </a>
          </section>
        </div>
      </div>
    </section>
  );
}
