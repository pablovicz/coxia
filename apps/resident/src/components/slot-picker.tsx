import type { Slot } from '@coxia/ui/lib/slots';
import { cn } from '@coxia/ui/lib/utils';

/** Horários de início livres no dia. `value` e `onPick` usam o ISO do início. */
export function SlotPicker({ slots, value, onPick }: { slots: Slot[]; value: string | null; onPick: (iso: string) => void }) {
  if (slots.length === 0) return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Sem horários livres neste dia.</p>;
  return (
    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Horário de início">
      {slots.map((s) => {
        const iso = s.start.toISO()!;
        return (
          <button
            key={iso}
            type="button"
            role="radio"
            aria-checked={value === iso}
            onClick={() => onPick(iso)}
            className={cn('tabular min-h-11 rounded-md border text-sm font-medium transition-colors', value === iso ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
          >
            {s.start.toFormat('HH:mm')}
          </button>
        );
      })}
    </div>
  );
}
