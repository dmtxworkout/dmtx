'use client';

// The dialog that picks a variant for a new version of a rutina («Nueva
// variante» on the canvas and in the «Variantes» panel, «Duplicar variante» on
// the variant's screen): one of the taxonomy the rutina lacks, or a new one by
// name, created on the spot.
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { inputClass } from './ui';

const CHEVRON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
    <path d="m9 18 6-6-6-6" />
  </svg>
);

export function VariantDialog({ title, intro, options, onClose, onPick, onCreate }: { title: string; intro: string; options: { id: string; name: string }[]; onClose: () => void; onPick: (variantId: string) => void; /** A new variant by name; while it resolves the dialog shows «Creando…». */ onCreate: (name: string) => void | Promise<void> }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      await onCreate(n);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={busy ? () => {} : onClose} title={title} className="max-w-md">
      <div className="flex flex-col gap-4 px-5 py-4">
        <p className="text-[13px] text-ink-3">{intro}</p>
        {options.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {options.map((v) => (
              <button key={v.id} type="button" disabled={busy} onClick={() => onPick(v.id)} className="flex items-center justify-between rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left text-[14px] font-semibold text-ink hover:border-ink-3 disabled:opacity-50">
                {v.name}
                {CHEVRON}
              </button>
            ))}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input autoFocus={!options.length} value={name} onChange={(e) => setName(e.target.value)} disabled={busy} placeholder={options.length ? 'O una variante nueva…' : 'Nombre de la variante nueva (Hotel, Parque…)'} className={inputClass} aria-label="Nombre de la variante nueva" />
          <Button type="submit" disabled={!name.trim() || busy}>
            {busy ? 'Creando…' : 'Crear'}
          </Button>
        </form>
      </div>
    </Dialog>
  );
}
