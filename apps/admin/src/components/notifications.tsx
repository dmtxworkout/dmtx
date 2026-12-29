'use client';

// What needs the admin's attention, opened by the logo (the sidebar's), which
// shows how many matters are new: the list beside the menu, on any page. Read when
// the portal opens, on moving to another page and on coming back to the tab, at
// most once a minute, and each time it is opened.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { AttentionItem, AttentionKey } from '@dmtx/api-client';
import { api } from '@/lib/api';
import { dayInEcuador, shortDay } from '@/lib/period';
import { cn } from '@/lib/utils';

const PAGE = {
  user: '/usuarios',
  program: '/programas',
  skill: '/skills',
  workout: '/rutinas',
  exercise: '/ejercicios',
} as const;

type Copy = {
  /** Losing money or members: first, in red, and on the logo until it is solved. */
  urgent?: boolean;
  title: (n: number) => string;
  /** What it means, before the names. */
  why: string;
  /** Where it leads when there are several (one leads to itself). */
  all: string;
  /** Each name with its date. */
  dated?: string;
};

const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** In the order they are shown. */
const COPY: Record<AttentionKey, Copy> = {
  no_plans: {
    urgent: true,
    title: () => 'No hay planes activos',
    why: 'Nadie puede suscribirse hasta que actives uno.',
    all: '/configuracion/planes',
  },
  past_due: {
    urgent: true,
    title: (n) => s(n, 'cobro rechazado', 'cobros rechazados'),
    why: 'Se reintenta durante una semana antes de cancelar la suscripción.',
    all: '/cobros?estado=open',
  },
  failed_media: {
    urgent: true,
    title: (n) => s(n, 'archivo no se pudo procesar', 'archivos no se pudieron procesar'),
    why: 'Hay que subirlo otra vez.',
    all: '/biblioteca',
  },
  empty_days: {
    urgent: true,
    title: (n) => s(n, 'programa tiene un día vacío', 'programas tienen un día vacío'),
    why: 'Está publicado y ese día no tiene rutina.',
    all: '/programas',
  },
  leaving: {
    title: (n) => s(n, 'suscriptor canceló', 'suscriptores cancelaron'),
    why: 'Conservan el acceso hasta el final de lo que pagaron.',
    all: '/usuarios',
    dated: 'hasta el',
  },
  trials_ending: {
    title: (n) => s(n, 'prueba está por terminar', 'pruebas están por terminar'),
    why: 'Terminan en menos de 3 días y no hay tarjeta guardada.',
    all: '/usuarios',
    dated: 'el',
  },
  no_cover_workout: { title: (n) => s(n, 'rutina sin portada', 'rutinas sin portada'), why: 'En la app se ve sin imagen.', all: '/rutinas?falta=portada' },
  no_cover_program: { title: (n) => s(n, 'programa sin portada', 'programas sin portada'), why: 'En la app se ve sin imagen.', all: '/programas?falta=portada' },
  no_cover_skill: { title: (n) => s(n, 'skill sin portada', 'skills sin portada'), why: 'En la app se ve sin imagen.', all: '/skills?falta=portada' },
  no_video: {
    title: (n) => s(n, 'ejercicio sin video', 'ejercicios sin video'),
    why: 'El alumno no puede ver cómo se hace.',
    all: '/ejercicios?falta=video',
  },
  no_muscles: {
    title: (n) => s(n, 'ejercicio sin músculos', 'ejercicios sin músculos'),
    why: 'No cuentan en los músculos de sus rutinas.',
    all: '/ejercicios?falta=musculos',
  },
};
const ORDER = Object.keys(COPY) as AttentionKey[];

const Icon = ({ paths, size = 18 }: { paths: string[]; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);
// triangle-alert, circle-alert, circle-check and x
const TRIANGLE = ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'];
const CIRCLE = ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M12 8v4', 'M12 16h.01'];
const CHECK = ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'm9 12 2 2 4-4'];
const CLOSE = ['M18 6 6 18', 'm6 6 12 12'];

/** What was there the last time the list was opened, by matter; kept in this browser. */
type Seen = Partial<Record<AttentionKey, string[]>>;
const SEEN = 'dmtx-notificaciones-vistas';
function readSeen(): Seen {
  try {
    return (JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Seen) ?? {};
  } catch {
    return {};
  }
}
const isNew = (item: AttentionItem, seen: Seen) => item.ids.some((id) => !seen[item.key]?.includes(id));

/** What waits for the admin; the Panel lists its drafts from the same answer. */
export const usePending = () => useQuery({ queryKey: ['pending'], queryFn: () => api.reports.pending(), staleTime: 60_000, refetchOnWindowFocus: true });

export interface Notifications {
  open: boolean;
  toggle: () => void;
  close: () => void;
  /** The number on the logo: the matters with something not seen yet, and the urgent ones until they are solved. */
  count: number;
  items: AttentionItem[] | null;
  failed: boolean;
  /** Whether it has something that was not there the last time. */
  fresh: (item: AttentionItem) => boolean;
}

