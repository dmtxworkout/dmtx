'use client';

// Rutina editor. The structure (format, sections, blocks, exercises) is written
// as text in the rutina notation and parsed live by @dmtx/core; everything
// else (name, status, difficulty, media) lives in the header + settings drawer.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_STATUS, DIFFICULTY } from '@dmtx/schemas';
import type { BlockSection, CoverCrop, CreateWorkoutInput, Program, ProgramDayInput, ReusableBlock, Skill, SkillLevelInput, Workout } from '@dmtx/schemas';
import {
  Catalog,
  goalLine,
  goalsFrom,
  parseRutina,
  serializeRutina,
  toWorkoutInput,
  type CompletionExtra,
  estimateDurationSeconds,
  joinSections,
  splitSections,
  type SectionTexts,
} from '@dmtx/core';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { MediaField } from '@/components/media-field';
import { RichTextField } from '@/components/rich-text';
import { ExerciseForm } from '@/components/exercise-form';
import { useUnsavedChanges } from '@/components/unsaved-changes';
import { useUploads } from '@/lib/uploads';
import { toast } from '@/components/ui/toast';
import { RutinaTextEditor, type InsertGroup, type InsertKind, type RutinaEditorApi } from '@/components/rutina-text-editor';
import { ExerciseMediaContext, RutinaPreview, previewFrom, type ExerciseMedia } from '@/components/rutina-preview';
import { KindIcon } from '@/components/kind-icon';
import { Tour, type TourStep } from '@/components/ui/tour';
import { RutinaGuide } from '@/components/rutina-guide';
import { SkillGoals, goalProblem, rutinaExercises } from '@/components/skill-goals';
import { WorkoutMuscles } from '@/components/workout-muscles';
import { Loader } from '@/components/ui/gorilla-loader';



const SECTION_TAB: Record<BlockSection, string> = { main: 'Rutina', warmup: 'Calentamiento', cooldown: 'Estiramiento', goal: 'Objetivo' };
const EMPTY_SECTIONS: SectionTexts = { warmup: '', main: '', cooldown: '', goal: '' };
// Each of the three sections is written as text or carries a video; the
// choice is kept apart from the video itself so a tab can be switched to
// «Video» before any file is chosen.
type VideoSection = 'warmup' | 'main' | 'cooldown';
const VIDEO_SECTIONS: VideoSection[] = ['warmup', 'main', 'cooldown'];
type SectionVideos = Record<VideoSection, string | null>;
type SectionDurations = Record<VideoSection, number | null>;
const EMPTY_VIDEOS: SectionVideos = { warmup: null, main: null, cooldown: null };
const EMPTY_DURATIONS: SectionDurations = { warmup: null, main: null, cooldown: null };
/** A section has content when it has a written rutina, a video, or both. */
const sectionHasContent = (secs: SectionTexts, videos: SectionVideos, sec: VideoSection) => !!videos[sec] || !!secs[sec].trim();
const videosOf = (videos: SectionVideos) => ({
  videoAssetId: videos.main,
  warmupVideoAssetId: videos.warmup,
  cooldownVideoAssetId: videos.cooldown,
});
const PLACEHOLDER = 'Escribe la rutina como en papel, o pulsa + para insertar una plantilla o un bloque reutilizable…';

// ---- Text helpers ----------------------------------------------------------

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Templates are snippets: each ${…} is a placeholder the editor highlights and
// Tab jumps between, so nothing comes pre-filled (no made-up exercises or times).
type Template = { id: string; title: string; desc: string; text: string };
const TEMPLATES: Template[] = [
  {
    id: 'amrap',
    title: 'AMRAP clásico',
    desc: 'Máximas rondas de un circuito en un tiempo.',
    text: `AMRAP \${minutos} min
  \${reps} \${ejercicio}
  \${reps 2} \${ejercicio 2}
  \${reps 3} \${ejercicio 3}
`,
  },
  {
    id: 'emom',
    title: 'EMOM por intervalos',
    desc: 'Cada intervalo un grupo de trabajo distinto, rotando.',
    text: `EMOM \${intervalos} x \${segundos}s
  intervalo 1:
    \${reps} \${ejercicio}
  intervalo 2:
    \${reps 2} \${ejercicio 2}
`,
  },
  {
    id: 'fuerza',
    title: 'Fuerza',
    desc: 'Series × reps con carga, tempo y descanso.',
    text: `Fuerza
  \${ejercicio} \${series}x\${reps} @\${carga} desc \${descanso}
  \${ejercicio 2} \${series 2}x\${reps 2}
`,
  },
  {
    id: 'partes',
    title: 'For time con partes',
    desc: 'Varias partes seguidas, cada una con su formato.',
    text: `For time cap \${minutos} min
  \${rondas} rondas
    \${reps} \${ejercicio}
    \${reps 2} \${ejercicio 2}

AMRAP \${minutos 2} min
  \${reps 3} \${ejercicio 3}
`,
  },
  {
    id: 'tabata',
    title: 'Tabata',
    desc: 'Trabajo y descanso fijos, los ejercicios rotan.',
    text: `Tabata \${rondas} x \${trabajo}/\${descanso}
  \${ejercicio}
  \${ejercicio 2}
`,
  },
];

// ---- Programs: a calendar in weeks, every day a rutina of its own -----------

/** Another version of a day's rutina (e.g. «Casa»): its own text, the day's videos. */
type DayVariant = { id: string | null; label: string; sections: SectionTexts };
type DayState = {
  id: string | null;
  isRestDay: boolean;
  sections: SectionTexts;
  videos: SectionVideos;
  durations: SectionDurations;
  /** The day's own version's name, once it has others. */
  baseLabel: string;
  variants: DayVariant[];
};
const emptyDay = (): DayState => ({
  id: null,
  isRestDay: false,
  sections: { ...EMPTY_SECTIONS },
  videos: { ...EMPTY_VIDEOS },
  durations: { ...EMPTY_DURATIONS },
  baseLabel: '',
  variants: [],
});
const copyDay = (d: DayState): DayState => ({
  ...d,
  id: null,
  sections: { ...d.sections },
  videos: { ...d.videos },
  durations: { ...d.durations },
  variants: d.variants.map((v) => ({ ...v, id: null, sections: { ...v.sections } })),
});
const dayHasContent = (d: DayState) => VIDEO_SECTIONS.some((sec) => sectionHasContent(d.sections, d.videos, sec));
/** What the day's main section holds, in words (tooltips). */
const dayKindLabel = (d: DayState) => {
  const video = !!d.videos.main;
  const text = !!d.sections.main.trim();
  return video && text ? 'video y rutina' : video ? 'video' : 'rutina';
};
const dayLabel = (i: number) => `${es.programs.day} ${i + 1}`;
// Programs are written in whole weeks of seven days, numbered from the first (week 2 starts at día 8).
/** The class video's name per section: «+ Agregar calentamiento en video», «Estiramiento en video · 6:41». */
const SECTION_VIDEO_LABEL: Record<VideoSection, string> = {
  main: 'Rutina en video',
  warmup: 'Calentamiento en video',
  cooldown: 'Estiramiento en video',
};
const HATCH = 'repeating-linear-gradient(135deg,#f0ece4 0 5px,#e6e1d7 5px 10px)';

/**
 * One bar for the program's calendar: a "Semana N" dropdown (switch week,
 * duplicate or remove one, add an empty one) and the seven days of that week
 * as cells — click selects the day the editor shows, drag moves a day within
 * the week. A dot marks a day with content; hatched cells are rest days.
 */
