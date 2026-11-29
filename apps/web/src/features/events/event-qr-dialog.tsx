import { Copy, Download, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@coxia/ui/components/ui/button';
import { Dialog } from '@coxia/ui/components/ui/dialog';
import { Skeleton } from '@coxia/ui/components/ui/input';
import { type HouseEvent, SITE_URL } from '@/lib/api';

export const eventCheckinUrl = (code: string) => `${SITE_URL}/eventos/${code}`;

/**
 * QR code de check-in para deixar na casa: o público escaneia, vê os feirantes e confirma
 * que esteve no evento com uma nota e um comentário (sem login).
 */
export function EventQrDialog({ event, onClose }: { event: HouseEvent; onClose: () => void }) {
  const url = eventCheckinUrl(event.checkinCode);
  const [png, setPng] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // Preto no branco e margem larga: lê bem impresso em qualquer papel.
    void QRCode.toDataURL(url, { width: 1024, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).then((d) => alive && setPng(d));
    return () => {
      alive = false;
    };
  }, [url]);

  function print() {
    if (!png) return;
    const w = window.open('', '_blank', 'noopener=no');
    if (!w) return;
    const name = event.name.replace(/[<>&"]/g, '');
    w.document.write(
      `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QR ${name}</title><style>body{font-family:Arial,sans-serif;text-align:center;padding:40px}img{width:70%;max-width:420px}h1{font-size:32px;margin:0 0 8px}p{font-size:18px;color:#333}</style></head><body><h1>${name}</h1><p>Você esteve aqui? Confirme sua presença e avalie o evento.</p><img src="${png}" alt=""><p>Aponte a câmera do celular para ver os feirantes e deixar seu comentário.</p><script>window.onload=()=>{window.print()}<\/script></body></html>`,
    );
    w.document.close();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copiado.');
    } catch {
      toast.error('Não foi possível copiar o link.');
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={`QR code de check-in · ${event.name}`}
      description="Imprima e deixe na casa durante o evento. Quem escanear vê os feirantes e confirma presença com nota e comentário. O check-in abre um dia antes e fecha uma semana depois do evento."
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={copy}>
            <Copy aria-hidden /> Copiar link
          </Button>
          <Button variant="outline" disabled={!png} asChild={!!png}>
            {png ? (
              <a href={png} download={`qr-evento-${event.checkinCode}.png`}>
                <Download aria-hidden /> Baixar PNG
              </a>
            ) : (
              <span>Baixar PNG</span>
            )}
          </Button>
          <Button disabled={!png} onClick={print}>
            <Printer aria-hidden /> Imprimir
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center gap-3">
        {png ? <img src={png} alt={`QR code que abre ${url}`} className="size-64 rounded-md border bg-white p-2" /> : <Skeleton className="size-64" />}
        <p className="tabular break-all text-center text-xs text-muted-foreground">{url}</p>
      </div>
    </Dialog>
  );
}
