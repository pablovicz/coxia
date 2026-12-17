'use client';

import { useEffect, useState } from 'react';

type State = 'idle' | 'copied' | 'failed';

const TEXT: Record<State, string> = { idle: 'Copiar', copied: 'Copiado!', failed: 'Não copiou' };

/** Copia um texto para a área de transferência e confirma no próprio botão. */
export function CopyButton({ value, label, className = '' }: { value: string; label: string; className?: string }) {
  const [state, setState] = useState<State>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2500);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      // Navegador sem permissão para copiar: o texto continua visível e selecionável na página.
      setState('failed');
    }
  }

  return (
    <>
      <button type="button" onClick={copy} aria-label={label} className={className}>
        {TEXT[state]}
      </button>
      <span role="status" className="sr-only">
        {state === 'idle' ? '' : TEXT[state]}
      </span>
    </>
  );
}
