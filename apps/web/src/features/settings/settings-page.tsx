import { ChevronRight, Fingerprint, LogOut, MessageCircle } from 'lucide-react';
import { Link } from 'react-router';
import { PageHeader } from '@coxia/ui/components/empty-state';
import { ThemeSwitch } from '@coxia/ui/components/theme-switch';
import { Button } from '@coxia/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@coxia/ui/components/ui/card';
import { canManage } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import { AccountAvatar, AccountPhone, ROLE_LABEL, TeamPanel } from './team-panel';


export function SettingsPage() {
  const { session, logout } = useAuth();
  const tz = session?.organization.timezone ?? 'America/Sao_Paulo';
  return (
    <>
      <PageHeader eyebrow="Organização" title="Configurações." description="Preferências da casa e da sua conta." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Aparência</CardTitle>
            <CardDescription>Claro, escuro ou seguindo o dispositivo</CardDescription>
          </CardHeader>
          <CardContent>
            <ThemeSwitch />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Sua conta</CardTitle>
            <CardDescription>{session?.organization.name}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-full">
              <AccountAvatar />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">Nome</dt>
              <dd>{session?.user.name}</dd>
              <dt className="text-muted-foreground">WhatsApp</dt>
              <dd>
                <AccountPhone />
              </dd>
              <dt className="text-muted-foreground">Papel</dt>
              <dd>{ROLE_LABEL[session?.user.role ?? ''] ?? session?.user.role}</dd>
              <dt className="text-muted-foreground">Fuso horário</dt>
              <dd className="font-mono text-[13px]">{tz}</dd>
            </dl>
            <Button variant="outline" onClick={logout}>
              <LogOut aria-hidden /> Sair
            </Button>
          </CardContent>
        </Card>
      </div>
      {canManage(session?.user.role) ? <TeamPanel /> : null}
      {canManage(session?.user.role) ? (
        <Link to="/presenca" className="group mt-4 block rounded-lg">
          <Card className="flex items-center gap-4 p-5 transition-colors group-hover:border-primary/40">
            <Fingerprint aria-hidden className="size-6 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Presença</p>
              <p className="text-sm text-muted-foreground">Marque manhã, tarde e noite em que esteve na Kaju</p>
            </div>
            <ChevronRight size={18} aria-hidden className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Card>
        </Link>
      ) : null}
      {canManage(session?.user.role) ? (
        <Link to="/whatsapp" className="group mt-4 block rounded-lg">
          <Card className="flex items-center gap-4 p-5 transition-colors group-hover:border-primary/40">
            <MessageCircle aria-hidden className="size-6 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">WhatsApp da Coxia</p>
              <p className="text-sm text-muted-foreground">Conexão, envios e mensagens com falha</p>
            </div>
            <ChevronRight size={18} aria-hidden className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Card>
        </Link>
      ) : null}
    </>
  );
}
