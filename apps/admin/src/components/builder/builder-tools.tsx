'use client';

// What the three builders share in the top bar: «Deshacer», «Rehacer» and
// «Versiones» (a panel with the entity's revision history).
import type { Catalog } from '@dmtx/core';
import type { ContentStatus, RevisionKind } from '@dmtx/schemas';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { es } from '@/i18n/es';
import type { VersionMode } from './use-versioning';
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

/** Next to the name: the live status and version («Publicado · v2»), and the version being edited when it is a draft. */
export function VersionBadge({ status, number, mode, nextNumber }: { status: ContentStatus; number: number | null; mode: VersionMode; nextNumber: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <Badge tone={status}>
        {es.status[status]}
        {status === 'published' && number ? ` · v${number}` : ''}
      </Badge>
      {mode === 'draft' && <Badge tone="draft">Editando v{nextNumber} · borrador</Badge>}
    </span>
  );
}

const TITLE: Record<RevisionKind, string> = { program: 'Versiones del programa', workout: 'Versiones de la rutina', skill: 'Versiones del skill', block: 'Versiones del bloque', saved_block: 'Versiones del bloque guardado' };

export function VersionsDialog({ kind, ownerId, catalog, draft, onRestored, onClose }: { kind: RevisionKind; ownerId: string; catalog: Catalog | null; draft?: DraftRow | null; onRestored: () => void; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title={TITLE[kind]} className="max-w-2xl">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <RevisionHistory kind={kind} ownerId={ownerId} catalog={catalog} draft={draft} onRestored={onRestored} />
      </div>
    </Dialog>
  );
}
