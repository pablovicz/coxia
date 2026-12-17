import type { ReactNode } from 'react';
import { SiteShell } from '@/components/chrome';

/** Páginas com o cabeçalho e o rodapé do site. O grupo "(site)" não aparece na URL. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
