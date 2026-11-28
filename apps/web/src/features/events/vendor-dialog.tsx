import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Field } from '@coxia/ui/components/ui/field';
import { Input } from '@coxia/ui/components/ui/input';
import { centsToInput, formatPhone, parseBRL } from '@coxia/ui/lib/format';
import { cn } from '@coxia/ui/lib/utils';
import { api, apiSend, type Contact, type HouseEventVendor } from '@/lib/api';

type Mode = 'existing' | 'new';

const contactName = (c: Pick<Contact, 'name' | 'whatsappName' | 'phone'>) => c.name ?? c.whatsappName ?? formatPhone(c.phone);

/** Busca com espera curta: não consulta a cada tecla. */
function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Inclui um feirante no evento (contato existente ou novo, com nome e WhatsApp) ou edita
 * a taxa, o nome da banca e o que vende. Taxa já recebida não muda.
 */
export function VendorDialog({
  eventId,
  vendor,
  takenContactIds,
  onClose,
}: {
  eventId: string;
  vendor: HouseEventVendor | null;
  /** Contatos que já estão no evento (não aparecem na busca). */
  takenContactIds: string[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const editing = !!vendor;
  const feeLocked = vendor?.income?.status === 'received';
  const [mode, setMode] = useState<Mode>('existing');
  const [query, setQuery] = useState('');
  const [contact, setContact] = useState<Contact | null>(null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [fee, setFee] = useState(vendor ? (vendor.feeCents ? centsToInput(vendor.feeCents) : '') : '');
  const [publicName, setPublicName] = useState(vendor?.publicName ?? '');
  const [description, setDescription] = useState(vendor?.description ?? '');
  const [error, setError] = useState<string | null>(null);

  const q = useDebounced(query.trim());
  const results = useQuery({
    queryKey: ['contacts', 'vendor-search', q],
    queryFn: () => api<{ items: Contact[]; total: number }>(`/contacts?${new URLSearchParams({ q, limit: '8' })}`),
    enabled: !editing && mode === 'existing' && q.length >= 2,
  });
  const options = (results.data?.items ?? []).filter((c) => !takenContactIds.includes(c.id));

  const save = useMutation({
    mutationFn: (feeCents: number) => {
      const common = { feeCents, publicName: publicName.trim() || null, description: description.trim() || null };
      if (vendor) return apiSend<HouseEventVendor>(`/house-events/${eventId}/vendors/${vendor.id}`, 'PATCH', feeLocked ? { publicName: common.publicName, description: common.description } : common);
      const who = mode === 'existing' ? { contactId: contact!.id } : { newContact: { name: newName.trim(), phone: newPhone.trim() } };
      return apiSend<HouseEventVendor>(`/house-events/${eventId}/vendors`, 'POST', { ...who, ...common });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['house-events'] });
      qc.invalidateQueries({ queryKey: ['incomes'] });
      qc.invalidateQueries({ queryKey: ['finance'] });
      if (!editing && mode === 'new') qc.invalidateQueries({ queryKey: ['contacts'] });
      toast.success(editing ? 'Feirante atualizado.' : 'Feirante incluído no evento.');
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Não foi possível salvar o feirante.'),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!editing && mode === 'existing' && !contact) return setError('Escolha o contato do feirante.');
    if (!editing && mode === 'new') {
      if (!newName.trim()) return setError('Informe o nome do feirante.');
      if (newPhone.replace(/\D/g, '').length < 10) return setError('Informe o WhatsApp com DDD.');
    }
    const cents = fee.trim() ? parseBRL(fee) : 0;
    if (cents === null || cents < 0) return setError('Taxa inválida. Use, por exemplo, 150,00 (vazio = sem taxa).');
    save.mutate(cents);
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={editing ? `Editar ${vendor.publicName ?? vendor.contact.name}` : 'Incluir feirante'}
      description={editing ? undefined : 'O feirante é um contato da casa e pode participar de vários eventos. A taxa vale só para este evento e entra no financeiro como prevista.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="vendor-form" loading={save.isPending}>
            {editing ? 'Salvar' : 'Incluir'}
          </Button>
        </>
      }
    >
      <form id="vendor-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {!editing ? (
          <>
            <div role="radiogroup" aria-label="Feirante" className="grid grid-cols-2 gap-1 rounded-md border bg-card p-1 sm:col-span-2">
              {(
                [
                  ['existing', 'Contato existente'],
                  ['new', 'Novo feirante'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn('min-h-11 rounded-sm px-1 text-sm font-medium text-muted-foreground', mode === m && 'bg-primary text-primary-foreground')}
                >
                  {label}
                </button>
              ))}
            </div>
            {mode === 'existing' ? (
              <div className="grid gap-2 sm:col-span-2">
                {contact ? (
                  <div className="flex min-h-11 items-center justify-between gap-3 rounded-md border bg-muted/40 px-3">
                    <span className="min-w-0 truncate text-sm">
                      <span className="font-medium">{contactName(contact)}</span>
                      <span className="text-muted-foreground"> · {formatPhone(contact.phone)}</span>
                    </span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setContact(null)}>
                      Trocar
                    </Button>
                  </div>
                ) : (
                  <>
                    <Field label="Buscar contato" hint="Nome ou número (pelo menos 2 letras ou dígitos).">
                      {(id, describedBy) => (
                        <div className="relative">
                          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                          <Input id={id} aria-describedby={describedBy} className="pl-9" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
                        </div>
                      )}
                    </Field>
                    {q.length >= 2 ? (
                      results.isPending ? (
                        <p className="text-sm text-muted-foreground">Buscando…</p>
                      ) : options.length ? (
                        <ul className="max-h-56 divide-y overflow-auto rounded-md border" aria-label="Contatos encontrados">
                          {options.map((c) => (
                            <li key={c.id}>
                              <button type="button" onClick={() => setContact(c)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-sm hover:bg-muted">
                                <span className="truncate font-medium">{contactName(c)}</span>
                                <span className="tabular shrink-0 text-muted-foreground">{formatPhone(c.phone)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Nenhum contato encontrado.{' '}
                          <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setMode('new')}>
                            Cadastrar novo feirante
                          </button>
                        </p>
                      )
                    ) : null}
                  </>
                )}
              </div>
            ) : (
              <>
                <Field label="Nome">
                  {(id) => <Input id={id} value={newName} maxLength={120} onChange={(e) => setNewName(e.target.value)} />}
                </Field>
                <Field label="WhatsApp" hint="Com DDD. Já cadastrado: usa o contato.">
                  {(id, describedBy) => <Input id={id} aria-describedby={describedBy} inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="(11) 98765-4321" />}
                </Field>
              </>
            )}
          </>
        ) : null}
        <Field label="Taxa do evento (R$)" hint={feeLocked ? 'Taxa já recebida: não pode mais mudar.' : 'Vazio ou 0 = sem taxa.'}>
          {(id, describedBy) => <Input id={id} aria-describedby={describedBy} inputMode="decimal" className="tabular" value={fee} disabled={feeLocked} onChange={(e) => setFee(e.target.value)} placeholder="150,00" />}
        </Field>
        <Field label="Nome da banca (opcional)" hint="Aparece na página do QR code.">
          {(id, describedBy) => <Input id={id} aria-describedby={describedBy} value={publicName} maxLength={200} onChange={(e) => setPublicName(e.target.value)} />}
        </Field>
        <Field label="O que vende (opcional)" className="sm:col-span-2">
          {(id) => <Input id={id} value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} placeholder="Cerâmica, ilustração, brechó…" />}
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
