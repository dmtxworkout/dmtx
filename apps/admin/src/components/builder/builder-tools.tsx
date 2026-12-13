'use client';

// What the three builders share in the top bar: «Deshacer», «Rehacer» and
// «Versiones» (a panel with the entity's revision history).
import type { Catalog } from '@dmtx/core';
import type { RevisionKind } from '@dmtx/schemas';
import { RevisionHistory, type DraftRow } from './revision-history';
import { IconButton } from './ui';

export function BuilderTools({ undo, redo, canUndo, canRedo, onVersions }: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; onVersions: () => void }) {
  return (
    <span className="mr-1 flex items-center gap-0.5">
      <IconButton label="Deshacer (⌘Z)" onClick={undo} disabled={!canUndo} path="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      <IconButton label="Rehacer (⇧⌘Z)" onClick={redo} disabled={!canRedo} path="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
      <IconButton label="Versiones" onClick={onVersions} path="M12 8v4l2.5 2.5M3.5 12a8.5 8.5 0 1 0 2.5-6M3 3v4h4" />
    </span>
  );
}

export const VERSIONS_ICON = 'M12 8v4l2.5 2.5M3.5 12a8.5 8.5 0 1 0 2.5-6M3 3v4h4';

const TITLE: Record<RevisionKind, string> = { program: 'Versiones del programa', workout: 'Versiones de la rutina', skill: 'Versiones del skill', block: 'Versiones del bloque', saved_block: 'Versiones del bloque guardado' };

/** What the builders' card shows for «Versiones»: the history, the draft in progress on top. */
export function versionsCard({ kind, ownerId, catalog, draft, onRestored }: { kind: RevisionKind; ownerId: string; catalog: Catalog | null; draft: DraftRow | null; onRestored: () => void }) {
  return { icon: VERSIONS_ICON, title: TITLE[kind], help: draft ? `Editando la v${draft.number}, un borrador` : undefined, body: <RevisionHistory kind={kind} ownerId={ownerId} catalog={catalog} draft={draft} onRestored={onRestored} /> };
}
