'use client';

// «Historial de versiones», the same component for a block, a saved block, a
// rutina, a program and a skill: one row per revision («v3 · 12 dic · Jorge», a
// change summary, the sessions done on it), with «Ver», «Restaurar», «Pasar a
// esta versión a quienes siguen en…» and «Eliminar» (a typed-name confirmation,
// a 30-day trash with «Recuperar»).
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Catalog } from '@dmtx/core';
import { parseRutina } from '@dmtx/core';
import type { BlockRevisionSnapshot, DraftRef, MovePreview, ProgramRevisionSnapshot, RevisionDetail, RevisionKind, RevisionListItem, SkillRevisionSnapshot, WorkoutRevisionSnapshot } from '@dmtx/schemas';
import { PLACE_LABEL } from '@dmtx/schemas';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn, formatDateEs } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { RutinaPreview, previewFrom } from '@/components/rutina-preview';
import { Panel, inputClass } from './ui';

/** A version the canvas can show: the live one, or a draft. */
export type VersionTarget = 'live' | { draftId: string } | { revisionId: string };
/** Where a copy comes from. */
export type VersionSource = 'live' | { draftId: string } | { revisionId: string };
const isDraft = (t: VersionTarget | null | undefined, id: string) => !!t && t !== 'live' && 'draftId' in t && t.draftId === id;
const isRevision = (t: VersionTarget | null | undefined, id: string) => !!t && t !== 'live' && 'revisionId' in t && t.revisionId === id;

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What a revision looked like, for «Ver». */
function Snapshot({ detail, catalog }: { detail: RevisionDetail; catalog: Catalog | null }) {
  if (detail.kind === 'block' || detail.kind === 'saved_block') {
    const s = detail.snapshot as BlockRevisionSnapshot;
    if (!catalog) return <pre className="whitespace-pre-wrap font-mono text-[12px] text-ink-2">{s.sourceText}</pre>;
    return (
      <div className="flex flex-col gap-4">
        <RutinaPreview model={previewFrom(parseRutina(s.sourceText ?? '', { catalog }), s.videoAssetId ? { assetId: s.videoAssetId, seconds: null } : null)} name={s.name ?? undefined} hideHeader />
        <details className="text-[12px] text-ink-3">
          <summary className="cursor-pointer font-semibold">Texto tal cual</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[#1e1e1e] p-3 font-mono text-[12px] text-[#d4d4d4]">{s.sourceText}</pre>
        </details>
      </div>
    );
  }
  if (detail.kind === 'workout') {
    const s = detail.snapshot as WorkoutRevisionSnapshot;
    return (
      <dl className="flex flex-col gap-2 text-[13px]">
        <Line k="Nombre" v={s.name} />
        <Line k="Dificultad" v={es.difficulty[s.difficulty]} />
        <Line k="Lugar" v={PLACE_LABEL[s.place]} />
        <Line k="Bloques" v={s.blocks.map((b) => b.name ?? (b.section === 'warmup' ? 'Calentamiento' : b.section === 'cooldown' ? 'Estiramiento' : 'Bloque')).join(' · ') || '—'} />
      </dl>
    );
  }
  if (detail.kind === 'program') {
    const s = detail.snapshot as ProgramRevisionSnapshot;
    const weeks = Math.max(0, ...s.days.map((d) => d.week + 1));
    return (
      <dl className="flex flex-col gap-2 text-[13px]">
        <Line k="Nombre" v={s.name} />
        <Line k="Dificultad" v={es.difficulty[s.difficulty]} />
        <Line k="Lugar" v={PLACE_LABEL[s.place]} />
        <Line k="Semanas" v={String(weeks)} />
        {Array.from({ length: weeks }, (_, w) => (
          <Line key={w} k={`Semana ${w + 1}`} v={s.days.filter((d) => d.week === w).map((d) => (d.isRestDay ? 'Descanso' : d.workoutId ? 'Rutina' : 'Vacío')).join(' · ')} />
        ))}
      </dl>
    );
  }
  const s = detail.snapshot as SkillRevisionSnapshot;
  return (
    <dl className="flex flex-col gap-2 text-[13px]">
      <Line k="Nombre" v={s.name} />
      {s.levels.map((l) => (
        <Line key={l.levelId} k={`Nivel ${l.position + 1}`} v={`${l.name}${l.unlockGoals.length ? ` · ${l.unlockGoals.map((g) => `${g.exerciseName} ${g.value}`).join(', ')}` : ''}`} />
      ))}
    </dl>
  );
}
const Line = ({ k, v }: { k: string; v: string }) => (
  <div className="flex gap-3">
    <dt className="w-28 shrink-0 font-mono text-[11px] uppercase tracking-wider text-muted">{k}</dt>
    <dd className="min-w-0 text-ink">{v}</dd>
  </div>
);

export function RevisionHistory({
  kind,
  ownerId,
  catalog = null,
  onRestored,
  className,
  drafts = [],
  bare = false,
  current = null,
  onShow,
  onCopy,
  onDeleteDraft,
}: {
  kind: RevisionKind;
  ownerId: string;
  catalog?: Catalog | null;
  /** After «Restaurar»: the entity changed on the server; the page reloads it. */
  onRestored?: () => void;
  className?: string;
  /** The versions in progress (the entity's drafts), shown above the published ones. */
  drafts?: DraftRef[];
  /** Without the panel frame and title (inside a card screen that already has them). */
  bare?: boolean;
  /** Which version the canvas shows now (highlighted); a click on another one switches. */
  current?: VersionTarget | null;
  onShow?: (which: VersionTarget) => void;
  /** «Copiar»: a new version in progress from a draft, the published version or an older one (programs, rutinas, skills). */
  onCopy?: (source: VersionSource) => void;
  /** A draft's bin. */
  onDeleteDraft?: (draftId: string) => void;
}) {
  const qc = useQueryClient();
  const key = ['revisions', kind, ownerId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => api.revisions.list(kind, ownerId) });
  const [viewing, setViewing] = useState<string | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [deleting, setDeleting] = useState<RevisionListItem | null>(null);
  const [moving, setMoving] = useState<{ rev: RevisionListItem; preview: MovePreview } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const failed = (e: unknown) => toast(e instanceof Error ? e.message : es.app.error, 'error');

  const restore = useMutation({
    mutationFn: (revisionId: string) => api.revisions.restore(kind, ownerId, revisionId),
    onSuccess: () => {
      toast('Versión restaurada: se publicó una nueva a partir de ella');
      refresh();
      onRestored?.();
    },
    onError: failed,
  });
  const recover = useMutation({
    mutationFn: (revisionId: string) => api.revisions.recover(kind, ownerId, revisionId),
    onSuccess: () => {
      toast('Versión recuperada');
      refresh();
    },
    onError: failed,
  });
  const move = useMutation({
    mutationFn: (revisionId: string) => api.revisions.move(kind as 'program' | 'skill', ownerId, revisionId),
    onSuccess: (r) => {
      toast(`${n(r.moved, 'persona pasó', 'personas pasaron')} a la versión en vivo`);
      setMoving(null);
      refresh();
    },
    onError: failed,
  });
  const openMove = async (rev: RevisionListItem) => {
    try {
      const preview = await api.revisions.movePreview(kind as 'program' | 'skill', ownerId, rev.id);
      setMoving({ rev, preview });
    } catch (e) {
      failed(e);
    }
  };

  const list = data?.revisions ?? [];
  const live = list.filter((r) => !r.deletedAt);
  const trash = list.filter((r) => r.deletedAt);
  const canMove = kind === 'program' || kind === 'skill';
  const Frame = bare ? ({ children }: { children: ReactNode }) => <div className={cn('flex flex-col', className)}>{children}</div> : ({ children }: { children: ReactNode }) => <Panel title="Historial de versiones" className={className}>{children}</Panel>;

  /** One row: «Versión 3 · Publicado», when and by whom; the actions show on hover. */
  const row = ({ key, number, title, badge, meta, members = 0, selected, onOpen, actions }: { key: string; number?: number; title?: string; badge?: ReactNode; meta: string; /** Members on this version (programs and skills): a small badge. */ members?: number; selected: boolean; onOpen?: () => void; actions: { label: string; path: string; onClick: () => void; danger?: boolean; disabled?: boolean }[] }) => (
    <div key={key} className={cn('group relative flex items-center gap-3 rounded-[12px] border px-3.5 py-2.5 transition-colors', selected ? 'border-line-2 bg-line-4' : 'border-transparent hover:bg-surface-2')}>
      <button type="button" onClick={onOpen} disabled={!onOpen} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left disabled:cursor-default">
        <span className="flex items-center gap-2">
          <span className="text-[14px] font-semibold text-ink">{title ?? `Versión ${number}`}</span>
          {badge}
          {members > 0 && (
            <span title="Personas que siguen esta versión" className="flex items-center gap-1 rounded-full bg-line-4 px-2 py-0.5 text-[11px] font-semibold text-ink-2">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              {n(members, 'usuario', 'usuarios')}
            </span>
          )}
        </span>
        <span className="text-[12px] text-ink-3">{meta}</span>
      </button>
      {actions.length > 0 && (
        <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {actions.map((a) => (
            <button key={a.label} type="button" title={a.label} aria-label={a.label} onClick={a.onClick} disabled={a.disabled} className={cn('flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-line-4 hover:text-ink disabled:pointer-events-none disabled:opacity-35', a.danger && 'hover:text-accent-dark')}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={a.path} />
              </svg>
            </button>
          ))}
        </span>
      )}
    </div>
  );
  const when = (iso: string) => `${formatDateEs(iso)}, ${new Date(iso).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}`;
  const P = { copy: 'M8 8h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1zM16 8V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h4', trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6', restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', move: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6' };
  const badge = (text: string, tone: 'live' | 'draft') => <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', tone === 'live' ? 'bg-[#e3f1e8] text-[#1a5c36]' : 'bg-[#fdf1e4] text-[#8a4b12]')}>{text}</span>;

  return (
    <Frame>
      {viewing ? (
        <RevisionView kind={kind} ownerId={ownerId} revisionId={viewing} catalog={catalog} onBack={() => setViewing(null)} />
      ) : showTrash ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setShowTrash(false)} className="flex h-7 items-center gap-1 rounded-md pr-2 text-[13px] font-medium text-ink-3 hover:bg-surface-2 hover:text-ink">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
              Todas las versiones
            </button>
          </div>
          <p className="text-[12.5px] text-ink-3">Una versión eliminada queda 30 días en la papelera y después se borra del todo, con sus sesiones y progreso.</p>
          <div className="-mx-1 flex flex-col gap-1">
            {trash.length === 0 && <p className="px-3.5 py-2 text-[13px] text-muted">No queda ninguna.</p>}
            {trash.map((r) => {
              const days = Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deletedAt!).getTime()) / 86_400_000));
              return (
                <div key={r.id} className="flex items-center gap-3 rounded-[12px] px-3.5 py-2.5 hover:bg-surface-2">
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[14px] font-semibold text-ink">Versión {r.number}</span>
                    <span className="text-[12px] text-ink-3">Se borra en {n(days, 'día', 'días')}</span>
                  </span>
                  <Button variant="outline" size="sm" disabled={recover.isPending} onClick={() => recover.mutate(r.id)}>
                    Recuperar
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      ) : isLoading ? (
        <div className="text-[13px] text-muted">Cargando…</div>
      ) : !live.length && !trash.length && !drafts.length ? (
        <div className="text-[13px] text-muted">Aún no se ha publicado ninguna versión. Al publicar se guarda la primera.</div>
      ) : (
        <div className="-mx-1 flex flex-col gap-1">
          {drafts.map((d) =>
            row({
              key: d.id,
              title: d.name,
              meta: `Última edición ${when(d.updatedAt)}${d.updatedBy ? ` por ${d.updatedBy.name}` : ''}`,
              selected: isDraft(current, d.id),
              onOpen: onShow && !isDraft(current, d.id) ? () => onShow({ draftId: d.id }) : undefined,
              actions: [
                ...(onCopy ? [{ label: 'Copiar como versión nueva', path: P.copy, onClick: () => onCopy({ draftId: d.id }) }] : []),
                ...(onDeleteDraft ? [{ label: 'Eliminar versión', path: P.trash, onClick: () => onDeleteDraft(d.id), danger: true }] : []),
              ],
            }),
          )}
          {live.map((r) =>
            row({
              key: r.id,
              number: r.number,
              badge: r.live ? badge('Publicado', 'live') : undefined,
              meta: `Publicada ${when(r.publishedAt)}${r.publishedBy ? ` por ${r.publishedBy.name}` : ''}`,
              members: canMove ? r.members : 0,
              selected: r.live ? current === 'live' : isRevision(current, r.id),
              // Older versions open on the canvas too when the builder can show them; a block's history shows the snapshot here.
              onOpen: r.live ? (onShow && current !== 'live' ? () => onShow('live') : undefined) : onShow ? (isRevision(current, r.id) ? undefined : () => onShow({ revisionId: r.id })) : () => setViewing(r.id),
              actions: r.live
                ? onCopy
                  ? [{ label: 'Copiar como versión nueva', path: P.copy, onClick: () => onCopy('live') }]
                  : []
                : [
                    ...(canMove && r.members > 0 ? [{ label: 'Pasar a la versión publicada a quienes siguen aquí', path: P.move, onClick: () => void openMove(r) }] : []),
                    onCopy
                      ? { label: 'Copiar como versión nueva', path: P.copy, onClick: () => onCopy({ revisionId: r.id }) }
                      : {
                          // Blocks have no versions in progress: restoring publishes a copy of this one at once.
                          label: 'Restaurar: publicar una versión nueva igual a esta',
                          path: P.restore,
                          onClick: async () => {
                            if (await confirm({ title: `Restaurar la versión ${r.number}`, message: 'Se publica una versión nueva igual a esta. Nadie cambia de versión por sí solo.', confirmLabel: 'Restaurar' })) restore.mutate(r.id);
                          },
                        },
                    { label: 'Eliminar versión', path: P.trash, onClick: () => setDeleting(r), danger: true },
                  ],
            }),
          )}
          {trash.length > 0 && (
            <button type="button" onClick={() => setShowTrash(true)} className="mt-2 self-start px-3.5 text-[12.5px] font-medium text-ink-3 underline-offset-2 hover:text-ink hover:underline">
              {n(trash.length, 'versión eliminada', 'versiones eliminadas')}
            </button>
          )}
        </div>
      )}

      {deleting && data && (
        <DeleteDialog
          kind={kind}
          ownerId={ownerId}
          rev={deleting}
          name={`${data.name} v${deleting.number}`}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            refresh();
          }}
        />
      )}
      {moving && (
        <Dialog open onClose={() => setMoving(null)} title={`Pasar a la versión en vivo a quienes siguen en la v${moving.rev.number}`} className="max-w-lg">
          <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px] text-ink-2">
            <p>
              {n(moving.preview.total, 'persona sigue', 'personas siguen')} esta versión.
              {kind === 'program' ? ` ${moving.preview.same} siguen en el mismo día · ${moving.preview.advance} avanzan · ${moving.preview.finish} terminan.` : ' Los niveles que ya tienen abiertos se conservan.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setMoving(null)}>
                Cancelar
              </Button>
              <Button disabled={move.isPending} onClick={() => move.mutate(moving.rev.id)}>
                Pasarlas a la versión en vivo
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </Frame>
  );
}

