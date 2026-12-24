'use client';

// A rutina edited in a program or a skill that someone changed elsewhere
// meanwhile: the server refuses the save (409, nothing written) and the admin
// says, for each one, which of the two stays.
import { useState } from 'react';
import { ApiError } from '@dmtx/api-client';
import type { ProgramWorkoutInput, RutinaConflict } from '@dmtx/schemas';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Seg } from './ui';

/** For each rutina in conflict: `live` leaves it as it is now, `mine` writes it as edited here (over that `version`). */
export type RutinaChoices = Record<string, { keep: 'live' | 'mine'; version: string }>;

/** The rutinas a refused save names, or null for any other error. */
export function conflictsOf(e: unknown): RutinaConflict[] | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const list = (e.body as { conflicts?: RutinaConflict[] } | undefined)?.conflicts;
  return list?.length ? list : null;
}

/** A rutina about to be sent, after the choices: null when it is left as it is now (its holder only links it). */
export function resolved(w: ProgramWorkoutInput, choices: RutinaChoices | undefined): ProgramWorkoutInput | null {
  const c = w.id ? choices?.[w.id] : undefined;
  if (!c) return w;
  return c.keep === 'live' ? null : { ...w, baseVersion: c.version };
}

export function RutinaConflictsDialog({ conflicts, confirmLabel, onClose, onConfirm }: { conflicts: RutinaConflict[]; confirmLabel: string; onClose: () => void; onConfirm: (choices: RutinaChoices) => void }) {
  const [keep, setKeep] = useState<Record<string, 'live' | 'mine'>>({});
  const one = conflicts.length === 1;
  return (
    <Dialog open onClose={onClose} title={one ? 'Esta rutina cambió en otra parte' : 'Estas rutinas cambiaron en otra parte'} className="max-w-lg">
      <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px] text-ink-2">
        <p>{one ? 'Alguien la editó' : 'Alguien las editó'} después de que empezaras a cambiarla{one ? '' : 's'} aquí. Elige cuál se queda; la otra se descarta.</p>
        {conflicts.map((c) => (
          <div key={c.id} className="flex flex-col items-start gap-2 rounded-[10px] border border-line-2 px-3 py-2.5">
            <span className="font-semibold text-ink">{c.name}</span>
            <Seg
              label={`Cuál se queda de «${c.name}»`}
              size="sm"
              value={keep[c.id] ?? ('' as 'live')}
              onChange={(v) => setKeep((k) => ({ ...k, [c.id]: v }))}
              options={[
                { value: 'live', label: 'La de ahora' },
                { value: 'mine', label: 'La que edité aquí' },
              ]}
            />
          </div>
        ))}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={conflicts.some((c) => !keep[c.id])} onClick={() => onConfirm(Object.fromEntries(conflicts.map((c) => [c.id, { keep: keep[c.id]!, version: c.version }])))} className="bg-ink hover:bg-ink-2">
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
