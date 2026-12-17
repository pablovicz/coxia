import { SiteShell } from '@/components/chrome';
import NotFound from './(site)/not-found';

/** Endereço que não existe: fica fora do grupo "(site)", então traz a moldura do site aqui. */
export default function RootNotFound() {
  return (
    <SiteShell>
      <NotFound />
    </SiteShell>
  );
}
