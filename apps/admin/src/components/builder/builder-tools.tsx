'use client';

// What the three builders share in the top bar: «Deshacer», «Rehacer» and
// «Versiones» (a panel with the entity's revision history).
import type { Catalog } from '@dmtx/core';
import type { DraftRef, RevisionKind } from '@dmtx/schemas';
import { ExerciseEditBody, ExerciseEditContext, type ExerciseEditRequest } from './block-editor';
import { RevisionHistory, type VersionSource, type VersionTarget } from './revision-history';
import { STATS_ICON } from './stats-dialog';
import { FloatingCard, HEADER_BUTTON, IconButton, type CardCrumb } from './ui';
import { Tooltip } from '@/components/ui/icon-button';
import { ActionsMenu, type ActionItem } from '@/components/ui/actions-menu';
import { cn } from '@/lib/utils';
import { useEffect, useState, type ReactNode } from 'react';

export function BuilderTools({ undo, redo, canUndo, canRedo, onVersions, onStats, onSettings }: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean; onVersions: () => void; /** «Estadísticas» of the entity, between Versiones and Ajustes (the rutina page; a program's or skill's stats are per day or level, on their nodes). */ onStats?: () => void; /** Opens the entity's own card (its settings). */ onSettings?: () => void }) {
  return (
    <span className="mr-1 flex items-center gap-0.5">
      <IconButton label="Deshacer (⌘Z)" onClick={undo} disabled={!canUndo} path="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      <IconButton label="Rehacer (⇧⌘Z)" onClick={redo} disabled={!canRedo} path="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
      <IconButton label="Versiones" onClick={onVersions} path="M12 8v4l2.5 2.5M3.5 12a8.5 8.5 0 1 0 2.5-6M3 3v4h4" />
      {onStats && <IconButton label="Estadísticas" onClick={onStats} path={STATS_ICON} />}
      {onSettings && <IconButton label="Ajustes" onClick={onSettings} path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />}
    </span>
  );
}

export const VERSIONS_ICON = 'M12 8v4l2.5 2.5M3.5 12a8.5 8.5 0 1 0 2.5-6M3 3v4h4';

/** Put this in a card's `menu` where «Historial de versiones» should sit; a menu without it gets the history first. */
export const HISTORY_ITEM: ActionItem = { label: 'Historial de versiones', onSelect: () => {} };

const TITLE: Record<RevisionKind, string> = { program: 'Versiones del programa', workout: 'Versiones de la rutina', skill: 'Versiones del skill', block: 'Versiones del bloque', saved_block: 'Versiones del bloque guardado' };

/** What the builders' card shows for «Versiones»: the history, the draft in progress on top. */
export function versionsCard({ kind, ownerId, catalog, drafts, current, onShow, onCopy, onDeleteDraft, onRestored }: { kind: RevisionKind; ownerId: string; catalog: Catalog | null; drafts: DraftRef[]; current: VersionTarget | null; onShow: (which: VersionTarget) => void; onCopy: (source: VersionSource) => void; onDeleteDraft: (draftId: string) => void; onRestored: () => void }): CardSpec {
  return { icon: VERSIONS_ICON, title: TITLE[kind], help: 'Haz clic en una para verla en el lienzo', body: <RevisionHistory kind={kind} ownerId={ownerId} catalog={catalog} drafts={drafts} current={current} onShow={onShow} onCopy={onCopy} onDeleteDraft={onDeleteDraft} onRestored={onRestored} bare /> };
}

/** What a builder shows in its floating card. */
export interface CardSpec {
  icon: string;
  title: string;
  help?: string;
  body: ReactNode;
  /** The history of what the card edits, opened from a clock in the header on a second screen. */
  history?: { kind: RevisionKind; ownerId: string } | null;
  /** Secondary actions of what the card edits («Usar otra rutina», «Eliminar día»…), under a «···» in the header. */
  menu?: ActionItem[];
  /** Breadcrumbs in the title's place: where we are (the day, its rutina, a variant, a block), each level a way there. */
  crumbs?: CardCrumb[];
  /** A second screen of the builder's own (a variant of the day's rutina), with a way back; the history wins while open. */
  screen?: { title?: ReactNode; crumbs?: CardCrumb[]; body: ReactNode; onBack: () => void; /** The screen's own «···» actions. */ menu?: ActionItem[] } | null;
}

/** The floating card of the three builders: the editor, and its history on a second screen with a way back. */
export function EditorCard({ card, catalog, onClose, onRestored }: { card: CardSpec; catalog: Catalog | null; onClose: () => void; onRestored: () => void }) {
  const [history, setHistory] = useState(false);
  // An exercise opened from a block's text: its form on the second screen, a crumb past the block's.
  const [exercise, setExercise] = useState<ExerciseEditRequest | null>(null);
  const owner = card.history?.ownerId ?? null;
  // Another thing selected: back to its editor.
  useEffect(() => {
    setHistory(false);
    setExercise(null);
  }, [owner, card.title]);
  const historyItem: ActionItem = { label: 'Historial de versiones', onSelect: () => setHistory(true) };
  const own = (card.menu ?? []).filter((it) => it !== HISTORY_ITEM || !!card.history).map((it) => (it === HISTORY_ITEM ? historyItem : it));
  const menuItems: ActionItem[] = card.history && !card.menu?.includes(HISTORY_ITEM) ? [historyItem, ...own] : own;
  const dots = (items: ActionItem[]) => (
    <Tooltip label="Más acciones">
      <ActionsMenu label={<span aria-hidden className="text-[16px] leading-none tracking-wider">···</span>} ariaLabel="Más acciones" chevron={false} size="sm" items={items} menuClassName="w-max min-w-[11rem] max-w-[24rem]" className={cn(HEADER_BUTTON, 'justify-center border-0 bg-transparent px-0 shadow-none')} />
    </Tooltip>
  );
  const back = () => setExercise(null);
  const exerciseScreen = exercise
    ? {
        // The card's crumbs, the last one (the block) now a way back, then the exercise.
        crumbs: card.crumbs ? [...card.crumbs.map((c, i, all) => (i === all.length - 1 ? { ...c, onClick: back } : c)), { label: exercise.name }] : undefined,
        title: card.crumbs ? undefined : exercise.name,
        onBack: back,
        // The form brings its own padding and scroll (as in its dialog): undo the body's and let it fill the card,
        // so its floating «Cambios sin guardar» bar stays in view.
        body: (
          <div className="-mx-5 -mb-6 -mt-4 flex min-h-0 flex-1 flex-col">
            <ExerciseEditBody req={exercise} onDone={back} />
          </div>
        ),
      }
    : null;
  return (
    <ExerciseEditContext.Provider value={setExercise}>
      <FloatingCard
        icon={card.icon}
        title={card.title}
        help={card.help}
        crumbs={card.crumbs}
        onClose={onClose}
        actions={
          // The history is the menu's first entry; the card's own actions follow.
          menuItems.length ? dots(menuItems) : undefined
        }
        screen={
          history && card.history
            ? { title: 'Historial de versiones', onBack: () => setHistory(false), body: <RevisionHistory kind={card.history.kind} ownerId={card.history.ownerId} catalog={catalog} onRestored={onRestored} bare /> }
            : exerciseScreen
              ? exerciseScreen
              : card.screen
                ? { ...card.screen, actions: card.screen.menu?.length ? dots(card.screen.menu) : undefined }
                : null
        }
      >
        {card.body}
      </FloatingCard>
    </ExerciseEditContext.Provider>
  );
}