export function useNotifications(): Notifications {
  const pathname = usePathname();
  const { data, isError, isStale, refetch } = usePending();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  // While it is open, what is new stays marked against what had been seen before.
  const [before, setBefore] = useState(seen);

  const stale = useRef(isStale);
  useEffect(() => {
    stale.current = isStale;
  }, [isStale]);
  useEffect(() => {
    if (stale.current) void refetch();
  }, [pathname, refetch]);

  const close = useCallback(() => setOpen(false), []);
  const toggle = () => {
    setOpen(!open);
    if (open) return;
    setBefore(seen);
    void refetch().then((r) => {
      if (!r.data || r.isError) return;
      const now: Seen = Object.fromEntries(r.data.attention.map((i) => [i.key, i.ids]));
      setSeen(now);
      try {
        localStorage.setItem(SEEN, JSON.stringify(now));
      } catch {
        // Private window or full storage: they will be new again next time.
      }
    });
  };
  const items = data ? [...data.attention].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)) : null;
  return {
    open,
    toggle,
    close,
    count: items?.filter((i) => COPY[i.key].urgent || isNew(i, seen)).length ?? 0,
    items,
    failed: isError,
    fresh: (item) => isNew(item, before),
  };
}

/** The list itself, beside the menu (`left` is where the menu ends). */
export function NotificationPanel({ bell, left }: { bell: Notifications; left: number }) {
  const panel = useRef<HTMLDivElement>(null);
  const { open, close, items } = bell;
  useEffect(() => {
    if (!open) return;
    const from = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      from?.focus();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!panel.current?.contains(t) && !t.closest('[data-bell]')) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, close]);
  if (!open) return null;

  const fresh = items?.filter(bell.fresh) ?? [];
  const rest = items?.filter((i) => !bell.fresh(i)) ?? [];
  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label="Notificaciones"
      tabIndex={-1}
      style={{ left: left + 10 }}
      className="fixed top-3 z-[80] flex max-h-[calc(100dvh-24px)] w-[400px] max-w-[calc(100vw-84px)] flex-col overflow-hidden rounded-xl border border-line-2 bg-surface shadow-[0_24px_64px_-16px_rgba(26,26,23,0.35)] outline-none"
    >
      <div className="flex items-center justify-between border-b border-line py-2.5 pl-[18px] pr-2.5">
        <h2 className="text-[15px] font-bold">Notificaciones</h2>
        <button type="button" onClick={close} aria-label="Cerrar las notificaciones" className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 hover:bg-line-4 hover:text-ink">
          <Icon paths={CLOSE} size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {items?.length ? (
          <>
            {fresh.length > 0 && <Group title="Nuevas" items={fresh} fresh onPick={close} />}
            {rest.length > 0 && <Group title={fresh.length ? 'Siguen pendientes' : 'Pendientes'} items={rest} onPick={close} />}
          </>
        ) : items ? (
          <div className="flex flex-col items-center gap-1 px-6 py-10 text-center text-sm">
            <span className="mb-2 text-[#276b34]">
              <Icon paths={CHECK} size={28} />
            </span>
            <p className="font-semibold">Todo en orden</p>
            <p className="text-[13px] text-ink-3">Aquí aparece lo que necesite tu atención, como un cobro rechazado o un ejercicio sin video.</p>
          </div>
        ) : bell.failed ? (
          <p role="alert" className="px-4 py-10 text-center text-sm text-accent-dark">
            No se pudieron cargar. Ciérralas y vuelve a abrirlas.
          </p>
        ) : (
          <div aria-label="Cargando" className="flex flex-col gap-2 p-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-line-4" />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Group({ title, items, fresh = false, onPick }: { title: string; items: AttentionItem[]; fresh?: boolean; onPick: () => void }) {
  return (
    <section className="pb-1">
      <h3 className="px-2.5 pb-1 pt-2 text-[12px] font-semibold text-ink-3">{title}</h3>
      <ul>
        {items.map((item) => {
          const c = COPY[item.key];
          const only = item.count === 1 ? item.examples[0] : undefined;
          const shown = item.examples.slice(0, 3);
          const rest = item.count - shown.length;
          return (
            <li key={item.key}>
              <Link
                href={only && only.kind !== 'media' ? `${PAGE[only.kind]}/${only.id}` : c.all}
                onClick={onPick}
                className="flex gap-3 rounded-lg px-2.5 py-3 outline-none hover:bg-line-4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', c.urgent ? 'bg-accent text-white' : 'bg-[#fbf0d6] text-[#8a5a00]')}>
                  <Icon paths={c.urgent ? TRIANGLE : CIRCLE} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[13px] leading-snug">
                  <span className="text-sm font-semibold text-ink">{c.title(item.count)}</span>
                  <span className="text-ink-3">{c.why}</span>
                  {shown.length > 0 && (
                    <span className="text-ink-2">
                      {shown.map((e) => (c.dated && e.at ? `${e.name} (${c.dated} ${shortDay(dayInEcuador(e.at))})` : e.name)).join(', ')}
                      {rest > 0 && ` y ${rest}\u00a0más`}
                    </span>
                  )}
                </span>
                {fresh && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent">
                    <span className="sr-only">Nueva</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
