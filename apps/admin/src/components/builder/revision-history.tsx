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
import type { BlockRevisionSnapshot, MovePreview, ProgramRevisionSnapshot, RevisionDetail, RevisionKind, RevisionListItem, SkillRevisionSnapshot, WorkoutRevisionSnapshot } from '@dmtx/schemas';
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

const shortDate = (iso: string) => {
  const d = new Date(iso);
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${d.getDate()} ${months[d.getMonth()]}`;
};

/** The version in progress, as the builder knows it. */
export interface DraftRow {
  number: number;
  /** When it was last saved, or null before the first save. */
  savedAt: string | null;
  /** Edits on screen that the draft does not hold yet. */
  unsaved: boolean;
}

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
  draft = null,
  bare = false,
}: {
  kind: RevisionKind;
  ownerId: string;
  catalog?: Catalog | null;
  /** After «Restaurar»: the entity changed on the server; the page reloads it. */
  onRestored?: () => void;
  className?: string;
  /** The version in progress (the builder's draft), shown above the published ones. */
  draft?: DraftRow | null;
  /** Without the panel frame and title (inside a card screen that already has them). */
  bare?: boolean;
}) {
  const qc = useQueryClient();
  const key = ['revisions', kind, ownerId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => api.revisions.list(kind, ownerId) });
  const [viewing, setViewing] = useState<string | null>(null);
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
  return (
    <Frame>
      {viewing ? (
        <RevisionView kind={kind} ownerId={ownerId} revisionId={viewing} catalog={catalog} onBack={() => setViewing(null)} />
      ) : isLoading ? (
        <div className="text-[13px] text-muted">Cargando…</div>
      ) : !live.length && !trash.length && !draft ? (
        <div className="text-[13px] text-muted">Aún no se ha publicado ninguna versión. Al publicar se guarda la primera.</div>
      ) : (
        <div className="flex flex-col">
          {draft && (
            <div className="flex flex-col gap-1 py-2.5">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-line-3 px-1.5 py-0.5 font-mono text-[12px] font-medium text-ink">v{draft.number}</span>
                <span className="rounded-full bg-[#fdf1e4] px-2 py-0.5 text-[11px] font-semibold text-[#8a4b12]">Borrador</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3">{draft.savedAt ? `guardado ${shortDate(draft.savedAt)}` : 'sin guardar aún'}</span>
              </div>
              <div className="text-[13px] text-ink">La versión que estás editando: es lo que ves en el lienzo.</div>
              <div className="text-[12px] text-ink-3">{draft.unsaved ? 'Hay cambios en la página que el borrador no tiene todavía: «Guardar» los escribe.' : 'Nadie la ve hasta «Publicar».'}</div>
            </div>
          )}
          {live.map((r) => (
            <div key={r.id} className={cn('flex flex-col gap-1 border-t border-line-3 py-2.5', !draft && 'first:border-t-0')}>
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-line-3 px-1.5 py-0.5 font-mono text-[12px] font-medium text-ink">v{r.number}</span>
                {r.live && <span className="rounded-full bg-[#e3f1e8] px-2 py-0.5 text-[11px] font-semibold text-[#1a5c36]">En vivo</span>}
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink-3">
                  {shortDate(r.publishedAt)}
                  {r.publishedBy ? ` · ${r.publishedBy.name}` : ''}
                </span>
                <Button variant="outline" size="sm" onClick={() => setViewing(r.id)}>
                  Ver
                </Button>
                {!r.live && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={restore.isPending}
                    onClick={async () => {
                      if (await confirm({ title: `Restaurar v${r.number}`, message: 'Se publica una versión nueva igual a esta. Nadie cambia de versión por sí solo.', confirmLabel: 'Restaurar' })) restore.mutate(r.id);
                    }}
                  >
                    Restaurar
                  </Button>
                )}
              </div>
              <div className="text-[13px] text-ink">{r.summary.join(' · ')}</div>
              <div className="text-[12px] text-ink-3">
                {n(r.sessions, 'sesión', 'sesiones')}
                {canMove ? ` · ${r.live ? n(r.members, 'persona en curso', 'personas en curso') : n(r.members, 'persona sigue aquí', 'personas siguen aquí')}` : ''}
              </div>
              {!r.live && (
                <div className="mt-1 flex flex-wrap gap-2">
                  {canMove && r.members > 0 && (
                    <Button variant="outline" size="sm" onClick={() => void openMove(r)}>
                      Pasar a la versión en vivo a quienes siguen aquí
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="text-accent-dark" onClick={() => setDeleting(r)}>
                    Eliminar
                  </Button>
                </div>
              )}
            </div>
          ))}
          {trash.length > 0 && (
            <div className="mt-2 flex flex-col gap-1.5 rounded-[10px] bg-line-4 px-3 py-2.5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Eliminadas</div>
              {trash.map((r) => {
                const days = Math.max(0, 30 - Math.floor((Date.now() - new Date(r.deletedAt!).getTime()) / 86_400_000));
                return (
                  <div key={r.id} className="flex items-center gap-2 text-[12px] text-ink-2">
                    <span className="font-mono font-medium">v{r.number}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {r.summary[0]} · se borra en {n(days, 'día', 'días')}
                    </span>
                    <Button variant="outline" size="sm" disabled={recover.isPending} onClick={() => recover.mutate(r.id)}>
                      Recuperar
                    </Button>
                  </div>
                );
              })}
            </div>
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