function WeekStrip({
  days,
  active,
  onSelect,
  onMove,
  onAddWeek,
  onDuplicateWeek,
  onRemoveWeek,
}: {
  days: DayState[];
  active: number;
  onSelect: (i: number) => void;
  onMove: (from: number, to: number) => void;
  onAddWeek: () => void;
  onDuplicateWeek: (week: number) => void;
  onRemoveWeek: (week: number) => void;
}) {
  const weeks = Math.ceil(days.length / 7);
  const week = Math.floor(active / 7);
  const dragFrom = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [confirmWeek, setConfirmWeek] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) {
      setConfirmWeek(null);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const weekHasContent = (w: number) => days.slice(w * 7, w * 7 + 7).some((d) => d.isRestDay || dayHasContent(d));
  const uploads = useUploads();
  const uploadingVideo = (d: DayState) =>
    VIDEO_SECTIONS.some(
      (sec) => !!d.videos[sec] && uploads.some((u) => u.assetId === d.videos[sec] && (u.status === 'uploading' || u.status === 'processing')),
    );
  return (
    <div className="flex items-center gap-1.5">
      <div ref={menuRef} className="relative mr-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] hover:bg-surface-3',
            open ? 'bg-surface-3 text-ink' : 'text-ink-2',
          )}
          title="Semana del programa"
        >
          <span className="font-semibold text-ink">
            {es.programs.week} {week + 1}
          </span>
          <span className="text-muted">de {weeks}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-ink-3">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {open && (
          <div className="absolute left-0 top-full z-20 mt-1 w-80 rounded-xl border border-line-2 bg-surface p-1 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]">
            {Array.from({ length: weeks }).map((_, w) => (
              <div
                key={w}
                className={cn(
                  'group flex items-center gap-1 rounded-lg pl-2.5 pr-1 text-[13px]',
                  week === w ? 'bg-accent-tint text-accent-dark' : 'text-ink-2 hover:bg-surface-2',
                )}
              >
                {confirmWeek === w ? (
                  <>
                    <span className="min-w-0 flex-1 truncate py-1.5 text-[13px] text-ink-2">
                      ¿Eliminar la semana {w + 1}{weekHasContent(w) ? ' y sus días' : ''}?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmWeek(null);
                        setOpen(false);
                        onRemoveWeek(w);
                      }}
                      className="rounded-md bg-accent-dark px-2 py-1 text-[12px] font-semibold text-white hover:opacity-90"
                    >
                      Eliminar
                    </button>
                    <button type="button" onClick={() => setConfirmWeek(null)} className="rounded px-1.5 py-1 text-[13px] text-faint-2 hover:text-ink" aria-label="Cancelar">
                      ✕
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(w * 7);
                        setOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                    >
                      <span className="truncate font-semibold">
                        {es.programs.week} {w + 1}
                      </span>
                      <span className="font-mono text-[10px] text-muted">
                        {es.programs.day.toLowerCase()}s {w * 7 + 1}–{w * 7 + 7}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateWeek(w);
                        setOpen(false);
                      }}
                      className="rounded px-1.5 py-1 text-[11px] font-semibold text-faint-2 opacity-0 hover:bg-surface-3 hover:text-ink group-hover:opacity-100"
                      title="Inserta una copia de esta semana a continuación"
                    >
                      Duplicar
                    </button>
                    {weeks > 1 && (
                      <button
                        type="button"
                        onClick={() => setConfirmWeek(w)}
                        className="rounded px-1 py-1 text-faint-2 opacity-0 hover:text-accent-dark group-hover:opacity-100"
                        title="Eliminar la semana"
                        aria-label="Eliminar semana"
                      >
                        ✕
                      </button>
                    )}
                  </>
                )}
              </div>
            ))}
            <div className="my-1 h-px bg-line-3" />
            <button
              type="button"
              onClick={() => {
                onAddWeek();
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold text-accent-dark hover:bg-accent-tint"
            >
              <span className="w-3 text-center">+</span>
              {es.programs.newWeek}
            </button>
            <p className="px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-muted">
              Siete días por semana. «Duplicar» inserta una copia de la semana justo después; la nueva empieza vacía.
            </p>
          </div>
        )}
      </div>
      {Array.from({ length: 7 }).map((_, j) => {
        const i = week * 7 + j;
        const d = days[i];
        if (!d) return null;
        const has = dayHasContent(d);
        const isActive = active === i;
        return (
          <button
            key={i}
            type="button"
            draggable
            onClick={() => onSelect(i)}
            onDragStart={(e) => {
              dragFrom.current = i;
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (dragFrom.current === null) return;
              e.preventDefault();
              setOver((o) => (o === i ? o : i));
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom.current !== null) onMove(dragFrom.current, i);
              dragFrom.current = null;
              setOver(null);
            }}
            onDragEnd={() => {
              dragFrom.current = null;
              setOver(null);
            }}
            title={`${dayLabel(i)} · ${d.isRestDay ? es.programs.restDay.toLowerCase() : !has ? 'vacío' : uploadingVideo(d) ? 'video subiendo…' : dayKindLabel(d)}`}
            className={cn(
              'flex h-10 w-12 shrink-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-md border font-mono leading-none',
              // The cell names its day (counted from the program's first); dashed = empty, hatched = rest, filled = has content.
              d.isRestDay ? 'border-line-2 text-muted' : has ? 'border-line-3 bg-surface-3 text-ink' : 'border-dashed border-line-2 bg-surface text-faint-2',
              // Selected: the same accent border and ring on any kind of day, which keeps its own fill.
              isActive ? 'border-solid border-accent font-semibold text-ink ring-2 ring-accent/25' : 'hover:border-line-3 hover:text-ink',
              uploadingVideo(d) && 'animate-pulse',
              over === i && dragFrom.current !== i && 'ring-2 ring-accent/40',
            )}
            style={d.isRestDay ? { background: HATCH } : undefined}
          >
            <span className="text-[9px] uppercase tracking-wider opacity-70">{es.programs.day}</span>
            <span className="text-[13px] font-semibold">{i + 1}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Initial text: an existing rutina serialized; a new one starts empty (templates are offered in the editor). */
function initialText(workout: Workout | undefined, catalog: Catalog): string {
  if (!workout) return '';
  // The text as it was written (comments included); regenerate only for data without it.
  return workout.sourceText ?? serializeRutina(workout, catalog);
}

// ---- Component --------------------------------------------------------------

export function RutinaForm({
  workout,
  block,
  skill,
  program,
}: {
  workout?: Workout;
  /** A saved block: the same editor on one piece of text (null → a new block). */
  block?: ReusableBlock | null;
  /** A skill: its levels are the tabs, each with an "Objetivo" section (null → a new skill). */
  skill?: Skill | null;
  /** A program: weeks of days, each day a rutina picked from the strip above the editor (null → a new program). */
  program?: Program | null;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  // A saved block ("bloque reutilizable") is plain rutina text with a name: the
  // same editor and preview, one tab (no warmup/cooldown), no versions,
  // settings or status.
  const blockMode = block !== undefined;
  // A skill ("habilidad") is a rutina per level: the version tabs become the
  // levels, each one with an extra "Objetivo" section whose lines are the
  // marks that unlock the next level.
  const skillMode = skill !== undefined;
  // A program ("programa") is a calendar in whole weeks: every day is a rutina
  // of its own (structured or a video) or a rest day, chosen from the week
  // strip above the editor. Each day's rutina is saved as a workout owned by
  // the program.
  const programMode = program !== undefined;
  const basePath = blockMode ? '/bloques' : skillMode ? '/habilidades' : programMode ? '/programas' : '/rutinas';
  const listTitle = blockMode ? es.reusableBlocks.title : skillMode ? es.skills.title : programMode ? es.programs.title : es.workouts.title;
  const newLabel = blockMode ? 'Nuevo bloque' : skillMode ? es.skills.new : programMode ? es.programs.new : es.workouts.new;
  const isNew = blockMode ? !block : skillMode ? !skill : programMode ? !program : !workout;
  const levelWord = skillMode ? 'nivel' : 'variante';
  const [nameError, setNameError] = useState(false);

  const [name, setName] = useState(workout?.name ?? block?.name ?? skill?.name ?? program?.name ?? '');
  const [description, setDescription] = useState(workout?.description ?? skill?.description ?? program?.description ?? '');
  const [difficulty, setDifficulty] = useState(workout?.difficulty ?? skill?.difficulty ?? program?.difficulty ?? 'beginner');
  const [status, setStatus] = useState(workout?.status ?? skill?.status ?? program?.status ?? 'draft');
  const initialVideos: SectionVideos = {
    warmup: workout?.warmupVideoAssetId ?? null,
    main: workout?.videoAssetId ?? null,
    cooldown: workout?.cooldownVideoAssetId ?? null,
  };
  const [videosState, setVideosState] = useState<SectionVideos>(initialVideos);
  const [durationsState, setDurationsState] = useState<SectionDurations>({ ...EMPTY_DURATIONS });
  // A new rutina asks for name + type in one dialog, then opens the editor.
  const [createOpen, setCreateOpen] = useState(!workout && !blockMode && !skill && !program);
  // Muscles added by hand to a rutina (all a video-only one has); the rest come from its exercises.
  const [extraMuscles, setExtraMuscles] = useState<string[]>(() => (workout?.muscles ?? []).filter((m) => m.manual).map((m) => m.muscleId));
  const [thumbnailAssetId, setThumbnailAssetId] = useState<string | null>(
    workout?.thumbnailAssetId ?? skill?.thumbnailAssetId ?? program?.thumbnailAssetId ?? null,
  );
  // The optional vertical cover, and whether it leads the app's home.
  const [posterAssetId, setPosterAssetId] = useState<string | null>(
    workout?.posterAssetId ?? skill?.posterAssetId ?? program?.posterAssetId ?? null,
  );
  // How each cover is framed (the part the app shows); null shows it centred.
  const [thumbnailCrop, setThumbnailCrop] = useState<CoverCrop | null>(workout?.thumbnailCrop ?? skill?.thumbnailCrop ?? program?.thumbnailCrop ?? null);
  const [posterCrop, setPosterCrop] = useState<CoverCrop | null>(workout?.posterCrop ?? skill?.posterCrop ?? program?.posterCrop ?? null);
  const [featured, setFeatured] = useState(workout?.featured ?? skill?.featured ?? program?.featured ?? false);
  // A program's optional trailer, and whether members may start it from any day.
  const [trailerAssetId, setTrailerAssetId] = useState<string | null>(program?.trailerAssetId ?? null);
  const [startAnyDay, setStartAnyDay] = useState(program?.startAnyDay ?? true);
  // Program days: a new program starts with one empty week.
  const [days, setDays] = useState<DayState[]>(() =>
    programMode
      ? program?.days.length
        ? (() => {
            const loaded = program.days.map((d): DayState => {
              const videos: SectionVideos = { warmup: d.warmupVideoAssetId, main: d.videoAssetId, cooldown: d.cooldownVideoAssetId };
              return {
                id: d.id,
                isRestDay: d.isRestDay,
                sections: splitSections(d.sourceText),
                videos,
                durations: { ...EMPTY_DURATIONS },
                baseLabel: d.variantLabel ?? '',
                variants: d.variants.map((v) => ({ id: v.id, label: v.label, sections: splitSections(v.sourceText) })),
              };
            });
            // Always whole weeks: pad the last one with empty days.
            const pad = (7 - (loaded.length % 7)) % 7;
            return [...loaded, ...Array.from({ length: pad }, emptyDay)];
          })()
        : Array.from({ length: 7 }, emptyDay)
      : [],
  );
  const [activeDay, setActiveDay] = useState(0);
  const activeDayState: DayState | undefined = programMode ? days[activeDay] : undefined;
  const setDay = (i: number, patch: Partial<DayState>) => setDays((ds) => ds.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  const moveDay = (from: number, to: number) => {
    if (from === to) return;
    setDays((ds) => {
      const next = [...ds];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      return next;
    });
    setActiveDay(to);
  };
  const addWeek = () => {
    setDays((ds) => [...ds, ...Array.from({ length: 7 }, emptyDay)]);
    setActiveDay(days.length);
  };
  const duplicateWeek = (w: number) =>
    setDays((ds) => [...ds.slice(0, (w + 1) * 7), ...ds.slice(w * 7, (w + 1) * 7).map(copyDay), ...ds.slice((w + 1) * 7)]);
  const removeWeek = (w: number) => {
    setDays((ds) => ds.filter((_, i) => Math.floor(i / 7) !== w));
    setActiveDay((a) => (Math.floor(a / 7) === w ? Math.max(0, w * 7 - 7) : a > w * 7 ? a - 7 : a));
  };
  // In program mode the sections' videos (and what the editor shows) belong to the active day.
  const videos = activeDayState ? activeDayState.videos : videosState;
  const durations = activeDayState ? activeDayState.durations : durationsState;
  const setVideo = (sec: VideoSection, id: string | null) =>
    programMode ? setDay(activeDay, { videos: { ...videos, [sec]: id } }) : setVideosState((v) => ({ ...v, [sec]: id }));
  // Read from Stream by the media field, for the duration shown while editing (the API stores its own from the asset).
  const setVideoDuration = (sec: VideoSection, secs: number | null) =>
    programMode ? setDay(activeDay, { durations: { ...durations, [sec]: secs } }) : setDurationsState((v) => ({ ...v, [sec]: secs }));
  const videoSeconds = VIDEO_SECTIONS.reduce((n, sec) => n + (videos[sec] ? (durations[sec] ?? 0) : 0), 0);
  // Every day's videos are read (and their poster frames fetched) up front, so changing day shows its video at once.
  const dayVideoIds = programMode ? [...new Set(days.flatMap((d) => VIDEO_SECTIONS.map((sec) => d.videos[sec])).filter((v): v is string => !!v))].join(',') : '';
  useEffect(() => {
    for (const id of dayVideoIds ? dayVideoIds.split(',') : []) {
      void qc
        .prefetchQuery({ queryKey: ['media-view', id], queryFn: () => api.media.view(id), staleTime: 5 * 60 * 1000, retry: false })
        .then(() => {
          const a = qc.getQueryData<{ status: string; thumbnailUrl: string | null }>(['media-view', id]);
          if (a?.status === 'ready' && a.thumbnailUrl) new Image().src = a.thumbnailUrl;
        });
    }
  }, [dayVideoIds, qc]);
  // Which page fills the editor's place: the editor, a program's weeks at a glance, or the settings.
  const [view, setView] = useState<'editor' | 'weeks' | 'settings'>('editor');
  const settingsOpen = view === 'settings';
  const [guideOpen, setGuideOpen] = useState(false);
  const [blockModal, setBlockModal] = useState<{ name: string; text: string } | null>(null);
  const editorApi = useRef<RutinaEditorApi | null>(null);
  // A missing exercise is created from the editor with the full exercise form;
  // a recognised one is edited the same way (hover card or Cmd/Ctrl+click).
  const [newExercise, setNewExercise] = useState<{ name: string } | null>(null);
  const [editExerciseId, setEditExerciseId] = useState<string | null>(null);
  const editExerciseQ = useQuery({
    queryKey: ['exercise', editExerciseId],
    queryFn: () => api.exercises.get(editExerciseId!),
    enabled: !!editExerciseId,
  });
  const editorHost = useRef<HTMLDivElement>(null);

  const { data: exList } = useQuery({
    queryKey: ['exercises', 'all'],
    queryFn: () => api.exercises.list({ pageSize: 500, archived: 'all' }),
  });
  const catalog = useMemo(
    () => new Catalog((exList?.data ?? []).map((e) => ({ id: e.id, name: e.name, aliases: e.aliases, archived: !!e.archivedAt }))),
    [exList],
  );
  const catalogReady = !!exList;
  const exerciseMuscles = useMemo(() => new Map((exList?.data ?? []).map((e) => [e.id, e.muscleIds])), [exList]);

  // The rutina text, one piece per section (each section is a tab). Seeded once
  // the catalog is available (names come from it).
  const [sections, setSections] = useState<SectionTexts | null>(null);
  const [activeSection, setActiveSection] = useState<BlockSection>('main');
  useEffect(() => {
    if (sections === null && catalogReady && !createOpen) {
      setSections(
        blockMode
          ? { ...EMPTY_SECTIONS, main: block?.text ?? '' }
          : skillMode
            ? splitSections(skill?.levels[0]?.sourceText ?? '')
            : programMode
              ? { ...EMPTY_SECTIONS }
              : splitSections(initialText(workout, catalog)),
      );
    }
  }, [sections, catalogReady, createOpen, workout, catalog, blockMode, block, skillMode, skill, programMode]);

  // Variants (RX / Escalada / …): versions of the whole rutina, switched from
  // the tab bar. Each is a full rutina row linked to this one; loaded once the
  // catalog is ready, saved/created/removed alongside the base on "Guardar".
  type VariantTab = { id: string | null; label: string; sections: SectionTexts };
  const [baseLabel, setBaseLabel] = useState(workout?.variantLabel ?? skill?.levels[0]?.name ?? (skillMode ? 'Nivel 1' : ''));
  // In skill mode the base tab is level 1 (this is its id); the "variants" are the other levels.
  const [baseLevelId, setBaseLevelId] = useState<string | null>(skill?.levels[0]?.id ?? null);
  const [variants, setVariants] = useState<VariantTab[] | null>(
    skillMode
      ? (skill?.levels ?? []).slice(1).map((l) => ({ id: l.id, label: l.name, sections: splitSections(l.sourceText) }))
      : workout?.variants?.length
        ? null
        : [],
  );
  const [removedVariantIds, setRemovedVariantIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState(0); // 0 = base, n = variants[n-1]
  const [tabDialog, setTabDialog] = useState<{ mode: 'add' | 'rename'; index: number; label: string } | null>(null);
  // Renaming and deleting happen in the row itself: Enter / ✓ saves, Escape / ✕ cancels.
  const [renaming, setRenaming] = useState<{ index: number; label: string } | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState<number | null>(null);
  const commitRename = () => {
    if (!renaming) return;
    renameTab(renaming.index, renaming.label.trim());
    setRenaming(null);
  };
  // The "Versión" dropdown in the tab bar: closes on an outside click or Escape.
  const [versionOpen, setVersionOpen] = useState(false);
  const versionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!versionOpen) {
      setRenaming(null);
      setConfirmingRemove(null);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (!versionRef.current?.contains(e.target as Node)) setVersionOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVersionOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [versionOpen]);
  useEffect(() => {
    if (variants !== null || !catalogReady || !workout?.variants?.length) return;
    let cancelled = false;
    Promise.all(workout.variants.map((v) => api.workouts.get(v.id)))
      .then((rows) => {
        if (cancelled) return;
        setVariants(
          rows.map((w) => ({
            id: w.id,
            label: w.variantLabel ?? '',
            sections: splitSections(w.sourceText ?? serializeRutina(w, catalog)),
          })),
        );
      })
      .catch((e) => toast(e instanceof Error ? e.message : es.app.error, 'error'));
    return () => {
      cancelled = true;
    };
  }, [variants, catalogReady, workout, catalog]);
  // In a program the versions are the active day's (its rutina's); elsewhere the rutina's or the skill's levels.
  const tabs: VariantTab[] = activeDayState ? activeDayState.variants : (variants ?? []);
  const shownBaseLabel = activeDayState ? activeDayState.baseLabel : baseLabel;
  const versionList = [
    { id: 'base', label: shownBaseLabel.trim() || (skillMode ? 'Nivel 1' : 'Principal') },
    ...tabs.map((v, i) => ({ id: v.id ?? `new-${i}`, label: v.label })),
  ];
  // A day starts on its own version.
  const [tabDay, setTabDay] = useState(activeDay);
  if (tabDay !== activeDay) {
    setTabDay(activeDay);
    setActiveTab(0);
  }
  const activeVariant = activeTab > 0 ? tabs[activeTab - 1] : undefined;
  const activeSections = activeVariant ? activeVariant.sections : activeDayState ? activeDayState.sections : (sections ?? EMPTY_SECTIONS);
  /** Change the active day's versions (program mode). */
  const setDayVariants = (fn: (vs: DayVariant[]) => DayVariant[]) =>
    setDays((ds) => ds.map((d, i) => (i === activeDay ? { ...d, variants: fn(d.variants) } : d)));
  const value = activeSections[activeSection];
  /** Set one section's text in the active version (or day). */
  const setSectionText = (sec: BlockSection, v: string) => {
    if (programMode && activeTab > 0)
      setDayVariants((vs) => vs.map((t, i) => (i === activeTab - 1 ? { ...t, sections: { ...t.sections, [sec]: v } } : t)));
    else if (programMode) setDays((ds) => ds.map((d, i) => (i === activeDay ? { ...d, sections: { ...d.sections, [sec]: v } } : d)));
    else if (activeTab === 0) setSections((sc) => ({ ...(sc ?? EMPTY_SECTIONS), [sec]: v }));
    else setVariants((vs) => (vs ?? []).map((t, i) => (i === activeTab - 1 ? { ...t, sections: { ...t.sections, [sec]: v } } : t)));
  };
  const setValue = (v: string) => setSectionText(activeSection, v);
  /** Replace an exercise name (as a whole word, accents and case ignored) in every section of every version; returns the lines changed. */
  const renameInTexts = (oldName: string, newName: string): number => {
    let changed = 0;
    const target = fold(oldName.trim());
    const isWord = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
    const renameLine = (line: string): string => {
      // Walk the folded line for the name; splice the raw line at the same offsets
      // (folding keeps the length, since it only strips combining marks per char).
      const folded = [...line].map((ch) => fold(ch) || ch);
      const raw = [...line];
      let out = '';
      let i = 0;
      let hit = false;
      while (i < raw.length) {
        const slice = folded.slice(i, i + [...target].length).join('');
        if (slice === target && !isWord(folded[i - 1]) && !isWord(folded[i + [...target].length])) {
          out += newName;
          i += [...target].length;
          hit = true;
        } else {
          out += raw[i];
          i += 1;
        }
      }
      if (hit) changed += 1;
      return out;
    };
    const renameSections = (sc: SectionTexts): SectionTexts => {
      const next = { ...sc };
      for (const key of Object.keys(next) as (keyof SectionTexts)[]) {
        next[key] = next[key].split('\n').map(renameLine).join('\n');
      }
      return next;
    };
    // Computed from the current values (not inside the state updaters, which
    // React runs later) so the count is known right away for the toast.
    if (sections) setSections(renameSections(sections));
    if (variants) setVariants(variants.map((v) => ({ ...v, sections: renameSections(v.sections) })));
    if (programMode)
      setDays(days.map((d) => ({ ...d, sections: renameSections(d.sections), variants: d.variants.map((v) => ({ ...v, sections: renameSections(v.sections) })) })));
    return changed;
  };
  // The whole rutina (all sections) of the active version, as one document.
  const doc = useMemo(() => joinSections(activeSections), [activeSections]);
  const editorReady = sections !== null && variants !== null;
  const addVariant = (label: string) => {
    const copy = { id: null, label, sections: { ...activeSections } };
    if (programMode) setDayVariants((vs) => [...vs, copy]);
    else setVariants((vs) => [...(vs ?? []), copy]);
    setActiveTab(tabs.length + 1);
  };
  const removeVariant = (index: number) => {
    const v = tabs[index];
    if (!v) return;
    // A program's day versions go with the save (the ones not sent are deleted).
    if (programMode) setDayVariants((vs) => vs.filter((_, i) => i !== index));
    else {
      if (v.id) setRemovedVariantIds((ids) => [...ids, v.id!]);
      setVariants((vs) => (vs ?? []).filter((_, i) => i !== index));
    }
    setActiveTab((t) => (t > index + 1 ? t - 1 : t === index + 1 ? 0 : t));
  };
  /** Remove a tab of the version list (0 = base). In skill mode level 1 can go too: the next level takes its place. */
  const removeTab = (i: number) => {
    if (i > 0) return removeVariant(i - 1);
    const next = tabs[0];
    if (!next) return;
    setBaseLabel(next.label);
    setBaseLevelId(next.id);
    setSections(next.sections);
    setVariants((vs) => (vs ?? []).slice(1));
    setActiveTab(0);
  };
  /** Levels are ordered: drop the tab at `from` so it lands at `to` (both in the version list). */
  const moveTab = (from: number, to: number) => {
    if (from === to) return;
    const all = [{ id: baseLevelId, label: baseLabel, sections: sections ?? EMPTY_SECTIONS }, ...tabs];
    const [moved] = all.splice(from, 1);
    all.splice(to, 0, moved!);
    setBaseLabel(all[0]!.label);
    setBaseLevelId(all[0]!.id);
    setSections(all[0]!.sections);
    setVariants(all.slice(1));
    setActiveTab(to);
  };
  // Drag and drop in the level list (native HTML5: the list is short). The
  // source index lives in a ref: dragover fires before any re-render.
  const dragFromRef = useRef<number | null>(null);
  const [dragFrom, setDragFromState] = useState<number | null>(null);
  const setDragFrom = (i: number | null) => {
    dragFromRef.current = i;
    setDragFromState(i);
  };
  const [dragOver, setDragOver] = useState<number | null>(null);
  const renameTab = (index: number, label: string) => {
    if (programMode) {
      if (index === 0) setDay(activeDay, { baseLabel: label });
      else setDayVariants((vs) => vs.map((t, i) => (i === index - 1 ? { ...t, label } : t)));
    } else if (index === 0) setBaseLabel(label);
    else setVariants((vs) => (vs ?? []).map((t, i) => (i === index - 1 ? { ...t, label } : t)));
  };
  // Undo/redo buttons follow the editor's history (re-rendered on every change).
  const canUndo = editorApi.current?.canUndo() ?? false;
  const canRedo = editorApi.current?.canRedo() ?? false;

  // Preview, duration and saving read the whole document; the editor's
  // diagnostics follow the active tab alone (its line numbers).
  const parsed = useMemo(() => parseRutina(doc, { catalog }), [doc, catalog]);
  const parsedTab = useMemo(() => parseRutina(value, { catalog }), [value, catalog]);

  // Where a class video can go: every rutina section (not a reusable block, a skill level or the goal tab).
  const classVideoSlot = !blockMode && !skillMode && activeSection !== 'goal';
  // Each section is configured as written or as video (it may have both): a toggle in the tab bar
  // switches the editor's space between the text and the section's video.
  const [sectionModes, setSectionModes] = useState<Partial<Record<BlockSection, 'text' | 'video'>>>({});
  const sectionVideo = classVideoSlot ? videos[activeSection as VideoSection] : null;
  const hasText = !!activeSections[activeSection]?.trim();
  const editMode: 'text' | 'video' = !classVideoSlot ? 'text' : (sectionModes[activeSection] ?? (sectionVideo && !hasText ? 'video' : 'text'));
  const sectionToggle = classVideoSlot ? (
    <div data-tour="class-video" className="flex items-center rounded-md border border-line-2 bg-surface p-0.5" role="tablist" aria-label="Configurar la sección">
      {(
        [
          ['text', 'Escrita', hasText],
          ['video', 'Video', !!sectionVideo],
        ] as const
      ).map(([mode, label, filled]) => (
        <button
          key={mode}
          type="button"
          role="tab"
          aria-selected={editMode === mode}
          onClick={() => setSectionModes((m) => ({ ...m, [activeSection]: mode }))}
          className={cn(
            'flex h-6 items-center gap-1.5 rounded px-2.5 text-[12px] font-medium',
            editMode === mode ? 'bg-ink text-white' : 'text-ink-3 hover:text-ink',
          )}
        >
          <KindIcon kind={mode} className={editMode === mode ? 'opacity-90' : 'opacity-70'} />
          {label}
          <span className={cn('h-1.5 w-1.5 rounded-full', filled ? 'bg-green-500' : editMode === mode ? 'bg-white/30' : 'bg-line-2')} aria-hidden />
        </button>
      ))}
    </div>
  ) : null;
  const videoPanel = classVideoSlot ? (
    <div className="flex h-full flex-col items-center overflow-y-auto bg-surface-3 px-6 py-8">
      <div className="flex w-full max-w-[640px] flex-col gap-3">
        <div>
          <p className="text-[14px] font-bold text-ink">{SECTION_VIDEO_LABEL[activeSection as VideoSection]}</p>
          <p className="text-[12.5px] text-ink-3">
            Opcional. Una clase completa que el usuario puede seguir{hasText ? ' en lugar de la versión escrita' : ''}. Haz clic en el video para verlo y configurar sus subtítulos.
          </p>
        </div>
        <MediaField
          key={`${programMode ? `day-${activeDay}` : 'rutina'}-${activeSection}`}
          hideLabel
          kind="video"
          label={SECTION_VIDEO_LABEL[activeSection as VideoSection]}
          value={videos[activeSection as VideoSection]}
          onChange={(id) => setVideo(activeSection as VideoSection, id)}
          onDuration={(secs) => setVideoDuration(activeSection as VideoSection, secs)}
        />
      </div>
    </div>
  ) : null;
  // Each exercise's demo media, for the preview's thumbnails (guided mode shows them).
  const exerciseMedia = useMemo<ExerciseMedia>(
    () => new Map((exList?.data ?? []).map((e) => [e.id, { thumbnailAssetId: e.thumbnailAssetId, demoVideoAssetId: e.demoVideoAssetId }])),
    [exList],
  );
  // ---- First-run tutorial ----------------------------------------------------
  // The first time an admin opens the rutina (or program) editor, a step-by-step
  // tour: write a short rutina, see it in the preview, meet the sections and the
  // optional class video. Seen once per browser; the Guía replays it.
  const TOUR_KEY = 'dmtx.tour.rutina-editor.v1';
  const [tourOpen, setTourOpen] = useState(false);
  const tourWanted = !blockMode && !skillMode && editorReady && !createOpen;
  useEffect(() => {
    if (!tourWanted) return;
    try {
      if (!window.localStorage.getItem(TOUR_KEY)) setTourOpen(true);
    } catch {
      // Storage blocked: no automatic tour (the Guía still offers it).
    }
  }, [tourWanted]);
  const closeTour = useCallback(() => {
    setTourOpen(false);
    try {
      window.localStorage.setItem(TOUR_KEY, '1');
    } catch {
      // ignore
    }
  }, []);
  // The steps read the live editor through a ref (they are built once).
  const tourState = useRef({ main: '', mainVideo: null as string | null, section: 'main' as BlockSection });
  tourState.current = { main: (activeSections.main ?? '').trim(), mainVideo: videos.main, section: activeSection };
  const tourExercise = (exList?.data ?? []).find((e) => !e.archivedAt)?.name ?? 'Sentadilla';
  const tourSetValue = useRef(setValue);
  tourSetValue.current = setValue;
  const tourSteps = useMemo<TourStep[]>(
    () => [
      {
        title: programMode ? 'Así se arma un programa' : 'Así se crea una rutina',
        body: (
          <>
            En un minuto: escribes una rutina corta, ves cómo la verá el usuario y conoces la clase en video. Puedes
            saltarlo cuando quieras y repetirlo desde la Guía.
          </>
        ),
      },
      {
        target: 'editor',
        title: 'Escribe la rutina como en una pizarra',
        body: (
          <>
            Una cosa por línea: primero el formato, luego cada ejercicio con su cantidad, con sangría. Prueba con:
            <pre className="mt-2 rounded-md bg-surface-2 px-2.5 py-2 font-mono text-[12px] leading-5 text-ink">
              {`AMRAP 10 min
  10 ${tourExercise}`}
            </pre>
            Mientras escribes, el editor sugiere ejercicios del catálogo.
          </>
        ),
        done: () => tourState.current.main.split('\n').filter((l) => l.trim()).length >= 2,
        action: {
          label: 'Escríbelo por mí',
          run: () => {
            setActiveSection('main');
            tourSetValue.current(`AMRAP 10 min\n  10 ${tourExercise}\n`);
          },
        },
      },
      {
        target: 'preview',
        title: 'Así lo verá el usuario',
        body: (
          <>
            La vista previa se actualiza mientras escribes. Es una rutina <strong className="font-semibold">guiada</strong>: la app
            lleva al usuario ejercicio por ejercicio y cada ejercicio muestra su propio video de demostración, el que
            tiene guardado en Ejercicios. Un hueco punteado junto a un ejercicio significa que aún no tiene video.
          </>
        ),
      },
      {
        target: 'sections',
        title: 'Calentamiento y estiramiento',
        body: (
          <>
            Cada pestaña es una parte de la rutina. Rutina es la principal; Calentamiento y Estiramiento son opcionales y
            se escriben igual. El icono de cada pestaña dice qué tiene: una lista si está escrita, un play si tiene clase en video.
          </>
        ),
      },
      {
        target: 'class-video',
        title: 'Clase en video (opcional)',
        body: (
          <>
            Además de escribirla, una sección puede tener una clase completa en video. No hace falta: los ejercicios ya
            tienen sus videos. Si la sección tiene las dos, el usuario elige al empezar entre <strong className="font-semibold">ver la clase</strong> o
            hacerla <strong className="font-semibold">guiada</strong>. Pruébalo: cambia a «Video» y elige uno de la biblioteca o súbelo.
          </>
        ),
        done: () => !!tourState.current.mainVideo,
      },
      {
        target: 'guide',
        title: 'La Guía',
        body: (
          <>
            Todo lo demás (formatos, rondas, descansos, cargas, el menú +) está en la Guía, con ejemplos. Desde ahí
            también puedes repetir este tutorial. Cuando termines, guarda con ⌘S o con el botón Guardar.
          </>
        ),
      },
    ],
    // Built once per mode and exercise name; live values come through refs.
    [programMode, tourExercise],
  );

  const previewModel = useMemo(() => previewFrom(parsed, { videos, durations }, blockMode), [parsed, videos, durations, blockMode]);


  // Estimated on the fly, as the API stores it on save: per section, the
  // video's length when it has one (how long the class runs), else the text's estimate.
  const textBlocks = useMemo(() => (parsed.blocks.length ? toWorkoutInput(parsed).blocks : []), [parsed]);
  const textSeconds = VIDEO_SECTIONS.reduce((n, sec) => {
    if (videos[sec]) return n;
    const own = textBlocks.filter((b) => b.section === sec);
    return n + (own.length ? (estimateDurationSeconds(own) ?? 0) : 0);
  }, 0);
  const estimatedSeconds = textSeconds + videoSeconds || null;
  const durationLabel = estimatedSeconds ? `${Math.ceil(estimatedSeconds / 60)} min` : null;

  // ---- Saved blocks + other rutinas as suggestions ---------------------------
  const blocksQ = useQuery({
    queryKey: ['reusable-blocks', 'all'],
    queryFn: () => api.reusableBlocks.list({ pageSize: 200 }),
  });
  const rutinasQ = useQuery({
    queryKey: ['workouts', 'suggest'],
    queryFn: () => api.workouts.list({ pageSize: 200 }),
  });
  const extras = useMemo<CompletionExtra[]>(
    () => [
      { kind: 'template', items: TEMPLATES.map((t) => ({ id: t.id, name: t.title })) },
      { kind: 'block', items: (blocksQ.data?.data ?? []).map((sn) => ({ id: sn.id, name: sn.name })) },
      {
        kind: 'rutina',
        items: (rutinasQ.data?.data ?? [])
          .filter((w) => w.id !== workout?.id && w.isGuided)
          .map((w) => ({ id: w.id, name: w.name })),
      },
    ],
    [blocksQ.data, rutinasQ.data, workout?.id],
  );
  // The "+" menu in the gutter: the same things, grouped and described.
  const inserts = useMemo<InsertGroup[]>(
    () => [
      { kind: 'template', title: 'Plantillas', items: TEMPLATES.map((t) => ({ id: t.id, title: t.title, desc: t.desc })) },
      {
        kind: 'block',
        title: 'Bloques reutilizables',
        items: (blocksQ.data?.data ?? []).map((sn) => ({ id: sn.id, title: sn.name })),
      },
      {
        kind: 'rutina',
        title: 'Rutinas',
        items: (rutinasQ.data?.data ?? [])
          .filter((w) => w.id !== workout?.id && w.isGuided)
          .map((w) => ({ id: w.id, title: w.name })),
      },
    ],
    [blocksQ.data, rutinasQ.data, workout?.id],
  );
  const insertBlock = async (kind: InsertKind, id: string): Promise<string | null> => {
    if (kind === 'template') return TEMPLATES.find((t) => t.id === id)?.text ?? null;
    if (kind === 'block') return blocksQ.data?.data.find((sn) => sn.id === id)?.text ?? null;
    const src = await api.workouts.get(id);
    // Another rutina's main section, as written (its parts included).
    return serializeRutina({ blocks: src.blocks.filter((b) => b.section === 'main') }, catalog).replace(/\s+$/, '');
  };
  const createBlock = useMutation({
    mutationFn: (args: { name: string; text: string }) => api.reusableBlocks.create(args),
    onSuccess: (sn) => {
      qc.invalidateQueries({ queryKey: ['reusable-blocks'] });
      setBlockModal(null);
      toast(`Bloque reutilizable: ${sn.name}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  const titleCase = (s: string) => s.trim().replace(/^\p{L}/u, (c) => c.toUpperCase());

  // ---- Save -----------------------------------------------------------------
  // The payload for one version's sections; metadata is shared by base and variants.
  const payloadFor = (secs: SectionTexts, variant: { ofId: string; label: string } | null): CreateWorkoutInput => {
    // The sections written as text go as text + blocks; the videos by id (the API derives type and duration).
    const tabText = joinSections(secs);
    const structure = toWorkoutInput(parseRutina(tabText, { catalog }));
    return {
      name,
      description: description || null,
      format: structure.format ?? null,
      sourceText: tabText || null,
      difficulty,
      status,
      thumbnailAssetId,
      posterAssetId,
      thumbnailCrop,
      posterCrop,
      featured,
      ...videosOf(videos),
      variantOfId: variant?.ofId ?? null,
      variantLabel: variant ? variant.label : baseLabel.trim() || null,
      extraMuscleIds: extraMuscles,
      blocks: structure.blocks,
    };
  };
  const saveBlock = useMutation({
    mutationFn: async () => {
      const input = { name: name.trim(), text: (sections ?? EMPTY_SECTIONS).main.replace(/\s+$/, '') + '\n' };
      return block ? api.reusableBlocks.update(block.id, input) : api.reusableBlocks.create(input);
    },
    onSuccess: (saved) => {
      setBaseline({ ...currentRef.current });
      qc.setQueryData(['reusable-block', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['reusable-blocks'] });
      toast('Bloque reutilizable');
      if (!block) router.replace(`/bloques/${saved.id}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  // A skill: every tab is a level with its own rutina (text + structure) and
  // the goals parsed from its "Objetivo" section.
  const levelPayload = (id: string | null, label: string, secs: SectionTexts, index: number): SkillLevelInput => {
    const text = joinSections(secs);
    const parsed = parseRutina(text, { catalog });
    const structure = toWorkoutInput(parsed);
    return {
      id: id ?? undefined,
      name: label.trim() || `Nivel ${index + 1}`,
      sourceText: text,
      format: structure.format,
      blocks: structure.blocks,
      unlockGoals: goalsFrom(parsed),
    };
  };
  const saveSkill = useMutation({
    mutationFn: async () => {
      const levels = [
        levelPayload(baseLevelId, baseLabel, sections ?? EMPTY_SECTIONS, 0),
        ...tabs.map((t, i) => levelPayload(t.id, t.label, t.sections, i + 1)),
      ];
      const input = { name: name.trim(), description: description || null, difficulty, status, thumbnailAssetId, posterAssetId, thumbnailCrop, posterCrop, featured, levels };
      return skill ? api.skills.update(skill.id, input) : api.skills.create(input);
    },
    onSuccess: (saved) => {
      // The server assigns ids to new levels; keep the texts as edited.
      const first = saved.levels[0];
      setBaseLevelId(first?.id ?? null);
      const rest = saved.levels.slice(1).map((l, i) => ({ id: l.id, label: l.name, sections: tabs[i]?.sections ?? splitSections(l.sourceText) }));
      setVariants(rest);
      setRemovedVariantIds([]);
      setBaseline({ ...currentRef.current, variants: rest });
      qc.setQueryData(['skill', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['skills'] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast('Habilidad guardada');
      if (!skill) router.replace(`${basePath}/${saved.id}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  // A program: every day is a rutina (written, video, or both per section) owned by it.
  const dayPayload = (d: DayState): ProgramDayInput => {
    const text = joinSections(d.sections);
    const structure = !d.isRestDay ? toWorkoutInput(parseRutina(text, { catalog })) : null;
    return {
      id: d.id ?? undefined,
      isRestDay: d.isRestDay,
      sourceText: text || null,
      format: structure?.format ?? null,
      blocks: structure?.blocks ?? [],
      ...(d.isRestDay
        ? { videoAssetId: null, warmupVideoAssetId: null, cooldownVideoAssetId: null }
        : videosOf(d.videos)),
      variantLabel: d.variants.length ? d.baseLabel.trim() || null : null,
      variants: d.isRestDay
        ? []
        : d.variants.map((v) => {
            const vText = joinSections(v.sections);
            const vStructure = toWorkoutInput(parseRutina(vText, { catalog }));
            return { id: v.id ?? undefined, label: v.label.trim() || 'Versión', sourceText: vText || null, format: vStructure.format ?? null, blocks: vStructure.blocks };
          }),
    };
  };
  const saveProgram = useMutation({
    mutationFn: async () => {
      const input = { name: name.trim(), description: description || null, difficulty, status, thumbnailAssetId, posterAssetId, thumbnailCrop, posterCrop, featured, trailerAssetId, startAnyDay, days: days.map(dayPayload) };
      return program ? api.programs.update(program.id, input) : api.programs.create(input);
    },
    onSuccess: (saved) => {
      // The server assigns ids to new days; keep the texts as edited.
      const next = days.map((d, i) => ({
        ...d,
        id: saved.days[i]?.id ?? d.id,
        variants: d.variants.map((v, j) => ({ ...v, id: saved.days[i]?.variants[j]?.id ?? v.id })),
      }));
      setDays(next);
      setBaseline({ ...currentRef.current, days: next.map((d) => ({ ...d, durations: EMPTY_DURATIONS })) });
      qc.setQueryData(['program', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['programs'] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast('Programa guardado');
      if (!program) router.replace(`${basePath}/${saved.id}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  const save = useMutation({
    mutationFn: async () => {
      const basePayload = payloadFor(sections ?? EMPTY_SECTIONS, null);
      const saved = workout ? await api.workouts.update(workout.id, basePayload) : await api.workouts.create(basePayload);
      // Variants: create the new ones, update the rest, drop the removed.
      const savedVariants: VariantTab[] = [];
      for (const v of tabs) {
        const p = payloadFor(v.sections, { ofId: saved.id, label: v.label });
        const row = v.id ? await api.workouts.update(v.id, p) : await api.workouts.create(p);
        savedVariants.push({ id: row.id, label: v.label, sections: v.sections });
      }
      await Promise.all(removedVariantIds.map((id) => api.workouts.remove(id)));
      return { saved, savedVariants };
    },
    onSuccess: ({ saved, savedVariants }) => {
      setVariants(savedVariants);
      setRemovedVariantIds([]);
      setBaseline({ ...current, variants: savedVariants });
      qc.setQueryData(['workout', saved.id], { ...saved, variants: savedVariants.map((v) => ({ id: v.id, label: v.label })) });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      qc.invalidateQueries({ queryKey: ['workout-refs'] });
      toast('Rutina guardada');
      if (!workout) router.replace(`${basePath}/${saved.id}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });

  // ---- Unsaved changes (Shopify-style bar) ----------------------------------
  // Everything "Guardar" sends, as one comparable snapshot. The baseline is
  // taken once the editor is ready and again after each successful save.
  type Snapshot = {
    name: string;
    description: string;
    difficulty: typeof difficulty;
    status: typeof status;
    thumbnailAssetId: string | null;
    posterAssetId: string | null;
    thumbnailCrop: CoverCrop | null;
    posterCrop: CoverCrop | null;
    featured: boolean;
    trailerAssetId: string | null;
    startAnyDay: boolean;
    extraMuscles: string[];
    videos: SectionVideos;
      baseLabel: string;
    sections: SectionTexts;
    variants: VariantTab[];
    days: DayState[];
  };
  const current: Snapshot = {
    name,
    description,
    difficulty,
    status,
    thumbnailAssetId,
    posterAssetId,
    thumbnailCrop,
    posterCrop,
    featured,
    trailerAssetId,
    startAnyDay,
    extraMuscles,
    videos: videosState,
    baseLabel,
    sections: sections ?? EMPTY_SECTIONS,
    variants: tabs,
    // The durations the media fields report are display-only: not a change.
    days: days.map((d) => ({ ...d, durations: EMPTY_DURATIONS })),
  };
  const [baseline, setBaseline] = useState<Snapshot | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    if (baseline === null && editorReady) setBaseline(currentRef.current);
  }, [baseline, editorReady]);
  const dirty = baseline !== null && (JSON.stringify(current) !== JSON.stringify(baseline) || removedVariantIds.length > 0);
  const discard = () => {
    if (isNew) {
      router.push(basePath);
      return;
    }
    if (!baseline) return;
    setName(baseline.name);
    setDescription(baseline.description);
    setDifficulty(baseline.difficulty);
    setStatus(baseline.status);
    setThumbnailAssetId(baseline.thumbnailAssetId);
    setPosterAssetId(baseline.posterAssetId);
    setThumbnailCrop(baseline.thumbnailCrop);
    setPosterCrop(baseline.posterCrop);
    setFeatured(baseline.featured);
    setTrailerAssetId(baseline.trailerAssetId);
    setStartAnyDay(baseline.startAnyDay);
    setExtraMuscles(baseline.extraMuscles);
    setVideosState(baseline.videos);
    setBaseLabel(baseline.baseLabel);
    setSections(baseline.sections);
    setVariants(baseline.variants);
    setDays(baseline.days);
    setRemovedVariantIds([]);
    setActiveTab((t) => Math.min(t, baseline.variants.length));
    setActiveDay((d) => Math.min(d, Math.max(0, baseline.days.length - 1)));
  };
  // Save / discard bar, ⌘S, navigation guard (shared with the exercise form).
  const doSaveRef = useRef<() => void>(() => {});
  const { bar: unsavedBar, guardNav, shake: shakeBar } = useUnsavedChanges({
    dirty,
    saving: save.isPending || saveBlock.isPending || saveSkill.isPending || saveProgram.isPending,
    onSave: () => doSaveRef.current(),
    onDiscard: discard,
    canSave: editorReady,
  });

  const doSave = () => {
    if (!name.trim()) {
      setNameError(true);
      // The name is edited in Ajustes (a reusable block keeps it in the header).
      if (!blockMode) setView('settings');
      return;
    }
    setNameError(false);
    if (programMode) {
      for (let i = 0; i < days.length; i += 1) {
        const d = days[i]!;
        if (d.isRestDay) continue;
        {
          const p = parseRutina(joinSections(d.sections), { catalog });
          const errors = p.diagnostics.filter((x) => x.severity === 'error');
          if (errors.length) {
            setActiveDay(i);
            setActiveSection(p.lines[errors[0]!.line]?.section ?? 'main');
            toast(
              <>
                {errors.length === 1 ? 'Hay 1 línea con error' : `Hay ${errors.length} líneas con error`} en <strong className="font-extrabold">{dayLabel(i)}</strong>. Corrígelo antes de guardar.
              </>,
              'error',
            );
            shakeBar();
            return;
          }
        }
        // A published program can't have a day with nothing in it: write it or make it a rest day.
        if (status === 'published' && !dayHasContent(d)) {
          setActiveDay(i);
          toast(
            <>
              <strong className="font-extrabold">{dayLabel(i)}</strong> está vacío. Escribe su rutina, elige un video o márcalo como descanso antes de publicar.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
      }
      saveProgram.mutate();
      return;
    }
    // The main section needs a written rutina, a video, or both before publishing.
    if (!blockMode && !skillMode && status === 'published' && !sectionHasContent(sections ?? EMPTY_SECTIONS, videos, 'main')) {
      setActiveSection('main');
      toast('La rutina está vacía. Escríbela, súbele un video o ambas cosas antes de publicar.', 'error');
      shakeBar();
      return;
    }
    {
      const all = [{ label: baseLabel.trim() || (skillMode ? 'Nivel 1' : 'Principal'), sections: sections ?? EMPTY_SECTIONS }, ...tabs];
      for (let i = 0; i < all.length; i += 1) {
        const p = parseRutina(joinSections(all[i]!.sections), { catalog });
        const errors = p.diagnostics.filter((d) => d.severity === 'error');
        const n = errors.length;
        if (n > 0) {
          setActiveTab(i);
          setActiveSection(p.lines[errors[0]!.line]?.section ?? 'main');
          // Not saved: a toast says why and the bar shakes, like a blocked navigation.
          toast(
            <>
              {n === 1 ? 'Hay 1 línea con error' : `Hay ${n} líneas con error`}
              {all.length > 1 && (
                <>
                  {' '}
                  en <strong className="font-extrabold">{all[i]!.label}</strong>
                </>
              )}
              . Corrígelo antes de guardar.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
      }
    }
    if (skillMode) {
      // Every level but the last needs a way to unlock the next one.
      const all = [{ label: baseLabel, sections: sections ?? EMPTY_SECTIONS }, ...tabs];
      for (let i = 0; i < all.length; i += 1) {
        const level = parseRutina(joinSections(all[i]!.sections), { catalog });
        const goals = goalsFrom(level);
        // A goal must be about an exercise the level trains, in a mark its rutina measures (either may have changed since).
        const exercises = rutinaExercises(level);
        const stray = goals.find((g) => goalProblem(g, exercises));
        if (stray) {
          setActiveTab(i);
          setActiveSection('goal');
          toast(
            <>
              El objetivo de <strong className="font-extrabold">{all[i]!.label || `Nivel ${i + 1}`}</strong> pide{' '}
              <strong className="font-extrabold">{stray.exerciseName}</strong>, pero {goalProblem(stray, exercises)}. Corrígelo en su pestaña Objetivo.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
        if (!goals.length && i < all.length - 1) {
          setActiveTab(i);
          setActiveSection('goal');
          toast(
            <>
              <strong className="font-extrabold">{all[i]!.label || `Nivel ${i + 1}`}</strong> no tiene objetivo: nadie podría pasar al siguiente. Elígelo en su pestaña Objetivo.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
      }
    }
    if (blockMode) saveBlock.mutate();
    else if (skillMode) saveSkill.mutate();
    else save.mutate();
  };
  doSaveRef.current = doSave;

  // ---- Ajustes: a page in the editor's place, its settings in cards ---------
  const card = 'flex flex-col gap-4 rounded-xl border border-line-2 bg-surface p-5';
  const cardTitle = (title: string, hint?: string) => (
    <div>
      <h3 className="text-[14px] font-bold text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-[12px] leading-4 text-ink-3">{hint}</p>}
    </div>
  );
  const fieldLabel = (text: string) => <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{text}</div>;
  const toggleRow = (checked: boolean, onChange: (v: boolean) => void, label: string, hint: string) => (
    <div className="flex items-start gap-2.5 rounded-lg border border-line-2 bg-surface px-3 py-2.5">
      <Checkbox checked={checked} onChange={onChange} label={label} className="mt-0.5" />
      <span className="flex cursor-pointer flex-col gap-0.5" onClick={() => onChange(!checked)}>
        <span className="text-[13px] font-semibold text-ink">{label}</span>
        <span className="text-[11.5px] leading-4 text-ink-3">{hint}</span>
      </span>
    </div>
  );

  const settingsPage = (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface-3">
      {/* Shopify's product page: the content in a wide column, the quick settings in a narrow one. */}
      <div className="grid grid-cols-1 items-start gap-5 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className={card}>
            <div>
              {fieldLabel(es.fields.name)}
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(false);
                }}
                placeholder={newLabel}
                aria-invalid={nameError}
                className={cn(nameError && 'border-accent')}
              />
              {nameError && <p className="mt-1 text-xs font-medium text-accent-dark">{es.app.nameRequired}</p>}
            </div>
            <div>
              {fieldLabel(es.fields.description)}
              <p className="-mt-1 mb-2 text-[12px] text-ink-3">Lo que el usuario lee antes de empezar.</p>
            <RichTextField value={description} onChange={setDescription} placeholder="Qué es, para quién y qué necesita…" />
            </div>
          </section>

          {programMode && (
            <section className={card}>
              {cardTitle(es.fields.trailer, 'Opcional. Se abre con «play» arriba en la pantalla del programa.')}
              <MediaField hideLabel kind="video" label={es.fields.trailer} value={trailerAssetId} onChange={setTrailerAssetId} />
            </section>
          )}

          {/* Both covers side by side filling the card: each grows by its shape (16:9 against 9:16), so they share one height undistorted. */}
          <section className={card}>
            {cardTitle(es.fields.thumbnail)}
            <div className="flex items-start gap-4">
              <div className="flex min-w-0 flex-col gap-1.5" style={{ flex: `${16 / 9} 1 0` }}>
                <MediaField
                  kind="image"
                  aspect="16:9"
                  label={es.fields.thumbnailWide}
                  value={thumbnailAssetId}
                  onChange={setThumbnailAssetId}
                  crop={thumbnailCrop}
                  onCropChange={setThumbnailCrop}
                  help="La principal: tarjetas, listas y encabezados. 1920 × 1080."
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5" style={{ flex: `${9 / 16} 1 0` }}>
                <MediaField
                  kind="image"
                  aspect="9:16"
                  label={es.fields.thumbnailTall}
                  value={posterAssetId}
                  onChange={setPosterAssetId}
                  crop={posterCrop}
                  onCropChange={setPosterCrop}
                  help="Opcional: pósters y el destacado en Inicio; si falta, se usa la horizontal. 1080 × 1920."
                />
              </div>
            </div>
          </section>

          {!programMode && !skillMode && (
            <section className={card}>
              <WorkoutMuscles
                mainText={(sections ?? EMPTY_SECTIONS).main}
                catalog={catalog}
                exerciseMuscles={exerciseMuscles}
                extra={extraMuscles}
                onExtraChange={setExtraMuscles}
              />
            </section>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <section className={card}>
            {cardTitle(es.fields.status)}
            <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              {CONTENT_STATUS.map((st) => (
                <option key={st} value={st}>
                  {es.status[st]}
                </option>
              ))}
            </Select>
            {toggleRow(featured, setFeatured, es.fields.featured, es.fields.featuredHint)}
          </section>

          <section className={card}>
            {cardTitle('Detalles')}
            <div>
              {fieldLabel(es.fields.difficulty)}
              <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}>
                {DIFFICULTY.map((d) => (
                  <option key={d} value={d}>
                    {es.difficulty[d]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              {fieldLabel(es.workouts.duration)}
              <div className="flex h-10 items-center rounded-lg border border-line bg-surface-2 px-3 font-mono text-[13px] text-ink-2">{durationLabel ?? '—'}</div>
              <p className="mt-1 text-[11px] leading-4 text-ink-3">Se calcula sola a partir del texto.</p>
            </div>
          </section>

          {programMode && (
            <section className={card}>
              {cardTitle('Inicio del programa')}
              {toggleRow(startAnyDay, setStartAnyDay, es.fields.startAnyDay, es.fields.startAnyDayHint)}
            </section>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {unsavedBar}
      {/* Header */}
      <header className="flex items-start justify-between gap-6 border-b border-line bg-surface px-7 pb-4 pt-5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-2 font-mono text-xs font-medium text-muted">
            <button type="button" onClick={() => guardNav(() => router.push(basePath))} className="hover:text-ink-2">
              {listTitle}
            </button>
            <span>/</span>
            <span className="text-ink-2">{isNew ? (blockMode ? 'Nuevo' : 'Nueva') : 'Editar'}</span>
          </div>
          {blockMode ? (
            <>
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(false);
                }}
                placeholder={newLabel}
                className={cn(
                  'w-full max-w-2xl bg-transparent text-[26px] font-bold tracking-[-0.02em] focus:outline-none',
                  nameError ? 'placeholder:text-accent-dark' : 'placeholder:text-faint',
                )}
              />
              {nameError && <span className="text-xs font-medium text-accent-dark">{es.app.nameRequired}</span>}
              <span className="font-mono text-xs font-medium text-muted">Bloque reutilizable · aparece como sugerencia al escribir su nombre</span>
            </>
          ) : (
            // The name is edited in Ajustes; here it is the page's title, with its status beside it.
            <div className="flex min-w-0 items-center gap-3">
              <h1 className={cn('truncate text-[26px] font-bold tracking-[-0.02em]', !name.trim() && 'text-faint')}>{name.trim() || newLabel}</h1>
              <span
                className="inline-flex flex-none items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{ background: '#fdf0d9', color: '#8a5a12' }}
              >
                {es.status[status]}
              </span>
            </div>
          )}
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          <Button type="button" variant="outline" data-tour="guide" onClick={() => setGuideOpen(true)}>
            Guía
          </Button>
          {!blockMode && (
            <div className="flex rounded-lg border border-line-2 bg-surface-2 p-0.5" role="tablist">
              {(programMode
                ? ([
                    ['editor', 'Editor'],
                    ['weeks', 'Calendario'],
                    ['settings', 'Ajustes'],
                  ] as const)
                : ([
                    ['editor', 'Editor'],
                    ['settings', 'Ajustes'],
                  ] as const)
              ).map(([key, v]) => {
                const on = view === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setView(key)}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-[13px] font-semibold',
                      on ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    {v}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Ajustes take the editor's place; the editor stays mounted (its history) underneath. */}
      {settingsOpen && settingsPage}
      {view === 'weeks' && programMode && (
        <ProgramWeeks
          days={days}
          onOpenDay={(i) => {
            setActiveDay(i);
            setView('editor');
          }}
        />
      )}
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row', view !== 'editor' && 'hidden')}>
        {/* Left: the editor, VS Code style (tab bar · editor · problems) */}
        {programMode && activeDayState ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface-2/60 px-3 py-1.5">
              <WeekStrip
                days={days}
                active={activeDay}
                onSelect={setActiveDay}
                onMove={moveDay}
                onAddWeek={addWeek}
                onDuplicateWeek={duplicateWeek}
                onRemoveWeek={removeWeek}
              />
              {/* The highlighted day in the strip says which day this is; only «Descanso» is left here. */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => setDay(activeDay, { isRestDay: !activeDayState.isRestDay })}
                  className={cn(
                    'shrink-0 rounded-md border px-2.5 py-1 font-mono text-[11px]',
                    activeDayState.isRestDay ? 'border-ink bg-ink text-white' : 'border-line-2 bg-surface text-ink-3 hover:text-ink',
                  )}
                  title="Un día sin rutina: el usuario verá «Descanso»"
                >
                  {activeDayState.isRestDay ? 'Marcado como descanso' : 'Marcar como descanso'}
                </button>
              </div>
            </div>
            {activeDayState.isRestDay ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-center" style={{ background: HATCH }}>
                <span className="text-[15px] font-bold text-ink-2">Día de descanso</span>
                <p className="text-[12px] text-muted">El usuario verá «Descanso» en este día.</p>
              </div>
            ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            {/* Tab bar: base + variants (+), undo/redo on the right */}
            <div data-tour="sections" className="flex h-9 shrink-0 items-stretch border-b border-line bg-surface-2">
              {(blockMode ? (['main'] as const) : skillMode ? (['main', 'warmup', 'cooldown', 'goal'] as const) : (['main', 'warmup', 'cooldown'] as const)).map((sec) => {
                const empty = sec === 'goal' ? !activeSections.goal.trim() : !sectionHasContent(activeSections, videos, sec);
                return (
                  <div
                    key={sec}
                    onClick={() => setActiveSection(sec)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 border-r border-line px-4 font-mono text-[12px]',
                      activeSection === sec
                        ? 'bg-surface text-ink shadow-[inset_0_-2px_0_var(--color-accent)]'
                        : empty
                          ? 'text-faint-2 hover:bg-surface-3 hover:text-ink-2'
                          : 'text-ink-3 hover:bg-surface-3 hover:text-ink-2',
                    )}
                  >
                    {!blockMode && sec !== 'goal' && activeSections[sec].trim() && <KindIcon kind="text" className="opacity-70" />}
                    {!blockMode && sec !== 'goal' && videos[sec] && <KindIcon kind="video" className="opacity-70" />}
                    {blockMode ? 'Bloque' : SECTION_TAB[sec]}
                  </div>
                );
              })}
              <span className="flex-1" />
              {/* Written or video: what the editor's space shows for this section. */}
              {editorReady && sectionToggle && <div className="flex items-center py-1 pl-2">{sectionToggle}</div>}
              <div className="flex items-center gap-0.5 px-2">
                <button
                  type="button"
                  onClick={() => editorApi.current?.undo()}
                  disabled={!canUndo}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Deshacer (⌘Z / Ctrl+Z)"
                  aria-label="Deshacer"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 7v6h6" />
                    <path d="M21 17a9 9 0 0 0-15-6.7L3 13" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => editorApi.current?.redo()}
                  disabled={!canRedo}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Rehacer (⇧⌘Z / Ctrl+Y)"
                  aria-label="Rehacer"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 7v6h-6" />
                    <path d="M3 17a9 9 0 0 1 15-6.7L21 13" />
                  </svg>
                </button>
              </div>
              {!blockMode && (
                <div ref={versionRef} className="relative mr-2 flex items-center border-l border-line pl-2">
                  <button
                    type="button"
                    onClick={() => setVersionOpen((o) => !o)}
                    disabled={!editorReady}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] hover:bg-surface-3 disabled:opacity-40',
                      versionOpen ? 'bg-surface-3 text-ink' : 'text-ink-2',
                    )}
                    title={skillMode ? 'Nivel de la habilidad' : 'Versión de la rutina (sus tres pestañas)'}
                  >
                    {!skillMode && <span className="text-muted">Versión</span>}
                    <span className="font-semibold text-ink">{versionList[activeTab]?.label || 'Sin nombre'}</span>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-ink-3">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  {versionOpen && (
                    <div className="absolute right-0 top-full z-20 mt-1 w-80 rounded-xl border border-line-2 bg-surface p-1 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]">
                      {versionList.map((t, i) => (
                        <div
                          key={t.id}
                          draggable={skillMode && versionList.length > 1 && renaming?.index !== i}
                          onDragStart={(e) => {
                            setDragFrom(i);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragOver={(e) => {
                            if (dragFromRef.current === null) return;
                            e.preventDefault();
                            setDragOver((o) => (o === i ? o : i));
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragFromRef.current !== null) moveTab(dragFromRef.current, i);
                            setDragFrom(null);
                            setDragOver(null);
                          }}
                          onDragEnd={() => {
                            setDragFrom(null);
                            setDragOver(null);
                          }}
                          className={cn(
                            'group flex items-center gap-1 rounded-lg pl-1.5 pr-1 text-[13px]',
                            activeTab === i ? 'bg-accent-tint text-accent-dark' : 'text-ink-2 hover:bg-surface-2',
                            dragFrom === i && 'opacity-40',
                            dragOver === i && dragFrom !== null && dragFrom !== i && (dragFrom < i ? 'shadow-[inset_0_-2px_0_var(--color-accent)]' : 'shadow-[inset_0_2px_0_var(--color-accent)]'),
                          )}
                        >
                          {skillMode && (
                            <span className="cursor-grab select-none px-0.5 font-mono text-[12px] leading-none text-faint-2 active:cursor-grabbing" title="Arrastra para reordenar" aria-hidden>
                              ⋮⋮
                            </span>
                          )}
                          {renaming?.index === i ? (
                            <>
                              <input
                                autoFocus
                                value={renaming.label}
                                onChange={(e) => setRenaming({ index: i, label: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitRename();
                                  } else if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    setRenaming(null);
                                  }
                                }}
                                placeholder={skillMode ? 'Nombre del nivel' : i === 0 ? 'Principal' : 'Nombre'}
                                className="my-1 h-7 min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 text-[13px] font-semibold text-ink focus:outline-none"
                              />
                              <button type="button" onClick={commitRename} className="rounded px-1.5 py-1 text-[13px] font-bold text-accent-dark hover:bg-accent-tint" title="Guardar (Enter)" aria-label="Guardar nombre">
                                ✓
                              </button>
                              <button type="button" onClick={() => setRenaming(null)} className="rounded px-1.5 py-1 text-[13px] text-faint-2 hover:text-ink" title="Cancelar (Esc)" aria-label="Cancelar">
                                ✕
                              </button>
                            </>
                          ) : confirmingRemove === i ? (
                            <>
                              <span className="min-w-0 flex-1 truncate py-1.5 text-[13px] text-ink-2">
                                ¿Eliminar <strong className="font-semibold text-ink">{t.label || 'Sin nombre'}</strong>?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingRemove(null);
                                  removeTab(i);
                                }}
                                className="rounded-md bg-accent-dark px-2 py-1 text-[12px] font-semibold text-white hover:opacity-90"
                              >
                                Eliminar
                              </button>
                              <button type="button" onClick={() => setConfirmingRemove(null)} className="rounded px-1.5 py-1 text-[13px] text-faint-2 hover:text-ink" title="Cancelar" aria-label="Cancelar">
                                ✕
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab(i);
                                  setVersionOpen(false);
                                }}
                                onDoubleClick={() => setRenaming({ index: i, label: i === 0 ? baseLabel : t.label })}
                                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                              >
                                {!skillMode && <span className="w-3 font-mono text-[11px]">{activeTab === i ? '✓' : ''}</span>}
                                <span className="truncate font-semibold">{t.label || 'Sin nombre'}</span>
                                {i === 0 && !skillMode && <span className="font-mono text-[10px] text-muted">base</span>}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenaming({ index: i, label: i === 0 ? baseLabel : t.label })}
                                className="rounded px-1 py-1 text-faint-2 opacity-0 hover:text-ink group-hover:opacity-100"
                                title={i === 0 && !skillMode ? 'Nombrar el nivel de la versión principal' : 'Renombrar'}
                                aria-label="Renombrar"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                              {(i > 0 || (skillMode && versionList.length > 1)) && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmingRemove(i)}
                                  className="rounded px-1 py-1 text-faint-2 opacity-0 hover:text-accent-dark group-hover:opacity-100"
                                  title={`Eliminar ${levelWord}`}
                                  aria-label={`Eliminar ${levelWord}`}
                                >
                                  ✕
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                      <div className="my-1 h-px bg-line-3" />
                      <button
                        type="button"
                        onClick={() => {
                          setVersionOpen(false);
                          setTabDialog({
                            mode: 'add',
                            index: tabs.length + 1,
                            label: skillMode ? `Nivel ${tabs.length + 2}` : tabs.length === 0 ? 'Escalada' : '',
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold text-accent-dark hover:bg-accent-tint"
                      >
                        <span className="w-3 text-center">+</span>
                        {skillMode ? 'Nuevo nivel' : 'Nueva variante'}
                      </button>
                      <p className="px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-muted">
                        {skillMode
                          ? 'Cada nivel es una rutina con su objetivo. El nuevo copia el nivel activo; arrastra para reordenar.'
                          : 'Una versión es la rutina entera: sus tres pestañas. La nueva copia la versión activa.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div ref={editorHost} data-tour="editor" className="min-h-0 flex-1">
              {editorReady && editMode === 'video' && videoPanel}
              {!editorReady ? (
                <Loader onSurface />
              ) : (
                <RutinaTextEditor
                  key={`${programMode ? `day-${activeDay}-v${activeTab}` : activeTab === 0 ? 'base' : (activeVariant?.id ?? `new-${activeTab}`)}-${activeSection}`}
                  value={value}
                  onChange={setValue}
                  catalog={catalog}
                  parsed={parsedTab}
                  placeholder={PLACEHOLDER}
                  autoFocus={isNew}
                  extras={extras}
                  inserts={inserts}
                  onInsertBlock={insertBlock}
                  onSaveBlock={
                    blockMode
                      ? undefined
                      : (t) => {
                          setBlockModal({ name: '', text: t.trim() });
                        }
                  }
                  apiRef={editorApi}
                  onCreateExercise={(n) => setNewExercise({ name: titleCase(n) })}
                  onEditExercise={setEditExerciseId}
                  className={cn('h-full', editMode === 'video' && 'hidden')}
                />
              )}
            </div>
          </div>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            {/* Tab bar: base + variants (+), undo/redo on the right */}
            <div data-tour="sections" className="flex h-9 shrink-0 items-stretch border-b border-line bg-surface-2">
              {(blockMode ? (['main'] as const) : skillMode ? (['main', 'warmup', 'cooldown', 'goal'] as const) : (['main', 'warmup', 'cooldown'] as const)).map((sec) => {
                const empty = sec === 'goal' ? !activeSections.goal.trim() : !sectionHasContent(activeSections, videos, sec);
                return (
                  <div
                    key={sec}
                    onClick={() => setActiveSection(sec)}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 border-r border-line px-4 font-mono text-[12px]',
                      activeSection === sec
                        ? 'bg-surface text-ink shadow-[inset_0_-2px_0_var(--color-accent)]'
                        : empty
                          ? 'text-faint-2 hover:bg-surface-3 hover:text-ink-2'
                          : 'text-ink-3 hover:bg-surface-3 hover:text-ink-2',
                    )}
                  >
                    {!blockMode && sec !== 'goal' && activeSections[sec].trim() && <KindIcon kind="text" className="opacity-70" />}
                    {!blockMode && sec !== 'goal' && videos[sec] && <KindIcon kind="video" className="opacity-70" />}
                    {blockMode ? 'Bloque' : SECTION_TAB[sec]}
                  </div>
                );
              })}
              <span className="flex-1" />
              {/* Written or video: what the editor's space shows for this section. */}
              {editorReady && sectionToggle && <div className="flex items-center py-1 pl-2">{sectionToggle}</div>}
              <div className="flex items-center gap-0.5 px-2">
                <button
                  type="button"
                  onClick={() => editorApi.current?.undo()}
                  disabled={!canUndo}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Deshacer (⌘Z / Ctrl+Z)"
                  aria-label="Deshacer"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 7v6h6" />
                    <path d="M21 17a9 9 0 0 0-15-6.7L3 13" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => editorApi.current?.redo()}
                  disabled={!canRedo}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent"
                  title="Rehacer (⇧⌘Z / Ctrl+Y)"
                  aria-label="Rehacer"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 7v6h-6" />
                    <path d="M3 17a9 9 0 0 1 15-6.7L21 13" />
                  </svg>
                </button>
              </div>
              {!blockMode && (
                <div ref={versionRef} className="relative mr-2 flex items-center border-l border-line pl-2">
                  <button
                    type="button"
                    onClick={() => setVersionOpen((o) => !o)}
                    disabled={!editorReady}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] hover:bg-surface-3 disabled:opacity-40',
                      versionOpen ? 'bg-surface-3 text-ink' : 'text-ink-2',
                    )}
                    title={skillMode ? 'Nivel de la habilidad' : 'Versión de la rutina (sus tres pestañas)'}
                  >
                    {!skillMode && <span className="text-muted">Versión</span>}
                    <span className="font-semibold text-ink">{versionList[activeTab]?.label || 'Sin nombre'}</span>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-ink-3">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  {versionOpen && (
                    <div className="absolute right-0 top-full z-20 mt-1 w-80 rounded-xl border border-line-2 bg-surface p-1 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]">
                      {versionList.map((t, i) => (
                        <div
                          key={t.id}
                          draggable={skillMode && versionList.length > 1 && renaming?.index !== i}
                          onDragStart={(e) => {
                            setDragFrom(i);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragOver={(e) => {
                            if (dragFromRef.current === null) return;
                            e.preventDefault();
                            setDragOver((o) => (o === i ? o : i));
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragFromRef.current !== null) moveTab(dragFromRef.current, i);
                            setDragFrom(null);
                            setDragOver(null);
                          }}
                          onDragEnd={() => {
                            setDragFrom(null);
                            setDragOver(null);
                          }}
                          className={cn(
                            'group flex items-center gap-1 rounded-lg pl-1.5 pr-1 text-[13px]',
                            activeTab === i ? 'bg-accent-tint text-accent-dark' : 'text-ink-2 hover:bg-surface-2',
                            dragFrom === i && 'opacity-40',
                            dragOver === i && dragFrom !== null && dragFrom !== i && (dragFrom < i ? 'shadow-[inset_0_-2px_0_var(--color-accent)]' : 'shadow-[inset_0_2px_0_var(--color-accent)]'),
                          )}
                        >
                          {skillMode && (
                            <span className="cursor-grab select-none px-0.5 font-mono text-[12px] leading-none text-faint-2 active:cursor-grabbing" title="Arrastra para reordenar" aria-hidden>
                              ⋮⋮
                            </span>
                          )}
                          {renaming?.index === i ? (
                            <>
                              <input
                                autoFocus
                                value={renaming.label}
                                onChange={(e) => setRenaming({ index: i, label: e.target.value })}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitRename();
                                  } else if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    setRenaming(null);
                                  }
                                }}
                                placeholder={skillMode ? 'Nombre del nivel' : i === 0 ? 'Principal' : 'Nombre'}
                                className="my-1 h-7 min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 text-[13px] font-semibold text-ink focus:outline-none"
                              />
                              <button type="button" onClick={commitRename} className="rounded px-1.5 py-1 text-[13px] font-bold text-accent-dark hover:bg-accent-tint" title="Guardar (Enter)" aria-label="Guardar nombre">
                                ✓
                              </button>
                              <button type="button" onClick={() => setRenaming(null)} className="rounded px-1.5 py-1 text-[13px] text-faint-2 hover:text-ink" title="Cancelar (Esc)" aria-label="Cancelar">
                                ✕
                              </button>
                            </>
                          ) : confirmingRemove === i ? (
                            <>
                              <span className="min-w-0 flex-1 truncate py-1.5 text-[13px] text-ink-2">
                                ¿Eliminar <strong className="font-semibold text-ink">{t.label || 'Sin nombre'}</strong>?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingRemove(null);
                                  removeTab(i);
                                }}
                                className="rounded-md bg-accent-dark px-2 py-1 text-[12px] font-semibold text-white hover:opacity-90"
                              >
                                Eliminar
                              </button>
                              <button type="button" onClick={() => setConfirmingRemove(null)} className="rounded px-1.5 py-1 text-[13px] text-faint-2 hover:text-ink" title="Cancelar" aria-label="Cancelar">
                                ✕
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab(i);
                                  setVersionOpen(false);
                                }}
                                onDoubleClick={() => setRenaming({ index: i, label: i === 0 ? baseLabel : t.label })}
                                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                              >
                                {!skillMode && <span className="w-3 font-mono text-[11px]">{activeTab === i ? '✓' : ''}</span>}
                                <span className="truncate font-semibold">{t.label || 'Sin nombre'}</span>
                                {i === 0 && !skillMode && <span className="font-mono text-[10px] text-muted">base</span>}
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenaming({ index: i, label: i === 0 ? baseLabel : t.label })}
                                className="rounded px-1 py-1 text-faint-2 opacity-0 hover:text-ink group-hover:opacity-100"
                                title={i === 0 && !skillMode ? 'Nombrar el nivel de la versión principal' : 'Renombrar'}
                                aria-label="Renombrar"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                              {(i > 0 || (skillMode && versionList.length > 1)) && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmingRemove(i)}
                                  className="rounded px-1 py-1 text-faint-2 opacity-0 hover:text-accent-dark group-hover:opacity-100"
                                  title={`Eliminar ${levelWord}`}
                                  aria-label={`Eliminar ${levelWord}`}
                                >
                                  ✕
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                      <div className="my-1 h-px bg-line-3" />
                      <button
                        type="button"
                        onClick={() => {
                          setVersionOpen(false);
                          setTabDialog({
                            mode: 'add',
                            index: tabs.length + 1,
                            label: skillMode ? `Nivel ${tabs.length + 2}` : tabs.length === 0 ? 'Escalada' : '',
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold text-accent-dark hover:bg-accent-tint"
                      >
                        <span className="w-3 text-center">+</span>
                        {skillMode ? 'Nuevo nivel' : 'Nueva variante'}
                      </button>
                      <p className="px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-muted">
                        {skillMode
                          ? 'Cada nivel es una rutina con su objetivo. El nuevo copia el nivel activo; arrastra para reordenar.'
                          : 'Una versión es la rutina entera: sus tres pestañas. La nueva copia la versión activa.'}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div ref={editorHost} data-tour="editor" className="min-h-0 flex-1">
              {editorReady && editMode === 'video' && videoPanel}
              {!editorReady ? (
                <Loader onSurface />
              ) : skillMode && activeSection === 'goal' ? (
                // A level's goal is picked from the exercises its rutina uses, not written.
                <SkillGoals
                  parsed={parsed}
                  goals={goalsFrom(parsed)}
                  onChange={(goals) => setSectionText('goal', goals.map(goalLine).join('\n'))}
                  isLast={activeTab === tabs.length}
                />
              ) : (
                <RutinaTextEditor
                  key={`${programMode ? `day-${activeDay}-v${activeTab}` : activeTab === 0 ? 'base' : (activeVariant?.id ?? `new-${activeTab}`)}-${activeSection}`}
                  value={value}
                  onChange={setValue}
                  catalog={catalog}
                  parsed={parsedTab}
                  placeholder={PLACEHOLDER}
                  autoFocus={isNew}
                  extras={extras}
                  inserts={inserts}
                  onInsertBlock={insertBlock}
                  onSaveBlock={
                    blockMode
                      ? undefined
                      : (t) => {
                          setBlockModal({ name: '', text: t.trim() });
                        }
                  }
                  apiRef={editorApi}
                  onCreateExercise={(n) => setNewExercise({ name: titleCase(n) })}
                  onEditExercise={setEditExerciseId}
                  className={cn('h-full', editMode === 'video' && 'hidden')}
                />
              )}
            </div>
          </div>
        )}
          {/* Right: live athlete-facing preview */}
          <aside data-tour="preview" className="flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-t border-line bg-surface px-[22px] py-[22px] lg:w-[360px] lg:border-l lg:border-t-0">
            <ExerciseMediaContext.Provider value={blockMode ? null : exerciseMedia}>
              <RutinaPreview model={previewModel} name={programMode ? dayLabel(activeDay) : name} />
            </ExerciseMediaContext.Provider>
            {programMode && (
              <p className="font-mono text-[11px] text-muted">
                {es.programs.week} {Math.floor(activeDay / 7) + 1} · {es.programs.day} {activeDay + 1} de <strong className="font-semibold text-ink-2">{name || newLabel}</strong>.
              </p>
            )}
            {activeTab > 0 && activeVariant && (
              <p className="font-mono text-[11px] text-muted">
                Mostrando {skillMode ? 'el nivel' : 'la variante'} <strong className="font-semibold text-ink-2">{activeVariant.label}</strong>.
              </p>
            )}
          </aside>
      </div>

      <Dialog
        open={tabDialog !== null}
        onClose={() => setTabDialog(null)}
        title={tabDialog?.mode === 'add' ? (skillMode ? 'Nuevo nivel' : 'Nueva variante') : skillMode ? 'Nombre del nivel' : 'Nombre del nivel'}
        className="max-w-sm"
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-2">Nombre</div>
            <Input
              autoFocus
              value={tabDialog?.label ?? ''}
              onChange={(e) => setTabDialog((d) => (d ? { ...d, label: e.target.value } : d))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && tabDialog && (tabDialog.mode === 'rename' || tabDialog.label.trim())) {
                  // The editor that opens next must not receive this Enter as a line break.
                  e.preventDefault();
                  if (tabDialog.mode === 'add') addVariant(tabDialog.label.trim());
                  else renameTab(tabDialog.index, tabDialog.label.trim());
                  setTabDialog(null);
                }
              }}
              placeholder={skillMode ? 'p. ej. Negativas, Primera dominada' : tabDialog?.mode === 'add' ? 'p. ej. Escalada, Principiante' : 'p. ej. RX'}
            />
            <p className="mt-2 text-[12px] leading-snug text-muted">
              {skillMode
                ? 'Así verá el usuario este nivel en la app.'
                : tabDialog?.mode === 'add'
                  ? 'Se crea copiando la versión activa (sus tres pestañas). En la app el usuario elige el nivel antes de empezar.'
                  : 'Así verá el usuario este nivel en la app. Déjalo vacío para "Principal".'}
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setTabDialog(null)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              disabled={tabDialog?.mode === 'add' && !tabDialog.label.trim()}
              onClick={() => {
                if (!tabDialog) return;
                if (tabDialog.mode === 'add') addVariant(tabDialog.label.trim());
                else renameTab(tabDialog.index, tabDialog.label.trim());
                setTabDialog(null);
              }}
            >
              {tabDialog?.mode === 'add' ? 'Crear' : es.app.save}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={createOpen}
        onClose={() => router.push(basePath)}
        title={newLabel}
        className="max-w-md"
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{es.exercises.fields.name}</div>
            <Input
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim()) setCreateOpen(false);
              }}
              placeholder={blockMode ? 'p. ej. Core express' : skillMode ? 'p. ej. Dominadas' : programMode ? 'p. ej. Fuerza en 4 semanas' : 'p. ej. Murph'}
            />
          </div>
          {!blockMode && !skillMode && !programMode && (
            <p className="text-[12px] leading-relaxed text-muted">
              Cada sección (calentamiento, rutina, estiramiento) puede tener la rutina escrita, un video o ambos. Con ambos, el usuario elige entre seguir la clase o que la app lo guíe.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => router.push(basePath)}>
              {es.app.cancel}
            </Button>
            <Button type="button" disabled={!name.trim()} onClick={() => setCreateOpen(false)}>
              Crear
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Guide drawer */}
      <RutinaGuide
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        skillMode={skillMode}
        programMode={programMode}
        onStartTour={
          blockMode || skillMode
            ? undefined
            : () => {
                setGuideOpen(false);
                setTourOpen(true);
              }
        }
      />
      <Tour open={tourOpen} steps={tourSteps} onClose={closeTour} />


      <Dialog
        open={blockModal !== null}
        onClose={() => setBlockModal(null)}
        title="Guardar bloque reutilizable"
        className="max-w-lg"
      >
        <div className="flex flex-col gap-4 p-5">
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-2">Nombre</div>
            <Input
              autoFocus
              value={blockModal?.name ?? ''}
              onChange={(e) => setBlockModal((m) => (m ? { ...m, name: e.target.value } : m))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && blockModal?.name.trim()) createBlock.mutate(blockModal);
              }}
              placeholder="p. ej. Core express"
            />
            <p className="mt-1.5 text-[12px] leading-snug text-muted">
              Escribe este nombre al inicio de una línea y el bloque aparecerá como sugerencia.
            </p>
          </div>
          <div>
            <div className="mb-1.5 text-[13px] font-semibold text-ink-2">Contenido</div>
            <textarea
              value={blockModal?.text ?? ''}
              onChange={(e) => setBlockModal((m) => (m ? { ...m, text: e.target.value } : m))}
              className="min-h-32 w-full rounded-lg border border-line-2 bg-surface px-3 py-2 font-mono text-[13px] leading-relaxed"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setBlockModal(null)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              onClick={() => blockModal && createBlock.mutate(blockModal)}
              disabled={createBlock.isPending || !blockModal?.name.trim() || !blockModal?.text.trim()}
            >
              {createBlock.isPending ? es.app.saving : es.app.save}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={editExerciseId !== null} onClose={() => setEditExerciseId(null)} title="Editar ejercicio" className="max-w-3xl">
        {editExerciseId && !editExerciseQ.data && <Loader onSurface />}
        {editExerciseId && editExerciseQ.data && (
          <ExerciseForm
            key={editExerciseQ.data.id}
            embedded
            exercise={editExerciseQ.data}
            onCancel={() => setEditExerciseId(null)}
            onSaved={(saved) => {
              const previous = editExerciseQ.data!;
              setEditExerciseId(null);
              qc.invalidateQueries({ queryKey: ['exercises'] });
              if (saved.name.trim() === previous.name.trim()) {
                toast(`Ejercicio guardado: ${saved.name}`);
                return;
              }
              // Renamed: the text still says the old name everywhere. Rewrite it in
              // every section of every version, and keep the old name as an alias so
              // other rutinas that use it keep resolving.
              const n = renameInTexts(previous.name, saved.name);
              const aliases = saved.aliases.map(fold);
              if (!aliases.includes(fold(previous.name))) {
                api.exercises
                  .update(saved.id, { aliases: [...saved.aliases, previous.name] })
                  .then(() => qc.invalidateQueries({ queryKey: ['exercises'] }))
                  .catch(() => undefined);
              }
              toast(
                n ? (
                  <>
                    Renombrado en {n} línea{n === 1 ? '' : 's'} · <strong className="font-extrabold">{previous.name}</strong> queda como alias
                  </>
                ) : (
                  `Ejercicio guardado: ${saved.name}`
                ),
              );
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={newExercise !== null}
        onClose={() => setNewExercise(null)}
        title="Crear ejercicio"
        className="max-w-3xl"
      >
        {newExercise && (
          <ExerciseForm
            embedded
            initialName={newExercise.name}
            onCancel={() => setNewExercise(null)}
            onSaved={(ex) => {
              setNewExercise(null);
              toast(`Ejercicio creado: ${ex.name}`);
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

/**
 * A program at a glance: every week as a row of its seven days, each saying
 * what it is — a written rutina (its first line), a video, both, a rest day or
 * still empty (which keeps the program from being published) — with counts on
 * top. A click on a day opens it in the editor.
 */
function ProgramWeeks({ days, onOpenDay }: { days: DayState[]; onOpenDay: (i: number) => void }) {
  const info = days.map((d) => {
    const text = VIDEO_SECTIONS.some((sec) => d.sections[sec].trim());
    const video = VIDEO_SECTIONS.some((sec) => !!d.videos[sec]);
    const first = d.sections.main.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? '';
    const kind = d.isRestDay ? 'rest' : text && video ? 'both' : video ? 'video' : text ? 'text' : 'empty';
    return { kind, first, versions: d.isRestDay ? 1 : d.variants.length + 1 } as const;
  });
  const count = (k: string) => info.filter((x) => x.kind === k).length;
  const empty = count('empty');
  const stats = [
    { n: Math.ceil(days.length / 7), label: 'semanas' },
    { n: days.length - count('rest') - empty, label: 'días con rutina' },
    { n: count('rest'), label: 'descansos' },
    { n: empty, label: empty === 1 ? 'día vacío' : 'días vacíos', alert: empty > 0 },
  ];
  const weeks = Array.from({ length: Math.ceil(days.length / 7) }, (_, w) => w);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface-3">
      <div className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className={cn('rounded-xl border px-4 py-3', s.alert ? 'border-accent/30 bg-accent-tint/30' : 'border-line-2 bg-surface')}>
              <p className={cn('text-[22px] font-bold leading-tight', s.alert ? 'text-accent-dark' : 'text-ink')}>{s.n}</p>
              <p className={cn('text-[12px]', s.alert ? 'text-accent-dark' : 'text-ink-3')}>{s.label}</p>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-line-2 bg-surface p-5">
          {empty > 0 && <p className="mb-3 text-[12.5px] text-accent-dark">Los días vacíos no dejan publicar el programa: escríbeles una rutina, ponles un video o márcalos como descanso.</p>}
          <div className="flex flex-col gap-2">
            {weeks.map((w) => (
              <div key={w} className="grid grid-cols-[84px_repeat(7,minmax(0,1fr))] items-stretch gap-2">
                <p className="self-center text-[12.5px] font-semibold text-ink-2">Semana {w + 1}</p>
                {Array.from({ length: 7 }, (_, j) => w * 7 + j).map((i) => {
                  const d = info[i];
                  if (!d) return <div key={i} />;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => onOpenDay(i)}
                      title={`${dayLabel(i)} · abrir en el editor`}
                      className={cn(
                        'relative flex h-[68px] min-w-0 flex-col justify-between overflow-hidden rounded-lg border px-2.5 py-2 text-left transition-colors hover:border-accent/60',
                        d.kind === 'empty' ? 'border-dashed border-accent/60 bg-accent-tint/20' : d.kind === 'rest' ? 'border-line-2 text-muted' : 'border-line-2 bg-surface',
                      )}
                      style={d.kind === 'rest' ? { background: HATCH } : undefined}
                    >
                      {(d.kind === 'text' || d.kind === 'both') && <span className="absolute inset-y-0 left-0 w-1 bg-ink-3/60" aria-hidden />}
                      {d.kind === 'video' && <span className="absolute inset-y-0 left-0 w-1 bg-ink" aria-hidden />}
                      <span className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted">
                        {dayLabel(i)}
                        {d.versions > 1 && <span className="rounded bg-surface-3 px-1 text-[9.5px] text-ink-2">{d.versions} versiones</span>}
                        <span className="ml-auto flex items-center gap-1 text-ink-3">
                          {(d.kind === 'text' || d.kind === 'both') && <KindIcon kind="text" />}
                          {(d.kind === 'video' || d.kind === 'both') && <KindIcon kind="video" />}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'truncate text-[12px] font-semibold',
                          d.kind === 'empty' ? 'text-accent-dark' : d.kind === 'rest' ? 'text-muted' : 'text-ink',
                        )}
                      >
                        {d.kind === 'empty' ? 'Vacío' : d.kind === 'rest' ? 'Descanso' : d.kind === 'video' ? 'Clase en video' : d.first || 'Rutina escrita'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