/** «Ver»: what a version looked like, in the place of the list, with a way back. */
function RevisionView({ kind, ownerId, revisionId, catalog, onBack }: { kind: RevisionKind; ownerId: string; revisionId: string; catalog: Catalog | null; onBack: () => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['revision', kind, ownerId, revisionId], queryFn: () => api.revisions.get(kind, ownerId, revisionId) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="flex h-7 items-center gap-1 rounded-md pr-2 text-[13px] font-medium text-ink-3 hover:bg-surface-2 hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          Todas las versiones
        </button>
        {data && <span className="ml-auto text-[12px] text-ink-3">v{data.number} · {formatDateEs(data.publishedAt)}</span>}
      </div>
      {isLoading || !data ? <div className="text-[13px] text-muted">Cargando…</div> : <Snapshot detail={data} catalog={catalog} />}
    </div>
  );
}

function DeleteDialog({ kind, ownerId, rev, name, onClose, onDone }: { kind: RevisionKind; ownerId: string; rev: RevisionListItem; name: string; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState('');
  const [members, setMembers] = useState<'move' | 'end'>('move');
  const canMove = kind === 'program' || kind === 'skill';
  const remove = useMutation({
    mutationFn: () => api.revisions.remove(kind, ownerId, rev.id, { confirm: typed, members }),
    onSuccess: () => {
      toast('Versión eliminada. Está en la papelera 30 días.');
      onDone();
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const ok = typed.trim().toLowerCase() === name.toLowerCase();
  return (
    <Dialog open onClose={onClose} title={`Eliminar ${name}`} className="max-w-lg">
      <div className="flex flex-col gap-4 px-5 py-4 text-[13.5px] text-ink-2">
        <p>
          Tiene {n(rev.sessions, 'sesión', 'sesiones')}
          {canMove ? ` y ${n(rev.members, 'persona la sigue', 'personas la siguen')}` : ''}. Esto borra sus sesiones, marcas y progreso de esta versión. Queda 30 días en la papelera; después se borra del todo.
        </p>
        {canMove && rev.members > 0 && (
          <div className="flex flex-col gap-2">
            {(
              [
                ['move', `Pasar a las ${rev.members} a la versión en vivo y eliminar`],
                ['end', kind === 'program' ? 'Terminar su programa y eliminar' : 'Dejar su progreso oculto y eliminar'],
              ] as const
            ).map(([v, label]) => (
              <label key={v} className={cn('flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2', members === v ? 'border-ink' : 'border-line-2')}>
                <input type="radio" name="members" checked={members === v} onChange={() => setMembers(v)} />
                <span className="text-ink">{label}</span>
              </label>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-ink">
            Escribe <span className="font-mono">{name}</span> para confirmar
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className={inputClass} autoFocus />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="destructive" disabled={!ok || remove.isPending} onClick={() => remove.mutate()}>
            Eliminar versión
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
