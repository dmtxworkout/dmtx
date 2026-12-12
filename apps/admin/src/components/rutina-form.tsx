'use client';

// Rutina editor. The structure (format, sections, blocks, exercises) is written
// as text in the rutina notation and parsed live by @dmtx/core; everything
// else (name, status, difficulty, media) lives in the header + settings drawer.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_STATUS, DIFFICULTY, PROGRAM_WEEK_MAX_DAYS } from '@dmtx/schemas';
import type {
  BlockSection,
  ContentStatus,
  CoverCrop,
  CreateWorkoutInput,
  Difficulty,
  Program,
  ProgramDayInput,
  ProgramDraft,
  ProgramWorkout,
  ProgramWorkoutInput,
  ReusableBlock,
  Skill,
  SkillLevelInput,
  Workout,
  WorkoutListItem,
  WorkoutUsage,
} from '@dmtx/schemas';
import {
  Catalog,
  goalsFrom,
  goalsText,
  parseRutina,
  serializeRutina,
  toWorkoutInput,
  type CompletionExtra,
  estimateDurationSeconds,
  joinSections,
  splitSections,
  joinSegments,
  splitSegments,
  type SectionTexts,
  type SegmentText,
} from '@dmtx/core';
import { api } from '@/lib/api';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { Dropdown, type DropdownOption } from '@/components/ui/dropdown';
import { ActionsMenu, type ActionItem } from '@/components/ui/actions-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { Pager } from '@/components/ui/pager';
import { MediaField } from '@/components/media-field';
import { MediaThumb } from '@/components/media-thumb';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { RutinaPicker } from '@/components/rutina-picker';
import { RichTextField } from '@/components/rich-text';
import { ExerciseForm } from '@/components/exercise-form';
import { useUnsavedChanges } from '@/components/unsaved-changes';
import { toast } from '@/components/ui/toast';
import { confirm } from '@/components/ui/confirm';
import { RutinaTextEditor, type InsertGroup, type InsertKind, type RutinaEditorApi } from '@/components/rutina-text-editor';
import { ExerciseMediaContext, RutinaPreview, previewFrom, skillGoalLabel, type ExerciseMedia } from '@/components/rutina-preview';
import { KindIcon } from '@/components/kind-icon';
import { Tour, type TourStep } from '@/components/ui/tour';
import { RutinaGuide } from '@/components/rutina-guide';
import { SkillGoals, blockNames, goalProblem, rutinaExercises } from '@/components/skill-goals';
import { InfoIcon, WorkoutMusclesCard, WorkoutZones, ZONES_INFO, ZONES_TITLE } from '@/components/workout-muscles';
import { Loader } from '@/components/ui/gorilla-loader';

const SECTION_TAB: Record<BlockSection, string> = {
  main: 'Rutina',
  warmup: 'Calentamiento',
  cooldown: 'Estiramiento',
  goal: 'Objetivo',
};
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
/** The class videos of a rutina's blocks («bloques»), by block index; a rutina with one block keeps its video in `videos.main`. */
type SegmentVideos = Record<string, string>;
/** The blocks of a main text: a segment without a version opens one; a version joins the block of its name, else the one before it. */
type SegmentGroup = { label: string; members: number[] };
const groupSegments = (segments: SegmentText[]): SegmentGroup[] => {
  const groups: SegmentGroup[] = [];
  const key = (s: string) => s.trim().toLowerCase();
  segments.forEach((s, i) => {
    if (s.variant) {
      const g = s.label ? [...groups].reverse().find((x) => key(x.label) === key(s.label)) : groups[groups.length - 1];
      if (g) {
        g.members.push(i);
        return;
      }
    }
    groups.push({ label: s.label, members: [i] });
  });
  return groups;
};
/** The block videos as the payload sends them: only those of blocks the text has, and only when it has several (else null). */
const segmentVideosOf = (main: string, videos: SegmentVideos): SegmentVideos | null => {
  const groups = groupSegments(splitSegments(main));
  // One block with no versions keeps its class in `videoAssetId`, not here.
  if (groups.length === 1 && groups[0]!.members.length === 1) return null;
  // Keys «N» and «N:Versión» of blocks the text has (a key left from a removed block or version is dropped).
  const out: SegmentVideos = {};
  for (const [k, id] of Object.entries(videos)) {
    const m = /^(\d+)(?::(.+))?$/.exec(k);
    if (id && m && groups[Number(m[1])]) out[k] = id;
  }
  return Object.keys(out).length ? out : null;
};
const hasSegmentVideo = (videos: SegmentVideos) => Object.values(videos).some(Boolean);
const PLACEHOLDER = 'Escribe la rutina como en papel, o pulsa + para insertar una plantilla o un fragmento reutilizable…';
// The status and difficulty pickers (the portal's dropdown, not the browser's select).
const statusOptions: DropdownOption<ContentStatus>[] = CONTENT_STATUS.map((st) => ({
  value: st,
  label: es.status[st],
}));
const difficultyOptions: DropdownOption<Difficulty>[] = DIFFICULTY.map((d) => ({
  value: d,
  label: es.difficulty[d],
}));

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

/** Another version of a rutina (e.g. «Casa»): its own text, the rutina's videos. */
type DayVariant = { id: string | null; label: string; sections: SectionTexts };
/**
 * A rutina the program's days link, as edited here. One draft however many
 * days use it (and whatever other programs do): editing it edits that rutina
 * everywhere. `key` is the rutina's id, or `new-N` for one not saved yet.
 */
type WorkoutDraft = {
  key: string;
  id: string | null;
  /** Written in this program (it follows the program's status and difficulty while not listed). */
  createdHere: boolean;
  /** Shown in the app's catalog as a rutina of its own. */
  listed: boolean;
  status: ContentStatus;
  difficulty: Difficulty;
  /** Where else it is used (other programs, skills). */
  usedIn: WorkoutUsage;
  /** Empty: «<programa> · Día N» of the first day it sits on. */
  name: string;
  description: string;
  thumbnailAssetId: string | null;
  posterAssetId: string | null;
  thumbnailCrop: CoverCrop | null;
  posterCrop: CoverCrop | null;
  extraMuscles: string[];
  sections: SectionTexts;
  videos: SectionVideos;
  durations: SectionDurations;
  /** A class video per block of the main section (by block index), once the day has several blocks. */
  segmentVideos: SegmentVideos;
  /** Its own version's name, once it has others. */
  baseLabel: string;
  variants: DayVariant[];
};
type Drafts = Record<string, WorkoutDraft>;
/** A day: rest, or a link to one of the drafts (null: nothing written yet). */
type DayState = {
  id: string | null;
  /** Its week, 0-based (a week holds 1 to 7 days, rest days included). */
  week: number;
  isRestDay: boolean;
  workoutKey: string | null;
};
const NO_USAGE: WorkoutUsage = { programs: [], skills: [] };
let draftCounter = 0;
const newDraftKey = () => `new-${++draftCounter}`;
const blankDraft = (key: string, status: ContentStatus, difficulty: Difficulty): WorkoutDraft => ({
  key,
  id: null,
  createdHere: true,
  listed: false,
  status,
  difficulty,
  usedIn: NO_USAGE,
  name: '',
  description: '',
  thumbnailAssetId: null,
  posterAssetId: null,
  thumbnailCrop: null,
  posterCrop: null,
  extraMuscles: [],
  sections: { ...EMPTY_SECTIONS },
  videos: { ...EMPTY_VIDEOS },
  durations: { ...EMPTY_DURATIONS },
  segmentVideos: {},
  baseLabel: '',
  variants: [],
});
/** A loaded rutina of the program (or picked from the catalog) as a draft. */
const draftFrom = (w: ProgramWorkout): WorkoutDraft => ({
  key: w.id,
  id: w.id,
  createdHere: w.createdHere,
  listed: w.listed,
  status: w.status,
  difficulty: w.difficulty,
  usedIn: w.usedIn,
  name: w.name ?? '',
  description: w.description ?? '',
  thumbnailAssetId: w.thumbnailAssetId,
  posterAssetId: w.posterAssetId,
  thumbnailCrop: w.thumbnailCrop,
  posterCrop: w.posterCrop,
  extraMuscles: w.extraMuscleIds,
  sections: splitSections(w.sourceText),
  videos: { warmup: w.warmupVideoAssetId, main: w.videoAssetId, cooldown: w.cooldownVideoAssetId },
  durations: { ...EMPTY_DURATIONS },
  segmentVideos: w.segmentVideos ?? {},
  baseLabel: w.variantLabel ?? '',
  variants: w.variants.map((v) => ({
    id: v.id,
    label: v.label,
    sections: splitSections(v.sourceText),
  })),
});
/**
 * A rutina as the autosaved draft holds it (the publish payload), over what is
 * known of it live (`base`: usage, where it was written, its status) when it
 * already exists. The draft's fields win: they are the admin's latest.
 */
const draftFromInput = (w: ProgramWorkoutInput, base: ProgramWorkout | undefined, status: ContentStatus, difficulty: Difficulty): WorkoutDraft => {
  const b = base ? draftFrom(base) : blankDraft(w.key, status, difficulty);
  return {
    ...b,
    key: w.key,
    id: w.id ?? b.id,
    name: w.name,
    description: w.description ?? '',
    thumbnailAssetId: w.thumbnailAssetId ?? null,
    posterAssetId: w.posterAssetId ?? null,
    thumbnailCrop: w.thumbnailCrop ?? null,
    posterCrop: w.posterCrop ?? null,
    listed: w.listed ?? b.listed,
    extraMuscles: w.extraMuscleIds ?? b.extraMuscles,
    sections: splitSections(w.sourceText ?? ''),
    videos: {
      warmup: w.warmupVideoAssetId ?? null,
      main: w.videoAssetId ?? null,
      cooldown: w.cooldownVideoAssetId ?? null,
    },
    segmentVideos: w.segmentVideos ?? {},
    baseLabel: w.variantLabel ?? '',
    variants: w.variants.map((v) => ({
      id: v.id ?? null,
      label: v.label,
      sections: splitSections(v.sourceText ?? ''),
    })),
  };
};
const emptyDay = (week: number): DayState => ({ id: null, week, isRestDay: false, workoutKey: null });
/** How many weeks the days reach. */
const weeksOfDays = (days: DayState[]) => (days.length ? Math.max(...days.map((d) => d.week)) + 1 : 0);
/** The days by week (stable), weeks numbered 0, 1, 2… with none left out. */
const normalizeWeeks = (days: DayState[]): DayState[] => {
  const sorted = days.map((d, i) => ({ d, i })).sort((a, b) => a.d.week - b.d.week || a.i - b.i);
  const ranks = new Map([...new Set(sorted.map((x) => x.d.week))].map((w, k) => [w, k]));
  return sorted.map(({ d }) => (ranks.get(d.week) === d.week ? d : { ...d, week: ranks.get(d.week)! }));
};
/** A week's copy links the same rutinas: week 3 repeating week 1 is the same rutinas again, not copies. */
const copyDay = (d: DayState): DayState => ({ ...d, id: null });
const draftHasContent = (w: WorkoutDraft | undefined) => !!w && (VIDEO_SECTIONS.some((sec) => sectionHasContent(w.sections, w.videos, sec)) || hasSegmentVideo(w.segmentVideos));
const dayHasContent = (d: DayState, drafts: Drafts) => !d.isRestDay && draftHasContent(d.workoutKey ? drafts[d.workoutKey] : undefined);
/** A week holds at most seven days, rest days included. */
const WEEK_MAX = PROGRAM_WEEK_MAX_DAYS;

/** A week past seven days: a mark that, hovered or focused, says why (at the page's root, so no scrolling list cuts it). */
function LongWeekMark({ week, count }: { week: number; count: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 8, left: Math.min(Math.max(8, r.left + r.width / 2 - 112), window.innerWidth - 232) });
  };
  const hide = () => setAt(null);
  return (
    <span
      ref={ref}
      tabIndex={0}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-label={`La semana ${week + 1} tiene ${count} días; el máximo es ${WEEK_MAX}`}
      className="flex shrink-0 items-center rounded-full text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="10" />
        <path d="M12 7v6M12 17h.01" />
      </svg>
      {at &&
        createPortal(
          <span
            role="tooltip"
            style={{ position: 'fixed', top: at.top, left: at.left }}
            className="pointer-events-none z-[90] w-56 rounded-lg border border-line-2 bg-surface px-3 py-2 text-[12.5px] leading-5 text-ink-2 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]"
          >
            Tiene <strong className="font-semibold text-ink">{count} días</strong>. Una semana tiene {WEEK_MAX} como máximo, contando los descansos: no se puede guardar así.
          </span>,
          document.body,
        )}
    </span>
  );
}
/** A day's place in its week, 0-based. */
const indexInWeek = (days: DayState[], i: number) => days.slice(0, i).filter((d) => d.week === days[i]?.week).length;
/** «Semana 2 · Día 3». */
const dayLabelIn = (days: DayState[], i: number) => (days[i] ? `Semana ${days[i].week + 1} · ${es.programs.day} ${indexInWeek(days, i) + 1}` : '');
/** The class video whose frame the app shows as the rutina's cover when it has none (the API picks the same one). */
const draftCoverVideo = (w: WorkoutDraft | undefined) => (w ? (w.videos.main ?? Object.values(w.segmentVideos).find(Boolean) ?? w.videos.warmup ?? w.videos.cooldown) : null);
/** The class video's name per section: «+ Agregar calentamiento en video», «Estiramiento en video · 6:41». */
const SECTION_VIDEO_LABEL: Record<VideoSection, string> = {
  main: 'Rutina en video',
  warmup: 'Calentamiento en video',
  cooldown: 'Estiramiento en video',
};
const HATCH = 'repeating-linear-gradient(135deg,#f0ece4 0 5px,#e6e1d7 5px 10px)';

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
  programPage = 'details',
  initialDay = 0,
}: {
  workout?: Workout;
  /** A saved block: the same editor on one piece of text (null → a new block). */
  block?: ReusableBlock | null;
  /** A skill: its levels are the tabs, each with an "Objetivo" section (null → a new skill). */
  skill?: Skill | null;
  /** A program: weeks of days, each day a rutina picked from the strip above the editor (null → a new program). */
  program?: Program | null;
  /** A program's page: its details, or its weeks and days (each page publishes its own changes). */
  programPage?: 'details' | 'days';
  /** The days page opens on this day (its index). */
  initialDay?: number;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  // A saved block ("bloque reutilizable") is plain rutina text with a name: the
  // same editor and preview, one tab (no warmup/cooldown), no versions,
  // settings or status.
  const blockMode = block !== undefined;
  // A skill is a rutina per level: the version tabs become the
  // levels, each one with an extra "Objetivo" section whose lines are the
  // marks that unlock the next level.
  const skillMode = skill !== undefined;
  // A program ("programa") is a calendar in whole weeks: every day is a rutina
  // of its own (structured or a video) or a rest day, chosen from the week
  // strip above the editor. Each day's rutina is saved as a workout owned by
  // the program.
  const programMode = program !== undefined;
  const basePath = blockMode ? '/bloques' : skillMode ? '/skills' : programMode ? '/programas' : '/rutinas';
  const listTitle = blockMode ? es.reusableBlocks.title : skillMode ? es.skills.title : programMode ? es.programs.title : es.workouts.title;
  const newLabel = blockMode ? 'Nuevo fragmento' : skillMode ? es.skills.new : programMode ? es.programs.new : es.workouts.new;
  const isNew = blockMode ? !block : skillMode ? !skill : programMode ? !program : !workout;
  const levelWord = skillMode ? 'nivel' : 'variante';
  const [nameError, setNameError] = useState(false);

  // A program opens on its autosaved draft when it has one (what the admin last left); what is published stays as
  // the baseline the «Cambios sin publicar» bar compares against.
  const [programOpen] = useState(() => {
    if (!program) return null;
    // The draft holds the days' unpublished work: only the days page opens on it (the details are always the live ones).
    const d = programPage === 'days' ? program.draft : null;
    if (!d)
      return {
        ...program,
        days: program.days.map((x): DayState => ({
          id: x.id,
          week: x.week,
          isRestDay: x.isRestDay,
          workoutKey: x.workoutId,
        })),
        drafts: Object.fromEntries(program.workouts.map((w) => [w.id, draftFrom(w)])) as Drafts,
      };
    // Keys of rutinas not created yet go on from where the draft left them.
    for (const w of d.workouts) {
      const m = /^new-(\d+)$/.exec(w.key);
      if (m) draftCounter = Math.max(draftCounter, Number(m[1]));
    }
    const live = new Map(program.workouts.map((w) => [w.id, w]));
    return {
      ...program,
      days: normalizeWeeks(
        d.days.map((x, i): DayState => ({
          id: x.id ?? null,
          week: x.week ?? Math.floor(i / 7),
          isRestDay: x.isRestDay,
          workoutKey: x.workoutKey ?? null,
        })),
      ),
      drafts: Object.fromEntries(d.workouts.map((w) => [w.key, draftFromInput(w, w.id ? live.get(w.id) : undefined, d.status, d.difficulty)])) as Drafts,
    };
  });
  const [name, setName] = useState(workout?.name ?? block?.name ?? skill?.name ?? programOpen?.name ?? '');
  const [description, setDescription] = useState(workout?.description ?? skill?.description ?? programOpen?.description ?? '');
  const [difficulty, setDifficulty] = useState(workout?.difficulty ?? skill?.difficulty ?? programOpen?.difficulty ?? 'beginner');
  const [status, setStatus] = useState(workout?.status ?? skill?.status ?? programOpen?.status ?? 'draft');
  const initialVideos: SectionVideos = {
    warmup: workout?.warmupVideoAssetId ?? null,
    main: workout?.videoAssetId ?? null,
    cooldown: workout?.cooldownVideoAssetId ?? null,
  };
  const [videosState, setVideosState] = useState<SectionVideos>(initialVideos);
  const [durationsState, setDurationsState] = useState<SectionDurations>({ ...EMPTY_DURATIONS });
  // The class video of each block, once the rutina has several (a program day's live in its draft).
  const [segmentVideosState, setSegmentVideosState] = useState<SegmentVideos>(workout?.segmentVideos ?? {});
  // Lengths the media fields report for block videos, by asset (display only).
  const [assetSeconds, setAssetSeconds] = useState<Record<string, number>>({});
  // Muscles added by hand to a rutina (all a video-only one has); the rest come from its exercises.
  const [extraMuscles, setExtraMuscles] = useState<string[]>(() => (workout?.muscles ?? []).filter((m) => m.manual).map((m) => m.muscleId));
  const [thumbnailAssetId, setThumbnailAssetId] = useState<string | null>(workout?.thumbnailAssetId ?? skill?.thumbnailAssetId ?? programOpen?.thumbnailAssetId ?? null);
  // The optional vertical cover, and whether it leads the app's home.
  const [posterAssetId, setPosterAssetId] = useState<string | null>(workout?.posterAssetId ?? skill?.posterAssetId ?? programOpen?.posterAssetId ?? null);
  // How each cover is framed (the part the app shows); null shows it centred.
  const [thumbnailCrop, setThumbnailCrop] = useState<CoverCrop | null>(workout?.thumbnailCrop ?? skill?.thumbnailCrop ?? programOpen?.thumbnailCrop ?? null);
  const [posterCrop, setPosterCrop] = useState<CoverCrop | null>(workout?.posterCrop ?? skill?.posterCrop ?? programOpen?.posterCrop ?? null);
  const [featured, setFeatured] = useState(workout?.featured ?? skill?.featured ?? programOpen?.featured ?? false);
  // A program's or a skill's optional trailer, and whether members may start a program from any day.
  const [trailerAssetId, setTrailerAssetId] = useState<string | null>(programOpen?.trailerAssetId ?? skill?.trailerAssetId ?? null);
  const [startAnyDay, setStartAnyDay] = useState(programOpen?.startAnyDay ?? true);
  // The program's id once it exists (a new one is created on its first autosave, before it is ever published).
  const [programId, setProgramId] = useState<string | null>(program?.id ?? null);
  // Program days: a new program starts with one empty week.
  const [days, setDays] = useState<DayState[]>(() => (programMode ? (programOpen?.days ?? []) : []));
  /** «Semana 2 · Día 3» for a day of the program. */
  const dayLabel = (i: number) => dayLabelIn(days, i);
  // The rutinas the days link, by key (the rutina's id, or new-N).
  const [drafts, setDrafts] = useState<Drafts>(() => programOpen?.drafts ?? {});
  // A draft may link rutinas the published program doesn't (picked from the catalog since): their live facts
  // (where they are used, their status) are read once the editor is up; the draft's edits stay.
  useEffect(() => {
    if (!program?.draft) return;
    const live = new Set(program.workouts.map((w) => w.id));
    const missing = program.draft.workouts.filter((w) => w.id && !live.has(w.id)).map((w) => w.id!);
    if (!missing.length) return;
    let cancelled = false;
    Promise.all(missing.map((id) => api.workouts.get(id).catch(() => null))).then((rows) => {
      if (cancelled) return;
      setDrafts((ds) => {
        const next = { ...ds };
        for (const full of rows) {
          if (!full || !next[full.id]) continue;
          next[full.id] = {
            ...next[full.id]!,
            createdHere: full.createdInProgram?.id === program.id,
            status: full.status,
            difficulty: full.difficulty,
            usedIn: {
              programs: full.usedIn.programs.filter((x) => x.id !== program.id),
              skills: full.usedIn.skills,
            },
          };
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [program]);
  // Shown as a rutina of its own in the app's catalog (a standalone rutina's setting).
  const [listed, setListed] = useState(workout?.listed ?? true);
  const [activeDay, setActiveDay] = useState(() => Math.max(0, Math.min(initialDay, (programOpen?.days.length ?? 1) - 1)));
  const activeDayState: DayState | undefined = programMode ? days[activeDay] : undefined;
  const draftOf = (d: DayState | undefined) => (d?.workoutKey ? drafts[d.workoutKey] : undefined);
  // The active day's rutina. A day nothing was written on yet has none: it reads as blank, and the
  // first edit creates its draft.
  const activeDraft = draftOf(activeDayState);
  const blank = useMemo(() => blankDraft('blank', status, difficulty), [status, difficulty]);
  const shown: WorkoutDraft = activeDraft ?? blank;
  /** Change the active day's rutina (creating it on the first edit). */
  const patchActiveDraft = (patch: Partial<WorkoutDraft> | ((w: WorkoutDraft) => Partial<WorkoutDraft>)) => {
    const day = days[activeDay];
    if (!day) return;
    if (dayNameError === activeDay && typeof patch !== 'function' && patch.name?.trim()) setDayNameError(null);
    let key = day.workoutKey;
    if (!key) {
      key = newDraftKey();
      const fresh = blankDraft(key, status, difficulty);
      setDrafts((ds) => ({
        ...ds,
        [key!]: { ...fresh, ...(typeof patch === 'function' ? patch(fresh) : patch) },
      }));
      setDays((ds) => ds.map((d, i) => (i === activeDay ? { ...d, workoutKey: key } : d)));
      return;
    }
    setDrafts((ds) => {
      const w = ds[key!];
      return w ? { ...ds, [key!]: { ...w, ...(typeof patch === 'function' ? patch(w) : patch) } } : ds;
    });
  };
  /** The days (indexes) that use a rutina. */
  const daysUsing = (key: string) => days.flatMap((d, i) => (!d.isRestDay && d.workoutKey === key ? [i] : []));
  // The day whose rutina was saved without a name: its overview opens on the name until it has one.
  const [dayNameError, setDayNameError] = useState<number | null>(null);
  // «Usar otra rutina…»: any rutina of the portal for this day.
  const [pickerOpen, setPickerOpen] = useState(false);
  /** Link a rutina of the portal to the active day: the same draft if another day has it, else loaded. */
  const linkExisting = async (w: WorkoutListItem) => {
    const key = w.id;
    if (!drafts[key]) {
      const full = await api.workouts.get(w.id);
      const variantRows = await Promise.all(full.variants.map((v) => api.workouts.get(v.id)));
      const draft = draftFrom({
        id: full.id,
        name: full.name,
        description: full.description,
        status: full.status,
        difficulty: full.difficulty,
        listed: full.listed,
        createdHere: !!programId && full.createdInProgram?.id === programId,
        thumbnailAssetId: full.thumbnailAssetId,
        posterAssetId: full.posterAssetId,
        thumbnailCrop: full.thumbnailCrop,
        posterCrop: full.posterCrop,
        extraMuscleIds: full.muscles.filter((m) => m.manual).map((m) => m.muscleId),
        hasVideo: full.hasVideo,
        isGuided: full.isGuided,
        sourceText: full.sourceText ?? serializeRutina(full, catalog),
        videoAssetId: full.videoAssetId,
        segmentVideos: full.segmentVideos ?? null,
        warmupVideoAssetId: full.warmupVideoAssetId,
        cooldownVideoAssetId: full.cooldownVideoAssetId,
        variantLabel: full.variantLabel,
        variants: variantRows.map((v) => ({
          id: v.id,
          label: v.variantLabel ?? '',
          sourceText: v.sourceText ?? serializeRutina(v, catalog),
        })),
        usedIn: {
          programs: full.usedIn.programs.filter((p) => p.id !== programId),
          skills: full.usedIn.skills,
        },
      });
      setDrafts((ds) => ({ ...ds, [key]: draft }));
    }
    setDays((ds) => ds.map((d, i) => (i === activeDay ? { ...d, workoutKey: key, isRestDay: false } : d)));
    setActiveTab(0);
  };
  /** A rutina of this day's own: a copy of its rutina that no other day, program or catalog shares. */
  const forkActiveDraft = () => {
    if (!activeDraft) return;
    const key = newDraftKey();
    setDrafts((ds) => ({
      ...ds,
      [key]: {
        ...activeDraft,
        key,
        id: null,
        createdHere: true,
        listed: false,
        status,
        difficulty,
        usedIn: NO_USAGE,
        sections: { ...activeDraft.sections },
        videos: { ...activeDraft.videos },
        segmentVideos: { ...activeDraft.segmentVideos },
        variants: activeDraft.variants.map((v) => ({
          ...v,
          id: null,
          sections: { ...v.sections },
        })),
      },
    }));
    setDays((ds) => ds.map((d, i) => (i === activeDay ? { ...d, workoutKey: key } : d)));
    toast('Este día tiene ahora su propia rutina');
  };
  // Without a cover of its own the app shows a frame of the rutina's class video: the cover field shows that frame too.
  const dayFrameVideoId = draftCoverVideo(activeDraft);
  const dayFrameVideo = useQuery({
    queryKey: ['media-view', dayFrameVideoId],
    queryFn: () => api.media.view(dayFrameVideoId!),
    enabled: !!dayFrameVideoId,
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const dayFrame = dayFrameVideo.data?.status === 'ready' ? dayFrameVideo.data.thumbnailUrl : null;
  const setDay = (i: number, patch: Partial<DayState>) => setDays((ds) => ds.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  const daysInWeek = (w: number, ds = days) => ds.filter((d) => d.week === w).length;
  // Weeks may be empty while being written (a new week waits for its first day): their count is kept apart from the days.
  const [weekTotal, setWeekTotal] = useState(() => weeksOfDays(programOpen?.days ?? []));
  const weekCount = Math.max(weekTotal, weeksOfDays(days));
  /** Set the days keeping the open day open. */
  const commitDays = (next: DayState[], open: DayState | undefined = days[activeDay]) => {
    // A week emptied by the change stays (its days are added again one by one).
    setWeekTotal(weekCount);
    setDays(next);
    const at = open ? next.indexOf(open) : -1;
    setActiveDay(at >= 0 ? at : Math.max(0, Math.min(activeDay, next.length - 1)));
  };
  /** Where a new day goes at the end of week `w` (the days are kept in week order). */
  const weekEnd = (w: number, ds = days) => {
    const after = ds.findIndex((d) => d.week > w);
    return after >= 0 ? after : ds.length;
  };
  /** Drag a day onto another: it takes that place (and that week), the rest of the list shifts (a week may go past seven while organizing; publishing refuses it). */
  const moveDay = (from: number, to: number) => {
    const moving = days[from];
    const target = days[to];
    if (!moving || !target || from === to) return;
    const moved = { ...moving, week: target.week };
    const rest = days.filter((_, i) => i !== from);
    const at = rest.indexOf(target) + (from < to && target.week === moving.week ? 1 : 0);
    commitDays([...rest.slice(0, at), moved, ...rest.slice(at)], days[activeDay] === moving ? moved : days[activeDay]);
  };
  /** Drop a day at the end of a week. */
  const moveDayToWeekEnd = (from: number, w: number) => {
    const moving = days[from];
    if (!moving) return;
    const moved = { ...moving, week: w };
    const rest = days.filter((_, i) => i !== from);
    const at = weekEnd(w, rest);
    commitDays([...rest.slice(0, at), moved, ...rest.slice(at)], days[activeDay] === moving ? moved : days[activeDay]);
  };
  /**
   * A day at the end of a week, opened on the right: a rest day; a new rutina (its settings show at once — the
   * editor opens only to write its blocks).
   */
  const addDayToWeek = (w: number, kind: 'rest' | 'new') => {
    const at = weekEnd(w);
    const day: DayState = { ...emptyDay(w), isRestDay: kind === 'rest' };
    setDays([...days.slice(0, at), day, ...days.slice(at)]);
    setActiveDay(at);
    setPartOpen(false);
    if (kind === 'new') startBlankDraft(at, w);
  };
  /**
   * The ticked days, in order, to a week (a new one when `w` is past the last), from its day `pos` (0-based; the
   * days there and after move along; past the end, they go last). A week may go past seven here; publishing refuses it.
   */
  const moveDaysToWeek = (ids: number[], w: number, pos = Infinity) => {
    const set = new Set(ids);
    const moving = days.filter((_, i) => set.has(i));
    const rest = days.filter((_, i) => !set.has(i));
    const moved = moving.map((d) => ({ ...d, week: w }));
    const inWeek = rest.flatMap((d, i) => (d.week === w ? [i] : []));
    const at = pos < inWeek.length ? inWeek[Math.max(0, pos)]! : weekEnd(w, rest);
    const next = [...rest.slice(0, at), ...moved, ...rest.slice(at)];
    const open = days[activeDay];
    commitDays(next, open && set.has(activeDay) ? moved[moving.indexOf(open)] : open);
    if (w >= weekCount) setWeekTotal(w + 1);
    setPicked(new Set(moved.map((_, k) => at + k)));
  };
  /** The ticked days made rest days (asked once when any had a rutina). */
  const makeRestDays = async (ids: number[]) => {
    if (ids.some((i) => !days[i]?.isRestDay && days[i]?.workoutKey)) {
      const ok = await confirm({
        title: ids.length === 1 ? '¿Marcar el día como descanso?' : `¿Marcar ${ids.length} días como descanso?`,
        message: 'Sus rutinas se quitan de esos días. Las escritas solo para ellos se borran al publicar; las demás siguen donde más estén.',
        confirmLabel: 'Marcar como descanso',
      });
      if (!ok) return;
    }
    const set = new Set(ids);
    setDays((ds) => ds.map((x, k) => (set.has(k) ? { ...x, isRestDay: true, workoutKey: null } : x)));
    if (set.has(activeDay)) setPartOpen(false);
    setPicked(new Set());
  };
  const removeDays = async (ids: number[]) => {
    const ok = await confirm({
      title: ids.length === 1 ? '¿Eliminar 1 día?' : `¿Eliminar ${ids.length} días?`,
      message: 'Los días que siguen en cada semana se recorren. Sus rutinas siguen donde más estén. Hasta publicar puedes descartar los cambios.',
      confirmLabel: 'Eliminar',
    });
    if (!ok) return;
    const set = new Set(ids);
    commitDays(days.filter((_, i) => !set.has(i)));
    setPartOpen(false);
    setPicked(new Set());
  };
  /** A new, empty week at the end: its days are added one by one. */
  const addWeek = () => {
    setWeekTotal(weekCount + 1);
    setRevealWeek(weekCount);
  };
  /** The week again right after it, linking the same rutinas; the weeks after move one along. */
  const duplicateWeek = (w: number) => {
    const copies = days.filter((d) => d.week === w).map((d) => ({ ...copyDay(d), week: w + 1 }));
    const shifted = days.map((d) => (d.week > w ? { ...d, week: d.week + 1 } : d));
    const at = weekEnd(w, shifted);
    commitDays([...shifted.slice(0, at), ...copies, ...shifted.slice(at)], days[activeDay] ? shifted[activeDay] : undefined);
    setWeekTotal(weekCount + 1);
    setRevealWeek(w + 1);
  };
  const removeWeek = async (w: number) => {
    if (daysInWeek(w) > 0) {
      const ok = await confirm({
        title: `¿Eliminar la semana ${w + 1}?`,
        message: 'Las semanas que siguen se recorren. Sus rutinas siguen donde más estén. Hasta publicar puedes descartar los cambios.',
        confirmLabel: 'Eliminar semana',
      });
      if (!ok) return;
    }
    const open = days[activeDay];
    const next = days.filter((d) => d.week !== w).map((d) => (d.week > w ? { ...d, week: d.week - 1 } : d));
    commitDays(next, open && open.week !== w ? next[days.filter((d, i) => i < activeDay && d.week !== w).length] : undefined);
    setWeekTotal(weekCount - 1);
    setPartOpen(false);
  };
  const removeDay = async (i: number) => {
    const d = days[i];
    if (!d) return;
    if (d.workoutKey || d.isRestDay) {
      const ok = await confirm({
        title: `¿Eliminar ${dayLabel(i)}?`,
        message: 'Los días que siguen en su semana se recorren. Hasta publicar puedes descartar los cambios.',
        confirmLabel: 'Eliminar día',
      });
      if (!ok) return;
    }
    commitDays(days.filter((_, k) => k !== i));
    setPartOpen(false);
  };
  /** The day becomes a rest day; its rutina leaves the day (one written only for it, that nothing else uses, goes on save). */
  const makeRestDay = async (i: number) => {
    const d = days[i];
    if (!d || d.isRestDay) return;
    const w = d.workoutKey ? drafts[d.workoutKey] : undefined;
    if (w) {
      const onlyHere = w.createdHere && !w.listed && days.filter((x) => !x.isRestDay && x.workoutKey === d.workoutKey).length === 1 && !w.usedIn.programs.length && !w.usedIn.skills.length;
      const ok = await confirm({
        title: `¿Marcar ${dayLabel(i)} como descanso?`,
        message: onlyHere
          ? `Su rutina «${w.name.trim() || 'Sin nombre'}» solo está en este día: al publicar se borra.`
          : `Su rutina «${w.name.trim() || 'Sin nombre'}» se quita del día, pero sigue donde más esté.`,
        confirmLabel: 'Marcar como descanso',
      });
      if (!ok) return;
    }
    setDays((ds) => ds.map((x, k) => (k === i ? { ...x, isRestDay: true, workoutKey: null } : x)));
    if (i === activeDay) {
      setPartOpen(false);
      setActiveTab(0);
    }
  };
  // In program mode the sections' videos (and what the editor shows) belong to the active day's rutina.
  const videos = programMode ? shown.videos : videosState;
  const durations = programMode ? shown.durations : durationsState;
  const setVideo = (sec: VideoSection, id: string | null) => (programMode ? patchActiveDraft((w) => ({ videos: { ...w.videos, [sec]: id } })) : setVideosState((v) => ({ ...v, [sec]: id })));
  // Read from Stream by the media field, for the duration shown while editing (the API stores its own from the asset).
  const setVideoDuration = (sec: VideoSection, secs: number | null) =>
    programMode ? patchActiveDraft((w) => ({ durations: { ...w.durations, [sec]: secs } })) : setDurationsState((v) => ({ ...v, [sec]: secs }));
  const segmentVideos = programMode ? shown.segmentVideos : segmentVideosState;
  const setSegmentVideos = (fn: (v: SegmentVideos) => SegmentVideos) => (programMode ? patchActiveDraft((w) => ({ segmentVideos: fn(w.segmentVideos) })) : setSegmentVideosState(fn));
  // The blocks' videos' lengths (the cards and the estimate say them) are read from the library once, until a media field reports them.
  const segmentVideoIds = [...new Set([...Object.values(segmentVideos), ...(programMode ? Object.values(drafts).flatMap((w) => Object.values(w.segmentVideos)) : [])])]
    .filter((id) => id && assetSeconds[id] === undefined)
    .join(',');
  useEffect(() => {
    for (const id of segmentVideoIds ? segmentVideoIds.split(',') : []) {
      void qc
        .fetchQuery({
          queryKey: ['media-view', id],
          queryFn: () => api.media.view(id),
          staleTime: 5 * 60 * 1000,
          retry: false,
        })
        .then((a) => {
          if (a.durationSeconds) setAssetSeconds((m) => (m[id] === undefined ? { ...m, [id]: a.durationSeconds! } : m));
        })
        .catch(() => undefined);
    }
  }, [segmentVideoIds, qc]);
  // Every day's videos are read (and their poster frames fetched) up front, so changing day shows its video at once.
  const dayVideoIds = programMode
    ? [
        ...new Set(
          Object.values(drafts)
            .flatMap((w) => [...VIDEO_SECTIONS.map((sec) => w.videos[sec]), ...Object.values(w.segmentVideos)])
            .filter((v): v is string => !!v),
        ),
      ].join(',')
    : '';
  useEffect(() => {
    for (const id of dayVideoIds ? dayVideoIds.split(',') : []) {
      void qc
        .prefetchQuery({
          queryKey: ['media-view', id],
          queryFn: () => api.media.view(id),
          staleTime: 5 * 60 * 1000,
          retry: false,
        })
        .then(() => {
          const a = qc.getQueryData<{ status: string; thumbnailUrl: string | null }>(['media-view', id]);
          if (a?.status === 'ready' && a.thumbnailUrl) new Image().src = a.thumbnailUrl;
        });
    }
  }, [dayVideoIds, qc]);
  // A program's page: its days (each one opens on its rutina), its weeks at a glance, or the program's settings.
  // A rutina or a skill has one page: the overview (its settings and the parts of the day as cards), and each part's editor.
  // A program opens on its overview (its settings and its weeks); a day opens a page of its own («editor»).
  const [view, setView] = useState<'editor' | 'weeks' | 'settings'>(programMode && programPage === 'details' ? 'settings' : 'editor');
  // The days page: a day dragged in the sidebar, and the weeks folded there.
  const dayDragFrom = useRef<number | null>(null);
  // A week just added is scrolled into view in the sidebar (else adding one at the bottom looks like nothing happened).
  const [revealWeek, setRevealWeek] = useState<number | null>(null);
  useEffect(() => {
    if (revealWeek === null) return;
    document.querySelector(`[data-week="${revealWeek}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setRevealWeek(null);
  }, [revealWeek]);
  // The drag shown before the drop: the day being dragged, and where it would land (before a day, or at a week's end).
  const [dayDragging, setDayDragging] = useState<number | null>(null);
  const [dayDragOver, setDayDragOver] = useState<{ i: number } | { w: number } | null>(null);
  // Ticked days (Shopify's collection items): moved to a week, made rest days or removed together.
  const [picked, setPicked] = useState<Set<number>>(new Set());
  // «Mover»: the week and the day (within it) the ticked days go to.
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveWeek, setMoveWeek] = useState(0);
  const [moveDayAt, setMoveDayAt] = useState('1');
  const moveRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moveOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!moveRef.current?.contains(e.target as Node)) setMoveOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMoveOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moveOpen]);
  // A day added or removed elsewhere: the ticks no longer point at the same days.
  const [pickedFor, setPickedFor] = useState(days.length);
  if (pickedFor !== days.length) {
    setPickedFor(days.length);
    setPicked(new Set());
  }
  const [foldedWeeks, setFoldedWeeks] = useState<Set<number>>(new Set());
  // The open day is in the address (reloading or sharing it opens the same day).
  useEffect(() => {
    if (!programMode || programPage !== 'days' || !program?.id) return;
    window.history.replaceState(null, '', `/programas/${program.id}/dias?dia=${activeDay + 1}`);
  }, [programMode, programPage, program?.id, activeDay]);
  const settingsOpen = programMode && view === 'settings';
  // A part of the day (the warm-up, a block, the stretch, a level's goal) is open in the editor; else the overview.
  // A reusable snippet is one text, so it is always open; everything else opens on its overview.
  const [partOpen, setPartOpen] = useState(blockMode);
  // A skill opens on its overview (its levels listed); a click on one opens the level's page, its parts there.
  const [levelOpen, setLevelOpen] = useState(false);
  // What the part's editor shows: its text, or its class video («Texto | Video» in the header).
  const [partView, setPartView] = useState<'text' | 'video' | 'goal'>('text');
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
    () =>
      new Catalog(
        (exList?.data ?? []).map((e) => ({
          id: e.id,
          name: e.name,
          aliases: e.aliases,
          archived: !!e.archivedAt,
        })),
      ),
    [exList],
  );
  const catalogReady = !!exList;
  const exerciseMuscles = useMemo(() => new Map((exList?.data ?? []).map((e) => [e.id, e.muscleIds])), [exList]);

  // The rutina text, one piece per section (each section is a tab). Seeded once
  // the catalog is available (names come from it).
  const [sections, setSections] = useState<SectionTexts | null>(null);
  const [activeSection, setActiveSection] = useState<BlockSection>('main');
  // The segment («bloque», or a version of one) of the main section open in the editor.
  const [segmentIdx, setSegmentIdx] = useState(0);
  useEffect(() => {
    if (sections === null && catalogReady) {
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
  }, [sections, catalogReady, workout, catalog, blockMode, block, skillMode, skill, programMode]);

  // Variants (RX / Escalada / …): versions of the whole rutina, switched from
  // the tab bar. Each is a full rutina row linked to this one; loaded once the
  // catalog is ready, saved/created/removed alongside the base on "Guardar".
  type VariantTab = { id: string | null; label: string; sections: SectionTexts };
  const [baseLabel, setBaseLabel] = useState(workout?.variantLabel ?? skill?.levels[0]?.name ?? (skillMode ? 'Nivel 1' : ''));
  // In skill mode the base tab is level 1 (this is its id); the "variants" are the other levels.
  const [baseLevelId, setBaseLevelId] = useState<string | null>(skill?.levels[0]?.id ?? null);
  const [variants, setVariants] = useState<VariantTab[] | null>(
    skillMode ? (skill?.levels ?? []).slice(1).map((l) => ({ id: l.id, label: l.name, sections: splitSections(l.sourceText) })) : workout?.variants?.length ? null : [],
  );
  const [removedVariantIds, setRemovedVariantIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState(0); // 0 = base, n = variants[n-1]
  const [tabDialog, setTabDialog] = useState<{
    mode: 'add' | 'rename';
    index: number;
    label: string;
  } | null>(null);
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
  // In a program the versions are the active day's rutina's; elsewhere the rutina's or the skill's levels.
  const tabs: VariantTab[] = programMode ? shown.variants : (variants ?? []);
  const shownBaseLabel = programMode ? shown.baseLabel : baseLabel;
  const versionList = [{ id: 'base', label: shownBaseLabel.trim() || (skillMode ? 'Nivel 1' : 'Principal') }, ...tabs.map((v, i) => ({ id: v.id ?? `new-${i}`, label: v.label }))];
  // A day opens on its overview, on its own version.
  const [tabDay, setTabDay] = useState(activeDay);
  if (tabDay !== activeDay) {
    setTabDay(activeDay);
    setActiveTab(0);
    setPartOpen(false);
    setSegmentIdx(0);
  }
  const activeVariant = activeTab > 0 ? tabs[activeTab - 1] : undefined;
  const activeSections = activeVariant ? activeVariant.sections : programMode ? shown.sections : (sections ?? EMPTY_SECTIONS);
  /** Change the active day's rutina's versions (program mode). */
  const setDayVariants = (fn: (vs: DayVariant[]) => DayVariant[]) => patchActiveDraft((w) => ({ variants: fn(w.variants) }));
  /** Set one section's text in the active version (or day). */
  const setSectionText = (sec: BlockSection, v: string) => {
    if (programMode && activeTab > 0) setDayVariants((vs) => vs.map((t, i) => (i === activeTab - 1 ? { ...t, sections: { ...t.sections, [sec]: v } } : t)));
    else if (programMode) patchActiveDraft((w) => ({ sections: { ...w.sections, [sec]: v } }));
    else if (activeTab === 0) setSections((sc) => ({ ...(sc ?? EMPTY_SECTIONS), [sec]: v }));
    else setVariants((vs) => (vs ?? []).map((t, i) => (i === activeTab - 1 ? { ...t, sections: { ...t.sections, [sec]: v } } : t)));
  };
  // The main section may be written in SEGMENTS («bloques»: «== Fuerza ==» headers in the text), the
  // pieces the member does and logs one at a time; a block may come in VERSIONS («== Metcon · Escalada ==»),
  // of which the member picks one. The overview lists the parts of the day as cards (the warm-up, each
  // block, the stretch); opening one shows its editor, a block's with its versions as small tabs above.
  // A reusable snippet or a skill level is one text.
  // A rutina and a skill level are written in blocks (each block's goals met in a session of it); a fragment is one piece.
  const canSegment = !blockMode;
  const mainSegments = useMemo(() => splitSegments(activeSections.main), [activeSections.main]);
  const activeSegment = Math.min(segmentIdx, mainSegments.length - 1);
  const segmentGroups = useMemo(() => groupSegments(mainSegments), [mainSegments]);
  const activeGroup = Math.max(
    0,
    segmentGroups.findIndex((g) => g.members.includes(activeSegment)),
  );
  const manyBlocks = segmentGroups.length > 1;
  const showOverview = !blockMode && !partOpen;
  // Only the main section is edited block by block: the warm-up and the stretch are one text each.
  const segmentedEditing = canSegment && activeSection === 'main' && mainSegments.length > 1;
  const setSegments = (next: SegmentText[]) => setSectionText('main', joinSegments(next));
  const value = segmentedEditing ? (mainSegments[activeSegment]?.text ?? '') : activeSections[activeSection];
  const setValue = (v: string) => (segmentedEditing ? setSegments(mainSegments.map((s, i) => (i === activeSegment ? { ...s, text: v } : s))) : setSectionText(activeSection, v));
  /** Open a part of the day (a section; the block is `segmentIdx`) in the editor. */
  const openPart = (sec: BlockSection) => {
    setActiveSection(sec);
    setPartOpen(true);
    setPartView('text');
    setStartPick(null);
    setStartAgain(false);
  };
  const openGroup = (gi: number) => {
    const g = segmentGroups[gi];
    if (!g) return;
    setSegmentIdx(g.members.includes(activeSegment) ? activeSegment : g.members[0]!);
    openPart('main');
  };
  // ---- The blocks' class videos ---------------------------------------------------------------------
  // `segmentVideos` holds one per block and per version, keyed «N» (block N's own text) or «N:Versión». A rutina
  // that is one block with no versions keeps its class in `videos.main` instead; the video moves between the two
  // as blocks or versions appear and go, so the API and the app always find it where they look.
  const segKey = (gi: number, variant: string | null) => (variant ? `${gi}:${variant}` : String(gi));
  const parseSegKey = (k: string): { index: number; variant: string | null } => {
    const at = k.indexOf(':');
    return at < 0 ? { index: Number(k), variant: null } : { index: Number(k.slice(0, at)), variant: k.slice(at + 1) || null };
  };
  /** Whether a block's videos live in `segmentVideos` (several blocks, or versions) rather than in `videos.main`. */
  const inStore = (groups: SegmentGroup[], gi: number) => groups.length > 1 || (groups[gi]?.members.length ?? 0) > 1;
  /** The store rewritten through `fn` (null drops a video); then, if the day is back to one block with no versions, its video returns to `videos.main`. */
  const retargetVideos = (
    nextGroups: SegmentGroup[],
    fn: (key: { index: number; variant: string | null }) => { index: number; variant: string | null } | null,
    from: SegmentVideos = segmentVideos,
  ) => {
    const next: SegmentVideos = {};
    for (const [k, id] of Object.entries(from)) {
      const to = fn(parseSegKey(k));
      if (to && id) next[segKey(to.index, to.variant)] = id;
    }
    if (!inStore(nextGroups, 0)) {
      const only = next['0'] ?? Object.values(next)[0] ?? null;
      setSegmentVideos(() => ({}));
      if (only) setVideo('main', only);
      return;
    }
    setSegmentVideos(() => next);
  };
  /** The rutina's main video becomes block 0's own when the store starts being used (a second block, or a first version). */
  const moveMainIntoStore = () => {
    if (!inStore(segmentGroups, 0) && videos.main) {
      setSegmentVideos((v) => ({ ...v, '0': videos.main! }));
      setVideo('main', null);
    }
  };
  const addSegment = () => {
    moveMainIntoStore();
    setSegments([...mainSegments, { label: '', variant: '', text: '' }]);
    setSegmentIdx(mainSegments.length);
    openPart('main');
    // Straight into the editor, ready to type: the start options are for a part opened empty, not one just added.
    setDirectToEditor(true);
  };
  const addVersion = (g: SegmentGroup) => {
    moveMainIntoStore();
    const at = g.members[g.members.length - 1]! + 1;
    const next = [...mainSegments];
    next.splice(at, 0, { label: g.label, variant: `Versión ${g.members.length + 1}`, text: '' });
    setSegments(next);
    setSegmentIdx(at);
    openPart('main');
  };
  const renameBlock = (g: SegmentGroup, label: string) => setSegments(mainSegments.map((s, i) => (g.members.includes(i) ? { ...s, label } : s)));
  /** A version's new name («Principal», the unnamed one, becomes a named version): its text keeps it, and so does its video's key. */
  const renameVersion = (i: number, variant: string) => {
    const gi = segmentGroups.findIndex((g) => g.members.includes(i));
    const old = mainSegments[i]?.variant ?? '';
    if (old === variant) return;
    setSegments(mainSegments.map((s, j) => (j === i ? { ...s, variant } : s)));
    if (gi >= 0 && inStore(segmentGroups, gi)) {
      setSegmentVideos((v) => {
        const id = v[segKey(gi, old || null)];
        if (!id) return v;
        const next = { ...v };
        delete next[segKey(gi, old || null)];
        next[segKey(gi, variant || null)] = id;
        return next;
      });
    }
  };
  const removeMembers = (idxs: number[]) => {
    const next = mainSegments.filter((_, i) => !idxs.includes(i));
    const nextSegments = next.length ? next : [{ label: '', variant: '', text: '' }];
    setSegments(nextSegments);
    setSegmentIdx(Math.max(0, Math.min(...idxs) - 1));
    // The videos follow: a block or a version removed takes its video along, the blocks left keep theirs under their new index.
    const kept = segmentGroups.flatMap((g, gi) => (g.members.every((i) => idxs.includes(i)) ? [] : [gi]));
    const removedKeys = new Set(
      idxs.flatMap((i) => {
        const gi = segmentGroups.findIndex((g) => g.members.includes(i));
        return gi < 0 ? [] : [segKey(gi, mainSegments[i]?.variant || null)];
      }),
    );
    retargetVideos(groupSegments(nextSegments), ({ index, variant }) => {
      if (removedKeys.has(segKey(index, variant))) return null;
      const to = kept.indexOf(index);
      return to < 0 ? null : { index: to, variant };
    });
  };
  // Removing a block or a version: a dialog first when it has text, and «Deshacer» in the toast after.
  const removeWithUndo = async (idxs: number[], what: string, hasText: boolean, closesEditor = false) => {
    if (hasText) {
      const ok = await confirm({
        title: `¿Quitar ${what}?`,
        message: 'Se pierde lo que tiene escrito. Justo después podrás deshacerlo.',
        confirmLabel: 'Quitar',
      });
      if (!ok) return;
    }
    const before = mainSegments;
    const beforeIdx = segmentIdx;
    const beforeOpen = partOpen;
    const beforeVideos = segmentVideos;
    const beforeMain = videos.main;
    removeMembers(idxs);
    if (closesEditor) setPartOpen(false);
    toast(
      <span>
        {what.charAt(0).toUpperCase() + what.slice(1)} {idxs.length > 1 || what.startsWith('el ') ? 'quitado' : 'quitada'} ·{' '}
        <button
          type="button"
          className="font-semibold underline"
          onClick={() => {
            setSegments(before);
            setSegmentIdx(beforeIdx);
            setSegmentVideos(() => beforeVideos);
            setVideo('main', beforeMain);
            setPartOpen(beforeOpen);
          }}
        >
          Deshacer
        </button>
      </span>,
    );
  };
  const versionName = (s: SegmentText) => s.variant || 'Principal';
  const groupHasText = (g: SegmentGroup) => g.members.some((i) => mainSegments[i]!.text.trim());
  /** «Fuerza», «Bloque 2», or «Rutina» when the day is one block. */
  const blockName = (gi: number) => segmentGroups[gi]?.label.trim() || (manyBlocks ? `Bloque ${gi + 1}` : 'Rutina');
  /** The class video of a block in one version (null: the block's own text); the rutina's main video when the store is not in use. */
  const blockVideo = (gi: number, variant: string | null): string | null => (inStore(segmentGroups, gi) ? (segmentVideos[segKey(gi, variant)] ?? null) : videos.main);
  /** Any class a block has (its own, else a version's): what its card shows and the estimate counts. */
  const blockAnyVideo = (gi: number): string | null =>
    inStore(segmentGroups, gi) ? (segmentVideos[String(gi)] ?? Object.entries(segmentVideos).find(([k]) => parseSegKey(k).index === gi)?.[1] ?? null) : videos.main;
  const setBlockVideo = (gi: number, variant: string | null, id: string | null) => {
    if (!inStore(segmentGroups, gi)) return setVideo('main', id);
    setSegmentVideos((v) => {
      const next = { ...v };
      if (id) next[segKey(gi, variant)] = id;
      else delete next[segKey(gi, variant)];
      return next;
    });
  };
  const videoSeconds = (id: string | null): number | null => (id ? (assetSeconds[id] ?? (id === videos.main ? durations.main : null)) : null);
  // Dragging a card reorders the list live (`dragOrder`: the blocks in their would-be order); the drop keeps it.
  const [segDrag, setSegDrag] = useState<number | null>(null);
  const [dragOrder, setDragOrder] = useState<number[] | null>(null);
  // A block card's «⋯» menu (Editar, Cambiar nombre, Eliminar), and the block whose name is being typed in its card.
  // The warm-up and the stretch show as cards only once they have something (or were just added from «Agregar»).
  const [addedEdges, setAddedEdges] = useState<('warmup' | 'cooldown')[]>([]);
  const edgeShown = (sec: 'warmup' | 'cooldown') => sectionHasContent(activeSections, videos, sec) || addedEdges.includes(sec);
  const addEdge = (sec: 'warmup' | 'cooldown') => {
    setAddedEdges((e) => (e.includes(sec) ? e : [...e, sec]));
    openPart(sec);
    setDirectToEditor(true);
  };
  const [renamingGroup, setRenamingGroup] = useState<{ index: number; label: string } | null>(null);
  // The block crumb's menu of versions, and the version (a segment index) being renamed in a dialog.
  const [crumbMenu, setCrumbMenu] = useState(false);
  const crumbMenuRef = useRef<HTMLDivElement>(null);
  const [versionDialog, setVersionDialog] = useState<{ index: number; label: string } | null>(null);
  useEffect(() => {
    if (!crumbMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!crumbMenuRef.current?.contains(e.target as Node)) setCrumbMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCrumbMenu(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [crumbMenu]);
  const groupIdxs = segmentGroups.map((_, i) => i);
  const endDrag = () => {
    setSegDrag(null);
    setDragOrder(null);
  };
  // ---- The parts of the day as cards --------------------------------------------
  const fmtSeconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const partLines = (text: string) =>
    text
      .split('\n')
      .filter((l) => l.trim())
      .slice(0, 4);
  /** What a part holds, under its title: its first lines, its class video, or that it is empty. */
  const partBody = (text: string, video: string | null, seconds: number | null, emptyNote: string) => {
    const lines = partLines(text);
    return (
      <>
        {video && (
          <div className="flex items-center gap-1.5 font-mono text-[12px] leading-5 text-ink-2">
            <KindIcon kind="video" />
            Clase en video{seconds ? ` · ${fmtSeconds(seconds)}` : ''}
          </div>
        )}
        {lines.length ? (
          <pre className="m-0 whitespace-pre-wrap font-mono text-[12px] leading-5 text-ink-2">{lines.join('\n')}</pre>
        ) : (
          !video && <div className="font-mono text-[12px] text-faint-2">{emptyNote}</div>
        )}
      </>
    );
  };
  // The goals of the version open, for each block's card and the «Objetivo» tab's count.
  const goalsNow = useMemo(() => goalsFrom(parseRutina(joinSections(activeSections), { catalog })), [activeSections, catalog]);
  /** A block's goals: its own (`variant` null) or a version's; the card shows the block's own. */
  const blockGoals = (gi: number, variant: string | null = null) => goalsNow.filter((g) => (!manyBlocks || g.segmentIndex === gi) && (g.segmentVariant ?? null) === variant);
  /** A block's goals in its editor: the version and block open, «Objetivo» showing. */
  const openBlockGoals = (level: number | null, gi: number) => {
    if (level !== null) {
      setActiveTab(level);
      setLevelOpen(true);
    }
    const secs = level === null ? activeSections : level === 0 ? (sections ?? EMPTY_SECTIONS) : (tabs[level - 1]?.sections ?? EMPTY_SECTIONS);
    const groups = groupSegments(splitSegments(secs.main));
    setSegmentIdx(groups[gi]?.members[0] ?? 0);
    openPart('main');
    setPartView('goal');
  };
  const partCardClass = 'group flex cursor-pointer items-stretch gap-3 rounded-xl border bg-surface p-3 text-left shadow-card hover:border-ink-3';
  // ---- Each card's own actions, as icons: a pencil by the name (rename, blocks only) and a trash can on the right ----
  const cardIcon = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 opacity-0 hover:bg-surface-3 hover:text-ink focus:opacity-100 group-hover:opacity-100';
  const trashIcon = (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
  const pencilIcon = (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
  /** The warm-up or the stretch goes (its text and its video), after a word when it has text; the card disappears. */
  const removeEdge = async (sec: 'warmup' | 'cooldown') => {
    const what = sec === 'warmup' ? 'el calentamiento' : 'el estiramiento';
    if (activeSections[sec].trim()) {
      const ok = await confirm({ title: `¿Quitar ${what}?`, message: 'Se pierde lo que tiene escrito. Justo después podrás deshacerlo.', confirmLabel: 'Quitar' });
      if (!ok) return;
    }
    const before = { text: activeSections[sec], video: videos[sec], edges: addedEdges };
    setSectionText(sec, '');
    setVideo(sec, null);
    setAddedEdges((e) => e.filter((x) => x !== sec));
    if (partOpen && activeSection === sec) setPartOpen(false);
    toast(
      <span>
        {what.charAt(0).toUpperCase() + what.slice(1)} quitado ·{' '}
        <button
          type="button"
          className="font-semibold underline"
          onClick={() => {
            setSectionText(sec, before.text);
            setVideo(sec, before.video);
            setAddedEdges(before.edges);
          }}
        >
          Deshacer
        </button>
      </span>,
    );
  };
  /** The warm-up and the stretch: optional parts around the blocks, each written, a video, or both. */
  const edgeCard = (sec: 'warmup' | 'cooldown') => (
    <div key={sec} onClick={() => openPart(sec)} className={cn(partCardClass, 'border-line')}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex h-7 items-center gap-2">
          <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{SECTION_TAB[sec]}</span>
          {!skillMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void removeEdge(sec);
              }}
              className={cn(cardIcon, 'hover:text-danger')}
              title={`Quitar ${SECTION_TAB[sec].toLowerCase()}`}
              aria-label={`Quitar ${SECTION_TAB[sec].toLowerCase()}`}
            >
              {trashIcon}
            </button>
          )}
        </div>
        {partBody(activeSections[sec], videos[sec], durations[sec], 'Vacío')}
      </div>
    </div>
  );
  const blockCards = (dragOrder ?? groupIdxs).map((gi) => {
    const g = segmentGroups[gi]!;
    const first = mainSegments[g.members[0]!]!;
    const renaming = renamingGroup?.index === gi;
    const commitRenameGroup = () => {
      if (renamingGroup?.index === gi) renameBlock(g, renamingGroup.label.trim());
      setRenamingGroup(null);
    };
    return (
      <div
        key={`card-${gi}`}
        draggable={manyBlocks && !renaming}
        onDragStart={(e) => {
          setSegDrag(gi);
          setDragOrder(groupIdxs);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(gi));
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (segDrag === null || segDrag === gi) return;
          // Slide the dragged card into this one's place.
          const cur = dragOrder ?? groupIdxs;
          const next = cur.filter((x) => x !== segDrag);
          next.splice(cur.indexOf(gi), 0, segDrag);
          if (next.some((x, k) => x !== cur[k])) setDragOrder(next);
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragOrder) {
            const next = dragOrder.flatMap((k) => segmentGroups[k]!.members.map((i) => mainSegments[i]!));
            setSegments(next);
            retargetVideos(groupSegments(next), ({ index, variant }) => {
              const to = dragOrder.indexOf(index);
              return to < 0 ? null : { index: to, variant };
            });
            setSegmentIdx(0);
          }
          endDrag();
        }}
        onDragEnd={endDrag}
        onClick={() => !renaming && openGroup(gi)}
        title={manyBlocks ? 'Clic para editar · arrastra para cambiar el orden' : 'Clic para editar'}
        className={cn(partCardClass, 'transition-opacity', segDrag === gi ? 'border-accent opacity-50' : 'border-line', manyBlocks && !renaming && 'active:cursor-grabbing')}
      >
        {/* The grip says the card is dragged to reorder (the whole card drags; this is the sign). */}
        {manyBlocks && (
          <div
            className="-ml-1 flex w-4 shrink-0 cursor-grab items-center justify-center self-stretch text-faint-2 group-hover:text-ink-3 active:cursor-grabbing"
            title="Arrastra para cambiar el orden"
            aria-hidden
          >
            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
              <circle cx="2.5" cy="2.5" r="1.5" />
              <circle cx="7.5" cy="2.5" r="1.5" />
              <circle cx="2.5" cy="8" r="1.5" />
              <circle cx="7.5" cy="8" r="1.5" />
              <circle cx="2.5" cy="13.5" r="1.5" />
              <circle cx="7.5" cy="13.5" r="1.5" />
            </svg>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex h-7 items-center gap-1">
            {renaming ? (
              <input
                autoFocus
                value={renamingGroup!.label}
                onChange={(e) => setRenamingGroup({ index: gi, label: e.target.value })}
                onBlur={commitRenameGroup}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRenameGroup();
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    setRenamingGroup(null);
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                placeholder={manyBlocks ? `Bloque ${gi + 1}` : 'Rutina'}
                aria-label="Nombre del bloque"
                className="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-0.5 text-[15px] font-semibold text-ink outline-none placeholder:text-muted-2"
              />
            ) : (
              <>
                <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{blockName(gi)}</span>
                {/* A rutina of one block can name it too («Rutina» is only what an unnamed one shows). */}
                {canSegment && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setRenamingGroup({ index: gi, label: g.label });
                    }}
                    className={cardIcon}
                    title="Cambiar nombre"
                    aria-label={`Cambiar nombre de ${blockName(gi)}`}
                  >
                    {pencilIcon}
                  </button>
                )}
                <span className="flex-1" />
                {manyBlocks && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeWithUndo(g.members, g.label ? `el bloque ${g.label}` : 'el bloque', groupHasText(g));
                    }}
                    className={cn(cardIcon, 'hover:text-danger')}
                    title="Eliminar el bloque"
                    aria-label={`Eliminar ${blockName(gi)}`}
                  >
                    {trashIcon}
                  </button>
                )}
              </>
            )}
          </div>
          {/* The block's text, and on its right (the card is wide) its goals stacked, one per line. */}
          <div className="flex items-start gap-6">
            <div className="min-w-0 flex-1">{partBody(first.text, blockAnyVideo(gi), videoSeconds(blockAnyVideo(gi)), 'Vacío')}</div>
            {!blockMode && !programMode && blockGoals(gi).length > 0 && (
              <div className="flex w-[220px] shrink-0 flex-col gap-1 border-l border-line-3 pl-4">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-accent-dark">Objetivo</span>
                {blockGoals(gi).map((g) => (
                  <span key={`${g.exerciseId}-${g.metric}`} className="truncate text-[12.5px] text-ink-2">
                    {skillGoalLabel(g)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  });
  /** The day as the member will do it: the warm-up, the blocks (one or several), the stretch; a level's goal after. */
  const addItems: ActionItem[] = [
    ...(!edgeShown('warmup') ? [{ label: 'Calentamiento', onSelect: () => addEdge('warmup') }] : []),
    ...(canSegment ? [{ label: 'Bloque', onSelect: addSegment }] : []),
    ...(!edgeShown('cooldown') ? [{ label: 'Estiramiento', onSelect: () => addEdge('cooldown') }] : []),
  ];
  const partsList = (
    <div data-tour="parts" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{manyBlocks ? 'Bloques' : 'Rutina'}</h3>
          {manyBlocks && <p className="mt-0.5 text-[12px] leading-4 text-ink-3">El alumno los hace y registra por separado. Arrastra una tarjeta para cambiar el orden.</p>}
        </div>
        {addItems.length > 0 && <ActionsMenu label="Agregar" items={addItems} size="sm" />}
      </div>
      {edgeShown('warmup') && edgeCard('warmup')}
      {blockCards}
      {edgeShown('cooldown') && edgeCard('cooldown')}
    </div>
  );
  // The last crumb of a block is a menu of its versions («Metcon · Escalada ▾»): switch, add, rename or remove one.
  // A level's blocks have one version each: its crumb is the block's name alone (no versions menu).
  const versionMenuCrumb =
    canSegment && activeSection === 'main' && !(skillMode && (segmentGroups[activeGroup]?.members.length ?? 0) <= 1)
      ? (() => {
          const g = segmentGroups[activeGroup]!;
          const several = g.members.length > 1;
          const current = mainSegments[activeSegment]!;
          const label = `${blockName(activeGroup)}${several ? ` · ${versionName(current)}` : ''}`;
          return (
            <div ref={crumbMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setCrumbMenu((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={crumbMenu}
                title="Las versiones de este bloque"
                className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-ink hover:bg-surface-3', crumbMenu && 'bg-surface-3')}
              >
                {label}
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-ink-3"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {crumbMenu && (
                <div role="menu" className="absolute left-0 top-full z-20 mt-1 w-64 rounded-xl border border-line-2 bg-surface p-1 font-sans shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]">
                  <p className="px-2.5 pb-1 pt-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-2">Versiones</p>
                  {g.members.map((i) => {
                    const s = mainSegments[i]!;
                    const on = i === activeSegment;
                    const iconBtn = 'inline-flex h-6 w-6 items-center justify-center rounded text-ink-3 opacity-0 hover:bg-surface-3 hover:text-ink focus:opacity-100 group-hover/row:opacity-100';
                    return (
                      <div
                        key={i}
                        role="menuitemradio"
                        tabIndex={0}
                        aria-checked={on}
                        onClick={() => {
                          setSegmentIdx(i);
                          setCrumbMenu(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSegmentIdx(i);
                            setCrumbMenu(false);
                          }
                        }}
                        className={cn(
                          'group/row flex w-full cursor-pointer items-center gap-2 rounded-lg py-1 pl-2.5 pr-1 text-left text-[13px]',
                          on ? 'bg-accent-tint font-semibold text-accent-dark' : 'text-ink-2 hover:bg-surface-2',
                        )}
                      >
                        <span className="flex w-3.5 shrink-0 justify-center">
                          {on && (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate py-0.5">{versionName(s)}</span>
                        {/* Rename and remove, as icons side by side on the row (naming «Principal» makes it a named version) */}
                        <span className="flex shrink-0 items-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCrumbMenu(false);
                              setVersionDialog({ index: i, label: s.variant });
                            }}
                            className={iconBtn}
                            title={s.variant ? 'Cambiar nombre' : 'Ponerle nombre (deja de ser «Principal»)'}
                            aria-label={`Cambiar nombre de ${versionName(s)}`}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </button>
                          {several && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCrumbMenu(false);
                                void removeWithUndo([i], `la versión ${versionName(s)}`, !!s.text.trim());
                              }}
                              className={cn(iconBtn, 'hover:text-danger')}
                              title="Eliminar la versión"
                              aria-label={`Eliminar la versión ${versionName(s)}`}
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M18 6 6 18" />
                                <path d="m6 6 12 12" />
                              </svg>
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                  <div className="my-1 h-px bg-line-3" />
                  {(
                    [{ label: 'Nueva versión', run: () => addVersion(g) }] as {
                      label: string;
                      run: () => void;
                      danger?: boolean;
                    }[]
                  ).map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setCrumbMenu(false);
                        item.run();
                      }}
                      className={cn('flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold hover:bg-surface-2', item.danger ? 'text-accent-dark' : 'text-ink')}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })()
      : null;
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
      setDrafts(
        Object.fromEntries(
          Object.entries(drafts).map(([k, w]) => [
            k,
            {
              ...w,
              sections: renameSections(w.sections),
              variants: w.variants.map((v) => ({ ...v, sections: renameSections(v.sections) })),
            },
          ]),
        ),
      );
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
    if (skillMode) {
      setPartOpen(false);
      setLevelOpen(true);
    }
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
      if (index === 0) patchActiveDraft({ baseLabel: label });
      else setDayVariants((vs) => vs.map((t, i) => (i === index - 1 ? { ...t, label } : t)));
    } else if (index === 0) setBaseLabel(label);
    else setVariants((vs) => (vs ?? []).map((t, i) => (i === index - 1 ? { ...t, label } : t)));
  };
  // Preview, duration and saving read the whole document; the editor's
  // diagnostics follow the active tab alone (its line numbers).
  const parsed = useMemo(() => parseRutina(doc, { catalog }), [doc, catalog]);
  const parsedTab = useMemo(() => parseRutina(value, { catalog }), [value, catalog]);
  /** Open the editor on the part a document line belongs to (an error to fix): its section, and for the main one its block. */
  const openLine = (p: typeof parsed, line: number) => {
    const sec = p.lines[line]?.section ?? 'main';
    if (sec === 'main' && canSegment) {
      const seg = p.segments.filter((s) => s.line <= line).length - 1;
      if (seg >= 0) setSegmentIdx(seg);
    }
    openPart(sec);
    if (programMode) setView('editor');
  };

  // Where a class video can go: the warm-up, the stretch, and each block (not a reusable snippet, a skill level or the goal).
  const classVideoSlot = !blockMode && !skillMode && activeSection !== 'goal';
  // A block's goals are set in its own editor («Texto | Video | Objetivo»): a rutina's or a skill level's.
  const goalSlot = !blockMode && !programMode && activeSection === 'main';
  // The version open (null: the block's own text): the preview shows its class.
  const activeVersion = canSegment && activeSection === 'main' ? mainSegments[activeSegment]?.variant || null : null;
  const partVideo = activeSection === 'main' ? blockVideo(activeGroup, activeVersion) : activeSection === 'goal' ? null : videos[activeSection];
  /** One class video field (in the «Clase en video» dialog): a section's, or a block's in one version. */
  const videoField = (target: { kind: 'warmup' | 'cooldown' } | { kind: 'block'; gi: number; variant: string | null }, label: string) =>
    target.kind === 'block' ? (
      <MediaField
        key={`${programMode ? `day-${activeDay}` : 'rutina'}-block-${target.gi}:${target.variant ?? ''}`}
        kind="video"
        label={label}
        value={blockVideo(target.gi, target.variant)}
        onChange={(id) => setBlockVideo(target.gi, target.variant, id)}
        onDuration={(secs) => {
          if (inStore(segmentGroups, target.gi)) {
            const id = blockVideo(target.gi, target.variant);
            if (id && secs) setAssetSeconds((m) => (m[id] === secs ? m : { ...m, [id]: secs }));
          } else setVideoDuration('main', secs);
        }}
      />
    ) : (
      <MediaField
        key={`${programMode ? `day-${activeDay}` : 'rutina'}-${target.kind}`}
        kind="video"
        label={label}
        value={videos[target.kind]}
        onChange={(id) => setVideo(target.kind, id)}
        onDuration={(secs) => setVideoDuration(target.kind, secs)}
      />
    );
  // Each exercise's demo media, for the preview's thumbnails (guided mode shows them).
  const exerciseMedia = useMemo<ExerciseMedia>(() => new Map((exList?.data ?? []).map((e) => [e.id, { thumbnailAssetId: e.thumbnailAssetId, demoVideoAssetId: e.demoVideoAssetId }])), [exList]);
  // The tutorial opens the rutina's text (through a ref: the steps are built once).
  const tourOpenMain = useRef(() => openPart('main'));
  tourOpenMain.current = () => openPart('main');
  // ---- First-run tutorial ----------------------------------------------------
  // The first time an admin opens the rutina (or program) editor, a step-by-step
  // tour: write a short rutina, meet the parts of the day and the optional class
  // video. Seen once per browser; the Guía replays it.
  const TOUR_KEY = 'dmtx.tour.rutina-editor.v1';
  const [tourOpen, setTourOpen] = useState(false);
  // The tutorial points at the editor: the rutina's text opens while it runs.
  useEffect(() => {
    if (tourOpen) tourOpenMain.current();
  }, [tourOpen]);
  const tourWanted = !blockMode && !skillMode && editorReady;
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
  const tourState = useRef({
    main: '',
    mainVideo: null as string | null,
    section: 'main' as BlockSection,
  });
  tourState.current = {
    main: (activeSections.main ?? '').trim(),
    mainVideo: videos.main ?? Object.values(segmentVideos).find(Boolean) ?? null,
    section: activeSection,
  };
  const tourExercise = (exList?.data ?? []).find((e) => !e.archivedAt)?.name ?? 'Sentadilla';
  const tourSetValue = useRef(setValue);
  tourSetValue.current = setValue;
  const tourSteps = useMemo<TourStep[]>(
    () => [
      {
        title: programMode ? 'Así se arma un programa' : 'Así se crea una rutina',
        body: <>En un minuto: escribes una rutina corta, ves cómo la verá el usuario y conoces la clase en video. Puedes saltarlo cuando quieras y repetirlo desde la Guía.</>,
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
            tourOpenMain.current();
            tourSetValue.current(`AMRAP 10 min\n  10 ${tourExercise}\n`);
          },
        },
      },
      {
        target: 'crumbs',
        title: 'Las partes del día',
        body: (
          <>
            Estás en una parte de la rutina. Pulsa su nombre aquí arriba para ver el día entero: el calentamiento y el estiramiento (opcionales, se escriben igual), la rutina en uno o varios{' '}
            <strong className="font-semibold">bloques</strong> que el alumno hace y registra por separado, y los ajustes. Cada tarjeta se abre con un clic.
          </>
        ),
      },
      {
        title: 'Clase en video (opcional)',
        body: (
          <>
            Lo que escribes es una rutina <strong className="font-semibold">guiada</strong>: la app lleva al usuario ejercicio por ejercicio y cada uno muestra su propio video de demostración, el que
            tiene guardado en Ejercicios. Además, una parte puede tener una clase completa en video; con las dos, el usuario elige al empezar entre{' '}
            <strong className="font-semibold">ver la clase</strong> o hacerla <strong className="font-semibold">guiada</strong>. Se agrega desde la lista de partes: «Acciones › Agregar clase en video»
            en la tarjeta.
          </>
        ),
      },
      {
        target: 'guide',
        title: 'La Guía',
        body: (
          <>
            Todo lo demás (formatos, rondas, descansos, cargas, el menú +) está en la Guía, con ejemplos. Desde ahí también puedes repetir este tutorial. Cuando termines, guarda con ⌘S o con el botón
            Guardar.
          </>
        ),
      },
    ],
    // Built once per mode and exercise name; live values come through refs.
    [programMode, tourExercise],
  );

  // The preview of the part open, as the member will see it: the warm-up or the stretch under its name, a block
  // (in the version open) as the rutina, with its class video when it has one.
  const previewModel = useMemo(() => {
    const partDoc = blockMode || activeSection === 'main' ? value : activeSection === 'goal' ? doc : joinSections({ ...EMPTY_SECTIONS, [activeSection]: value });
    const partParsed = partDoc === doc ? parsed : parseRutina(partDoc, { catalog });
    const pv = { videos: { ...EMPTY_VIDEOS }, durations: { ...EMPTY_DURATIONS } };
    if (activeSection === 'main') {
      pv.videos.main = partVideo;
      pv.durations.main = videoSeconds(partVideo);
    } else if (activeSection !== 'goal') {
      pv.videos[activeSection] = videos[activeSection];
      pv.durations[activeSection] = durations[activeSection];
    }
    return previewFrom(partParsed, pv, blockMode);
    // videoSeconds reads assetSeconds, listed instead of the function.
  }, [blockMode, activeSection, value, doc, parsed, catalog, partVideo, activeGroup, videos, durations, assetSeconds]);

  // Estimated on the fly, as the API stores it on save: per part, the video's length when it has one (how
  // long the class runs), else the text's estimate; the blocks of the main section each on their own.
  const textBlocks = useMemo(() => (parsed.blocks.length ? toWorkoutInput(parsed).blocks : []), [parsed]);
  const estimatedSeconds =
    VIDEO_SECTIONS.reduce((n, sec) => {
      const own = textBlocks.filter((b) => b.section === sec);
      if (sec === 'main' && manyBlocks) {
        return (
          n +
          segmentGroups.reduce((m, _g, gi) => {
            const v = blockAnyVideo(gi);
            const inBlock = own.filter((b) => (b.segmentIndex ?? 0) === gi);
            const base = inBlock.filter((b) => !b.segmentVariant);
            const mine = base.length ? base : inBlock.filter((b) => b.segmentVariant === inBlock[0]?.segmentVariant);
            return m + (v ? (videoSeconds(v) ?? 0) : mine.length ? (estimateDurationSeconds(mine) ?? 0) : 0);
          }, 0)
        );
      }
      return n + (videos[sec] ? (durations[sec] ?? 0) : own.length ? (estimateDurationSeconds(own) ?? 0) : 0);
    }, 0) || null;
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
      {
        kind: 'block',
        items: (blocksQ.data?.data ?? []).map((sn) => ({ id: sn.id, name: sn.name })),
      },
      {
        kind: 'rutina',
        items: (rutinasQ.data?.data ?? []).filter((w) => w.id !== workout?.id && w.isGuided).map((w) => ({ id: w.id, name: w.name })),
      },
    ],
    [blocksQ.data, rutinasQ.data, workout?.id],
  );
  // The "+" menu in the gutter: the same things, grouped and described.
  const inserts = useMemo<InsertGroup[]>(
    () => [
      {
        kind: 'template',
        title: 'Plantillas',
        items: TEMPLATES.map((t) => ({ id: t.id, title: t.title, desc: t.desc })),
      },
      {
        kind: 'block',
        title: 'Fragmentos reutilizables',
        items: (blocksQ.data?.data ?? []).filter((sn) => sn.id !== block?.id).map((sn) => ({ id: sn.id, title: sn.name })),
      },
      {
        kind: 'rutina',
        title: 'Rutinas',
        items: (rutinasQ.data?.data ?? []).filter((w) => w.id !== workout?.id && w.isGuided).map((w) => ({ id: w.id, title: w.name })),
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
  // ---- A part with nothing written yet: how to start it -------------------------------------
  // A block, a version, the warm-up or the stretch opened empty offers to write from scratch, or to start from
  // a template, a reusable fragment or another rutina's text (what the editor's «+» menu pastes). Once passed
  // over for a part, it stays out of the way for that part this session.
  const partKey = `${programMode ? `day-${activeDay}-v${activeTab}` : `v${activeTab}`}-${activeSection}-${activeSegment}`;
  const [blankPassed, setBlankPassed] = useState<string[]>([]);
  const [startPick, setStartPick] = useState<{ kind: InsertKind; q: string; page: number } | null>(null);
  const START_PAGE = 8;
  // The row opened to peek at its text before using it (templates show their skeleton, rutinas are fetched once).
  const [pickOpen, setPickOpen] = useState<string | null>(null);
  const [pickTexts, setPickTexts] = useState<Record<string, string>>({});
  const peekPick = async (kind: InsertKind, id: string) => {
    const key = `${kind}:${id}`;
    if (pickOpen === key) return setPickOpen(null);
    setPickOpen(key);
    if (pickTexts[key] !== undefined) return;
    const text = (await insertBlock(kind, id)) ?? '';
    setPickTexts((t) => ({ ...t, [key]: text }));
  };
  // «Empezar de otra forma» brings the options back over a part that already has something.
  const [startAgain, setStartAgain] = useState(false);
  // A part just added from «Agregar» opens on the editor itself (its start options marked as passed), focused.
  const [directToEditor, setDirectToEditor] = useState(false);
  useEffect(() => {
    if (!directToEditor || !editorReady) return;
    setBlankPassed((p) => (p.includes(partKey) ? p : [...p, partKey]));
    setDirectToEditor(false);
    window.setTimeout(() => editorApi.current?.focus(), 0);
  }, [directToEditor, editorReady, partKey]);
  const blankOpen = editorReady && !directToEditor && activeSection !== 'goal' && partView === 'text' && (startAgain || (!value.trim() && !partVideo && !blankPassed.includes(partKey)));
  const passBlank = () => {
    setBlankPassed((k) => (k.includes(partKey) ? k : [...k, partKey]));
    setStartAgain(false);
  };
  const startWith = async (kind: InsertKind, id: string) => {
    const text = await insertBlock(kind, id);
    setStartPick(null);
    if (text) setValue(text.replace(/\s+$/, '') + '\n');
    passBlank();
  };
  const startChoices: { kind: InsertKind | 'blank' | 'video'; title: string; desc: string; icon: ReactNode }[] = [
    {
      kind: 'blank',
      title: 'Escribir desde cero',
      desc: 'Una línea por ejercicio, como en una pizarra.',
      icon: (
        <>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </>
      ),
    },
    {
      kind: 'template',
      title: 'Plantilla',
      desc: 'AMRAP, EMOM, fuerza, Tabata…: la estructura con huecos por rellenar.',
      icon: (
        <>
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M3 9h18M9 21V9" />
        </>
      ),
    },
    {
      kind: 'block',
      title: 'Fragmento reutilizable',
      desc: 'Un texto guardado para pegar tal cual.',
      icon: (
        <>
          <path d="M16 3H5a2 2 0 0 0-2 2v11" />
          <rect width="13" height="13" x="8" y="8" rx="2" />
        </>
      ),
    },
    {
      kind: 'rutina',
      title: 'Copiar otra rutina',
      desc: 'El texto de una rutina del portal, para partir de él.',
      icon: (
        <>
          <path d="m16 6 4 14" />
          <path d="M12 6v14" />
          <path d="M8 8v12" />
          <path d="M4 4v16" />
        </>
      ),
    },
    ...(classVideoSlot
      ? [
          {
            kind: 'video' as const,
            title: 'Clase en video',
            desc: 'Una clase grabada que el alumno sigue; se puede escribir también.',
            icon: (
              <>
                <rect width="18" height="14" x="3" y="5" rx="2" />
                <path d="m10 9 5 3-5 3z" />
              </>
            ),
          },
        ]
      : []),
  ];
  const startPickItems = startPick ? (inserts.find((g) => g.kind === startPick.kind)?.items ?? []).filter((it) => !startPick.q.trim() || fold(it.title).includes(fold(startPick.q))) : [];
  const blankState = blankOpen && startPick && (
    // The second step, in the same place: the templates, fragments or rutinas to start from, and a way back.
    <div className="absolute inset-0 z-10 flex flex-col items-center gap-5 bg-surface-3 px-8 pb-6 pt-10">
      <div className="flex w-full max-w-xl items-center gap-3">
        <button
          type="button"
          onClick={() => setStartPick(null)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-2 bg-surface px-2.5 text-[13px] font-semibold text-ink hover:bg-surface-2"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Volver
        </button>
        <h3 className="text-[18px] font-bold text-ink">{startPick.kind === 'template' ? 'Plantilla' : startPick.kind === 'block' ? 'Fragmento reutilizable' : 'Copiar otra rutina'}</h3>
      </div>
      {startPick.kind !== 'template' && (
        <div className="w-full max-w-xl">
          <Input autoFocus value={startPick.q} onChange={(e) => setStartPick({ ...startPick, q: e.target.value, page: 0 })} placeholder="Buscar por nombre" />
        </div>
      )}
      <div className="flex min-h-0 w-full max-w-xl flex-1 flex-col gap-2 overflow-y-auto">
        {startPickItems.length ? (
          startPickItems.slice(startPick.page * START_PAGE, (startPick.page + 1) * START_PAGE).map((it) => {
            const key = `${startPick.kind}:${it.id}`;
            const open = pickOpen === key;
            const text = pickTexts[key];
            const lines =
              text === undefined
                ? null
                : text
                    .replace(/\$\{([^}]*)\}/g, '⟨$1⟩')
                    .split('\n')
                    .filter((l, i, all) => l.trim() || (i > 0 && i < all.length - 1));
            return (
              <div key={it.id} className={cn('rounded-xl border bg-surface shadow-card transition-colors', open ? 'border-ink-3' : 'border-line-2 hover:border-accent/60')}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => void peekPick(startPick.kind, it.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && void peekPick(startPick.kind, it.id)}
                  className="flex cursor-pointer items-center gap-3 px-4 py-3 text-left"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[14px] font-bold text-ink">{it.title}</span>
                    {it.desc && <span className="text-[12.5px] leading-5 text-ink-3">{it.desc}</span>}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      void startWith(startPick.kind, it.id);
                    }}
                  >
                    Usar
                  </Button>
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={cn('shrink-0 text-ink-3 transition-transform', open && 'rotate-90')}
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </div>
                {open && (
                  <div className="border-t border-line px-4 py-3">
                    {lines === null ? (
                      <div className="h-10 animate-pulse rounded-md bg-surface-2" />
                    ) : lines.length ? (
                      <pre className="m-0 max-h-56 overflow-y-auto whitespace-pre-wrap font-mono text-[12px] leading-5 text-ink-2">{lines.join('\n')}</pre>
                    ) : (
                      <p className="font-mono text-[12px] text-faint-2">Sin texto.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="rounded-xl border border-dashed border-line-2 px-4 py-6 text-center text-[13px] text-ink-3">
            {startPick.kind === 'block' ? 'Aún no hay fragmentos guardados: selecciona líneas en el editor y «Guardar como fragmento».' : 'Nada con ese nombre.'}
          </p>
        )}
      </div>
      {startPickItems.length > START_PAGE && (
        <div className="flex w-full max-w-xl justify-start">
          <Pager page={startPick.page + 1} pageSize={START_PAGE} total={startPickItems.length} onPage={(n) => setStartPick({ ...startPick, page: n - 1 })} />
        </div>
      )}
    </div>
  );
  const blankChoices = blankOpen && !startPick && (
    <div className="absolute inset-0 z-10 flex flex-col items-center gap-6 overflow-y-auto bg-surface-3 px-8 pb-8 pt-10">
      <h3 className="text-[18px] font-bold text-ink">
        {activeSection === 'warmup'
          ? '¿Cómo empezamos el calentamiento?'
          : activeSection === 'cooldown'
            ? '¿Cómo empezamos el estiramiento?'
            : activeVersion
              ? `¿Cómo empezamos la versión ${activeVersion}?`
              : blockMode
                ? '¿Cómo empezamos el fragmento?'
                : manyBlocks
                  ? `¿Cómo empezamos ${blockName(activeGroup)}?`
                  : '¿Cómo empezamos la rutina?'}
      </h3>
      <div className="flex w-full max-w-xl flex-col gap-2">
        {startChoices.map((c) => (
          <button
            key={c.kind}
            type="button"
            onClick={() => {
              if (c.kind === 'blank') {
                passBlank();
                window.setTimeout(() => editorApi.current?.focus(), 0);
              } else if (c.kind === 'video') {
                passBlank();
                setPartView('video');
              } else {
                setStartPick({ kind: c.kind, q: '', page: 0 });
                setPickOpen(null);
              }
            }}
            className="flex items-center gap-4 rounded-xl border border-line-2 bg-surface shadow-card px-4 py-3 text-left transition-colors hover:border-accent/60 hover:bg-surface-2"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-3 text-ink">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {c.icon}
              </svg>
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] font-bold text-ink">{c.title}</span>
              <span className="text-[12.5px] leading-5 text-ink-3">{c.desc}</span>
            </span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-ink-3"
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );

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
    const tabParsed = parseRutina(tabText, { catalog });
    const structure = toWorkoutInput(tabParsed);
    return {
      goals: goalsFrom(tabParsed),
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
      listed,
      ...videosOf(videos),
      segmentVideos: segmentVideosOf(secs.main, segmentVideosState),
      variantOfId: variant?.ofId ?? null,
      variantLabel: variant ? variant.label : baseLabel.trim() || null,
      extraMuscleIds: extraMuscles,
      blocks: structure.blocks,
    };
  };
  const saveBlock = useMutation({
    mutationFn: async () => {
      const input = {
        name: name.trim(),
        text: (sections ?? EMPTY_SECTIONS).main.replace(/\s+$/, '') + '\n',
      };
      return block ? api.reusableBlocks.update(block.id, input) : api.reusableBlocks.create(input);
    },
    onSuccess: (saved) => {
      setBaseline({ ...currentRef.current });
      qc.setQueryData(['reusable-block', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['reusable-blocks'] });
      toast('Fragmento reutilizable');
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
      const levels = [levelPayload(baseLevelId, baseLabel, sections ?? EMPTY_SECTIONS, 0), ...tabs.map((t, i) => levelPayload(t.id, t.label, t.sections, i + 1))];
      const input = {
        name: name.trim(),
        description: description || null,
        difficulty,
        status,
        thumbnailAssetId,
        posterAssetId,
        thumbnailCrop,
        posterCrop,
        featured,
        trailerAssetId,
        levels,
      };
      return skill ? api.skills.update(skill.id, input) : api.skills.create(input);
    },
    onSuccess: (saved) => {
      // The server assigns ids to new levels; keep the texts as edited.
      const first = saved.levels[0];
      setBaseLevelId(first?.id ?? null);
      const rest = saved.levels.slice(1).map((l, i) => ({
        id: l.id,
        label: l.name,
        sections: tabs[i]?.sections ?? splitSections(l.sourceText),
      }));
      setVariants(rest);
      setRemovedVariantIds([]);
      setBaseline({ ...currentRef.current, variants: rest });
      qc.setQueryData(['skill', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['skills'] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast('Skill guardado');
      if (!skill) router.replace(`${basePath}/${saved.id}`);
    },
    onError: (e) => toast(e instanceof Error ? e.message : es.app.error, 'error'),
  });
  // A program: the rutinas its days link (each sent once, however many days use it) and the days.
  const draftPayload = (w: WorkoutDraft): ProgramWorkoutInput => {
    const text = joinSections(w.sections);
    const structure = toWorkoutInput(parseRutina(text, { catalog }));
    return {
      key: w.key,
      id: w.id ?? undefined,
      name: w.name.trim(),
      description: w.description || null,
      thumbnailAssetId: w.thumbnailAssetId,
      posterAssetId: w.posterAssetId,
      thumbnailCrop: w.thumbnailCrop,
      posterCrop: w.posterCrop,
      listed: w.listed,
      extraMuscleIds: w.extraMuscles,
      sourceText: text || null,
      format: structure.format ?? null,
      blocks: structure.blocks,
      ...videosOf(w.videos),
      segmentVideos: segmentVideosOf(w.sections.main, w.segmentVideos),
      variantLabel: w.variants.length ? w.baseLabel.trim() || null : null,
      variants: w.variants.map((v) => {
        const vText = joinSections(v.sections);
        const vStructure = toWorkoutInput(parseRutina(vText, { catalog }));
        return {
          id: v.id ?? undefined,
          label: v.label.trim() || 'Versión',
          sourceText: vText || null,
          format: vStructure.format ?? null,
          blocks: vStructure.blocks,
        };
      }),
    };
  };
  /** The drafts some day links (the others are not sent: a rutina written here that no day keeps is retired by the API). */
  const linkedDrafts = (ds: DayState[], all: Drafts) => {
    const keys = [...new Set(ds.flatMap((d) => (!d.isRestDay && d.workoutKey ? [d.workoutKey] : [])))];
    return keys.map((k) => all[k]).filter((w): w is WorkoutDraft => !!w);
  };
  /** Everything «Publicar» sends — and what the autosave keeps aside meanwhile. */
  const programInput = (): ProgramDraft => ({
    name: name.trim() || es.programs.new,
    description: description || null,
    difficulty,
    status,
    thumbnailAssetId,
    posterAssetId,
    thumbnailCrop,
    posterCrop,
    featured,
    trailerAssetId,
    startAnyDay,
    workouts: linkedDrafts(days, drafts).map(draftPayload),
    days: days.map((d): ProgramDayInput => ({
      id: d.id ?? undefined,
      week: d.week,
      isRestDay: d.isRestDay,
      workoutKey: d.isRestDay ? null : d.workoutKey,
    })),
  });
  const saveProgram = useMutation({
    mutationFn: async () => {
      const input = programInput();
      // Each page publishes its own: the details page its details, the days page its weeks, days and rutinas.
      if (programPage === 'days' && programId) return api.programs.update(programId, { workouts: input.workouts, days: input.days });
      const { workouts: _w, days: _d, ...details } = input;
      return programId ? api.programs.update(programId, details) : api.programs.create({ ...details, workouts: [], days: [] });
    },
    onSuccess: (saved) => {
      if (programPage === 'details') {
        setBaseline({ ...currentRef.current });
        qc.setQueryData(['program', saved.id], saved);
        qc.invalidateQueries({ queryKey: ['programs'] });
        toast('Programa guardado');
        if (!programId) {
          setProgramId(saved.id);
          router.replace(`${basePath}/${saved.id}`);
        }
        return;
      }
      // The server assigns ids to new days and rutinas: the state is rebuilt from what it saved (the texts come back as sent).
      const nextDays = saved.days.map((d): DayState => ({
        id: d.id,
        week: d.week,
        isRestDay: d.isRestDay,
        workoutKey: d.workoutId,
      }));
      const nextDrafts: Drafts = Object.fromEntries(saved.workouts.map((w) => [w.id, draftFrom(w)]));
      // The durations the media fields read stay (display only).
      for (const w of Object.values(drafts)) if (w.id && nextDrafts[w.id]) nextDrafts[w.id] = { ...nextDrafts[w.id]!, durations: w.durations };
      setDays(nextDays);
      setDrafts(nextDrafts);
      setBaseline({
        ...currentRef.current,
        days: nextDays,
        drafts: snapshotDrafts(nextDays, nextDrafts),
      });
      // Published: the autosaved draft is spent (the server dropped it), and everything is applied.
      draftJsonRef.current = null;
      appliedJsonRef.current = null;
      appliedWorkoutsRef.current = new Map();
      setDraftState({ kind: 'none' });
      qc.setQueryData(['program', saved.id], saved);
      qc.invalidateQueries({ queryKey: ['programs'] });
      qc.invalidateQueries({ queryKey: ['workouts'] });
      toast(saved.status === 'published' ? 'Cambios publicados' : 'Semanas y días guardados');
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
      qc.setQueryData(['workout', saved.id], {
        ...saved,
        variants: savedVariants.map((v) => ({ id: v.id, label: v.label })),
      });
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
    listed: boolean;
    videos: SectionVideos;
    segmentVideos: SegmentVideos;
    baseLabel: string;
    sections: SectionTexts;
    variants: VariantTab[];
    days: DayState[];
    drafts: Drafts;
  };
  // The rutinas the days link, without the durations the media fields report (display only: not a change).
  const snapshotDrafts = (ds: DayState[], all: Drafts): Drafts => Object.fromEntries(linkedDrafts(ds, all).map((w) => [w.key, { ...w, durations: EMPTY_DURATIONS }]));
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
    listed,
    videos: videosState,
    segmentVideos: segmentVideosState,
    baseLabel,
    sections: sections ?? EMPTY_SECTIONS,
    variants: tabs,
    days,
    drafts: snapshotDrafts(days, drafts),
  };
  const [baseline, setBaseline] = useState<Snapshot | null>(null);
  const currentRef = useRef(current);
  currentRef.current = current;
  useEffect(() => {
    if (baseline !== null || !editorReady) return;
    if (program?.draft) {
      // Opened on the draft: the bar compares against what is published.
      const liveDays = program.days.map((x): DayState => ({
        id: x.id,
        week: x.week,
        isRestDay: x.isRestDay,
        workoutKey: x.workoutId,
      }));
      const liveDrafts = Object.fromEntries(program.workouts.map((w) => [w.id, draftFrom(w)])) as Drafts;
      setBaseline({
        ...currentRef.current,
        name: program.name,
        description: program.description ?? '',
        difficulty: program.difficulty,
        status: program.status,
        thumbnailAssetId: program.thumbnailAssetId,
        posterAssetId: program.posterAssetId,
        thumbnailCrop: program.thumbnailCrop,
        posterCrop: program.posterCrop,
        featured: program.featured,
        trailerAssetId: program.trailerAssetId,
        startAnyDay: program.startAnyDay,
        days: liveDays,
        drafts: snapshotDrafts(liveDays, liveDrafts),
      });
      return;
    }
    setBaseline(currentRef.current);
  }, [baseline, editorReady, program]);
  const dirty = baseline !== null && (JSON.stringify(current) !== JSON.stringify(baseline) || removedVariantIds.length > 0);

  // ---- Autosave (programs) ------------------------------------------------
  // A moment after each change the editor's state is saved. While the program is not published
  // (and isn't being published now) it is simply applied: nobody sees it in the app, and there is
  // nothing to publish. Once published, the state is kept aside as a draft the app never reads,
  // until «Publicar cambios» applies it. Either way, leaving the page loses nothing.
  // Only the days page autosaves: the details page has a plain «Guardar».
  const autosaves = programMode && programPage === 'days';
  const applyDirect = autosaves && baseline !== null && baseline.status !== 'published' && status !== 'published';
  // A week past seven days can be arranged freely but not saved: an unpublished program stops saving as it goes until it is fixed.
  const hasLongWeek = programMode && days.some((d) => daysInWeek(d.week) > WEEK_MAX);
  type DraftState = { kind: 'none' } | { kind: 'pending' } | { kind: 'saving' } | { kind: 'saved'; at: Date } | { kind: 'error' } | { kind: 'held' };
  const [draftState, setDraftState] = useState<DraftState>(() => (program?.draftUpdatedAt ? { kind: 'saved', at: new Date(program.draftUpdatedAt) } : { kind: 'none' }));
  // The draft as last stored (null: none stored), to skip saves that would change nothing.
  const draftJsonRef = useRef<string | null>(program?.draft ? JSON.stringify(program.draft) : null);
  const programIdRef = useRef(programId);
  programIdRef.current = programId;
  const currentJson = programMode ? JSON.stringify(current) : '';
  const baselineJson = useMemo(() => (baseline ? JSON.stringify(baseline) : null), [baseline]);
  // Applied directly (an unpublished program): the state as last applied, so an unchanged editor saves nothing.
  const appliedJsonRef = useRef<string | null>(null);
  // Each rutina as last applied, by key: the autosave sends only the ones that changed (the rest stay linked as they are).
  const appliedWorkoutsRef = useRef<Map<string, string>>(new Map());
  // One request at a time: while one is out, typing only restarts the wait; when it lands, the latest
  // state is compared again and goes in a single request if it changed.
  const applyingRef = useRef(false);
  const [saveTick, setSaveTick] = useState(0);
  useEffect(() => {
    if (!autosaves || !editorReady || baselineJson === null || saveProgram.isPending) return;
    if (applyDirect) {
      const input = programInput();
      const json = JSON.stringify(input);
      // Opened on what is saved (no draft to catch up on): nothing to apply yet.
      if (appliedJsonRef.current === null && !program?.draft && currentJson === baselineJson) {
        appliedJsonRef.current = json;
        appliedWorkoutsRef.current = new Map(input.workouts.map((w) => [w.key, JSON.stringify(w)]));
      }
      if (json === appliedJsonRef.current || applyingRef.current) return;
      if (hasLongWeek) {
        setDraftState({ kind: 'held' });
        return;
      }
      setDraftState({ kind: 'pending' });
      const t = window.setTimeout(async () => {
        applyingRef.current = true;
        setDraftState({ kind: 'saving' });
        try {
          const id = programIdRef.current;
          // Only the rutinas that changed travel; the others are linked by id as they are.
          const changed = input.workouts.filter((w) => !w.id || appliedWorkoutsRef.current.get(w.key) !== JSON.stringify(w));
          // The days page applies only its days and rutinas (the details are the details page's).
          const saved = id ? await api.programs.update(id, { days: input.days, workouts: changed }) : await api.programs.create(input);
          appliedJsonRef.current = json;
          draftJsonRef.current = null;
          if (!id) {
            setProgramId(saved.id);
            programIdRef.current = saved.id;
            window.history.replaceState(null, '', `${basePath}/${saved.id}`);
          }
          // New days and rutinas now have ids: the state takes them (and only them, so typing meanwhile is kept).
          const sentDays = input.days;
          setDays((ds) =>
            ds.map((d, i) => {
              const sd = saved.days[i];
              if (!sd || sentDays[i]?.id !== d.id) return d;
              const key = d.workoutKey && d.workoutKey.startsWith('new-') && sd.workoutId ? sd.workoutId : d.workoutKey;
              return { ...d, id: sd.id, workoutKey: key };
            }),
          );
          setDrafts((ds) => {
            const next: Drafts = {};
            for (const [key, w] of Object.entries(ds)) {
              if (w.id) {
                const sw = saved.workouts.find((x) => x.id === w.id);
                next[key] = sw
                  ? {
                      ...w,
                      variants: w.variants.map((v, j) => ({
                        ...v,
                        id: v.id ?? sw.variants[j]?.id ?? null,
                      })),
                    }
                  : w;
                continue;
              }
              const dayIndex = sentDays.findIndex((d) => !d.isRestDay && d.workoutKey === key);
              const id = dayIndex >= 0 ? saved.days[dayIndex]?.workoutId : undefined;
              const sw = id ? saved.workouts.find((x) => x.id === id) : undefined;
              if (id && sw)
                next[id] = {
                  ...w,
                  key: id,
                  id,
                  variants: w.variants.map((v, j) => ({
                    ...v,
                    id: v.id ?? sw.variants[j]?.id ?? null,
                  })),
                };
              else next[key] = w;
            }
            return next;
          });
          qc.setQueryData(['program', saved.id], saved);
          qc.invalidateQueries({ queryKey: ['programs'] });
          qc.invalidateQueries({ queryKey: ['workouts'] });
          // What was sent is what is applied; a rutina created now is remembered under its id (its next save is a change).
          const applied = new Map<string, string>();
          for (const w of input.workouts) {
            if (w.id) applied.set(w.key, JSON.stringify(w));
            else {
              const dayIndex = sentDays.findIndex((d) => !d.isRestDay && d.workoutKey === w.key);
              const newId = dayIndex >= 0 ? saved.days[dayIndex]?.workoutId : undefined;
              if (newId) applied.set(newId, '');
            }
          }
          appliedWorkoutsRef.current = applied;
          // What is saved is the baseline now (read after the ids have landed).
          window.setTimeout(() => setBaseline(currentRef.current), 0);
          setDraftState({ kind: 'saved', at: new Date() });
        } catch {
          setDraftState({ kind: 'error' });
        } finally {
          applyingRef.current = false;
          setSaveTick((n) => n + 1);
        }
      }, 800);
      return () => window.clearTimeout(t);
    }
    const same = currentJson === baselineJson;
    // Back to what is published: a stored draft is dropped.
    if (same) {
      if (draftJsonRef.current !== null && programIdRef.current) {
        const id = programIdRef.current;
        draftJsonRef.current = null;
        setDraftState({ kind: 'none' });
        qc.setQueryData<Program>(['program', id], (old) => (old ? { ...old, draft: null, draftUpdatedAt: null } : old));
        void api.programs.discardDraft(id).catch(() => undefined);
      }
      return;
    }
    const input = programInput();
    const json = JSON.stringify(input);
    if (json === draftJsonRef.current || applyingRef.current) return;
    setDraftState({ kind: 'pending' });
    const t = window.setTimeout(async () => {
      applyingRef.current = true;
      setDraftState({ kind: 'saving' });
      try {
        let id = programIdRef.current;
        if (!id) {
          // A new program exists from its first autosave, unpublished and empty; the draft holds the rest.
          const created = await api.programs.create({
            ...input,
            status: 'draft',
            workouts: [],
            days: [],
          });
          id = created.id;
          setProgramId(id);
          programIdRef.current = id;
          window.history.replaceState(null, '', `${basePath}/${id}`);
          qc.invalidateQueries({ queryKey: ['programs'] });
        }
        const r = await api.programs.saveDraft(id, input);
        draftJsonRef.current = json;
        setDraftState({ kind: 'saved', at: new Date(r.draftUpdatedAt) });
        // The cached program carries the draft too: reopening it (before any refetch) starts from it.
        qc.setQueryData<Program>(['program', id], (old) => (old ? { ...old, draft: input, draftUpdatedAt: r.draftUpdatedAt } : old));
      } catch {
        setDraftState({ kind: 'error' });
      } finally {
        applyingRef.current = false;
        setSaveTick((n) => n + 1);
      }
    }, 800);
    return () => window.clearTimeout(t);
  }, [currentJson, baselineJson, autosaves, editorReady, saveProgram.isPending, applyDirect, saveTick, hasLongWeek]);
  // The autosave works quietly; only a failure is said.
  const draftNote = draftState.kind === 'error' ? (applyDirect ? 'no se pudieron guardar los cambios' : 'no se pudo guardar el borrador') : null;
  // An unpublished program saves as it goes: a pill where the bar would be says «Guardando…», then «Guardado», then goes.
  const [savedPillGone, setSavedPillGone] = useState(false);
  useEffect(() => {
    if (draftState.kind !== 'saved') {
      setSavedPillGone(false);
      return;
    }
    const t = window.setTimeout(() => setSavedPillGone(true), 2000);
    return () => window.clearTimeout(t);
  }, [draftState]);
  const savingPill = applyDirect && (draftState.kind === 'pending' || draftState.kind === 'saving' || (draftState.kind === 'saved' && !savedPillGone)) && (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center" role="status" aria-live="polite">
      <div className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-[13px] font-semibold text-white shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45)]">
        {draftState.kind === 'saved' ? (
          <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            Guardado
          </>
        ) : (
          <>
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
            Guardando…
          </>
        )}
      </div>
    </div>
  );
  const discard = () => {
    if (isNew && !programId) {
      router.push(basePath);
      return;
    }
    if (!baseline) return;
    if (programMode && programId) {
      draftJsonRef.current = null;
      setDraftState({ kind: 'none' });
      qc.setQueryData<Program>(['program', programId], (old) => (old ? { ...old, draft: null, draftUpdatedAt: null } : old));
      void api.programs.discardDraft(programId).catch(() => undefined);
    }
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
    setListed(baseline.listed);
    setVideosState(baseline.videos);
    setSegmentVideosState(baseline.segmentVideos);
    setBaseLabel(baseline.baseLabel);
    setSections(baseline.sections);
    setVariants(baseline.variants);
    setDays(baseline.days);
    setWeekTotal(weeksOfDays(baseline.days));
    setDrafts(baseline.drafts);
    setRemovedVariantIds([]);
    setActiveTab((t) => Math.min(t, baseline.variants.length));
    setActiveDay((d) => Math.min(d, Math.max(0, baseline.days.length - 1)));
  };
  // Save / discard bar, ⌘S, navigation guard (shared with the exercise form).
  const doSaveRef = useRef<() => void>(() => {});
  const {
    bar: unsavedBar,
    guardNav,
    shake: shakeBar,
  } = useUnsavedChanges({
    dirty: applyDirect ? draftState.kind === 'error' || draftState.kind === 'held' : dirty,
    saving: save.isPending || saveBlock.isPending || saveSkill.isPending || saveProgram.isPending,
    onSave: () => doSaveRef.current(),
    onDiscard: discard,
    canSave: editorReady,
    // A program's work is autosaved as a draft: the bar is about publishing it, and leaving only waits for the autosave.
    ...(autosaves
      ? {
          labels: {
            title: applyDirect ? 'Cambios sin guardar' : baseline?.status === 'published' ? 'Cambios sin publicar' : 'Listo para publicar',
            save: applyDirect ? (draftState.kind === 'held' ? 'Guardar' : 'Reintentar') : baseline?.status === 'published' ? 'Publicar cambios' : 'Publicar',
            saving: 'Publicando…',
          },
          note: draftNote,
          // Leaving the program with changes unpublished: they are published or discarded first.
          blockNavigation: draftState.kind === 'pending' || draftState.kind === 'saving' || draftState.kind === 'held' || (dirty && !applyDirect),
        }
      : {}),
  });

  const doSave = (after?: () => void) => {
    if (!name.trim()) {
      setNameError(true);
      // The name is edited in the overview (a reusable snippet keeps it in the header).
      if (!programMode && !blockMode) setPartOpen(false);
      return;
    }
    setNameError(false);
    if (programMode && programPage === 'details') {
      // Published: no day may be empty (the days are the live ones; their page publishes them).
      const emptyAt = status === 'published' ? days.findIndex((d) => !d.isRestDay && !d.workoutKey) : -1;
      if (status === 'published' && !days.length) {
        toast('Agrega al menos una semana con días antes de publicar el programa.', 'error');
        shakeBar();
        return;
      }
      const longWeek = status === 'published' ? Array.from({ length: weekCount }, (_, w) => w).find((w) => daysInWeek(w) > WEEK_MAX) : undefined;
      if (longWeek !== undefined) {
        toast(
          <>
            <strong className="font-extrabold">Semana {longWeek + 1}</strong> tiene {daysInWeek(longWeek)} días. Una semana tiene {WEEK_MAX} como máximo.
          </>,
          'error',
        );
        shakeBar();
        return;
      }
      if (emptyAt >= 0) {
        toast(
          <>
            <strong className="font-extrabold">{dayLabel(emptyAt)}</strong> está vacío. Ponle una rutina o márcalo como descanso en «Semanas y días» antes de publicar.
          </>,
          'error',
        );
        shakeBar();
        return;
      }
      saveProgram.mutate(undefined, { onSuccess: () => after?.() });
      return;
    }
    if (programMode) {
      // A week has seven days at most (rest days count); it may hold more while organizing, not when saved.
      const longWeek = Array.from({ length: weekCount }, (_, w) => w).find((w) => daysInWeek(w) > WEEK_MAX);
      if (longWeek !== undefined) {
        const first = days.findIndex((d) => d.week === longWeek);
        if (first >= 0) setActiveDay(first);
        setFoldedWeeks((f) => {
          const n = new Set(f);
          n.delete(longWeek);
          return n;
        });
        toast(
          <>
            <strong className="font-extrabold">Semana {longWeek + 1}</strong> tiene {daysInWeek(longWeek)} días. Una semana tiene {WEEK_MAX} como máximo.
          </>,
          'error',
        );
        shakeBar();
        return;
      }
      for (let i = 0; i < days.length; i += 1) {
        const d = days[i]!;
        if (d.isRestDay) continue;
        const w = draftOf(d);
        // A rutina on several days is checked once, on its first.
        if (w && daysUsing(w.key)[0] !== i) continue;
        if (w) {
          const p = parseRutina(joinSections(w.sections), { catalog });
          const errors = p.diagnostics.filter((x) => x.severity === 'error');
          if (errors.length) {
            setActiveDay(i);
            openLine(p, errors[0]!.line);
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
        // Every rutina has a name (the member sees it on the day and on its screen).
        if (w && draftHasContent(w) && !w.name.trim()) {
          setActiveDay(i);
          setPartOpen(false);
          setView('editor');
          setDayNameError(i);
          toast(
            <>
              La rutina de <strong className="font-extrabold">{dayLabel(i)}</strong> no tiene nombre. Pónselo antes de guardar.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
        // A published program can't have a day with nothing in it: write it or make it a rest day.
        if (status === 'published' && !dayHasContent(d, drafts)) {
          setActiveDay(i);
          setView('editor');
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
      // Members following it: a day moved, removed or given another rutina changes their progress, so it is asked first.
      const following = program?.enrolledCount ?? 0;
      const touched =
        baseline?.status === 'published' &&
        baseline.days.some((b, i) => {
          if (!b.id) return false;
          const j = days.findIndex((d) => d.id === b.id);
          return j < 0 || j !== i || days[j]!.workoutKey !== b.workoutKey || days[j]!.isRestDay !== b.isRestDay;
        });
      void (async () => {
        if (following > 0 && touched) {
          const ok = await confirm({
            title: following === 1 ? '1 persona sigue este programa' : `${following} personas siguen este programa`,
            message:
              'Cambiaste, moviste o quitaste días. Lo que ya hicieron queda guardado en el día donde quede, pero su calendario va por la fecha en que empezaron: verán los cambios en los días que les tocan desde hoy, y un día que ya hicieron puede quedar más adelante.',
            confirmLabel: 'Publicar igual',
          });
          if (!ok) return;
        }
        saveProgram.mutate(undefined, { onSuccess: () => after?.() });
      })();
      return;
    }
    // The main section needs a written rutina, a video, or both before publishing.
    if (!blockMode && !skillMode && status === 'published' && !sectionHasContent(sections ?? EMPTY_SECTIONS, videos, 'main') && !hasSegmentVideo(segmentVideosState)) {
      setPartOpen(false);
      toast('La rutina está vacía. Escríbela, súbele un video o ambas cosas antes de publicar.', 'error');
      shakeBar();
      return;
    }
    {
      const all = [
        {
          label: baseLabel.trim() || (skillMode ? 'Nivel 1' : 'Principal'),
          sections: sections ?? EMPTY_SECTIONS,
        },
        ...tabs,
      ];
      for (let i = 0; i < all.length; i += 1) {
        const p = parseRutina(joinSections(all[i]!.sections), { catalog });
        const errors = p.diagnostics.filter((d) => d.severity === 'error');
        const n = errors.length;
        if (n > 0) {
          setActiveTab(i);
          openLine(p, errors[0]!.line);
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
          openBlockGoals(i, stray.segmentIndex ?? 0);
          toast(
            <>
              El objetivo de <strong className="font-extrabold">{all[i]!.label || `Nivel ${i + 1}`}</strong> pide <strong className="font-extrabold">{stray.exerciseName}</strong>, pero{' '}
              {goalProblem(stray, exercises)}. Corrígelo en su Objetivo.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
        if (!goals.length && i < all.length - 1) {
          openBlockGoals(i, 0);
          toast(
            <>
              <strong className="font-extrabold">{all[i]!.label || `Nivel ${i + 1}`}</strong> no tiene objetivo: nadie podría pasar al siguiente. Elígelo en su Objetivo.
            </>,
            'error',
          );
          shakeBar();
          return;
        }
      }
    }
    if (!blockMode && !skillMode && !programMode) {
      // A rutina's goals must still be about an exercise of their block, in a mark it measures.
      const exercises = rutinaExercises(parsed);
      const stray = goalsFrom(parsed).find((g) => goalProblem(g, exercises));
      if (stray) {
        openBlockGoals(null, stray.segmentIndex ?? 0);
        toast(
          <>
            El objetivo pide <strong className="font-extrabold">{stray.exerciseName}</strong>, pero {goalProblem(stray, exercises)}. Corrígelo en su Objetivo.
          </>,
          'error',
        );
        shakeBar();
        return;
      }
    }
    if (blockMode) saveBlock.mutate();
    else if (skillMode) saveSkill.mutate();
    else save.mutate();
  };
  doSaveRef.current = doSave;

  // ---- The overview: the settings in cards, and (for a rutina or a skill level) the parts of the day among them.
  // For a program this page is its Ajustes; its days have an overview of their own (`dayOverviewPage`).
  const card = 'flex flex-col gap-4 rounded-xl border border-line-2 bg-surface shadow-card p-5';
  // A card's heading sits above it, outside (Shopify): the title a little bigger, its hint under it.
  const cardTitle = (title: ReactNode, hint?: string) => (
    <div className="px-0.5">
      <h3 className="flex items-center gap-1.5 text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
      {hint && <p className="mt-0.5 text-[12.5px] leading-[18px] text-ink-3">{hint}</p>}
    </div>
  );
  const titledCard = 'flex flex-col gap-2.5';
  const fieldLabel = (text: string) => <div className="mb-1.5 text-[13px] font-semibold text-ink-2">{text}</div>;
  // A setting that is on or off: its name with what it does behind an info icon, and a switch.
  /** A setting on one line: its name on the left, a compact dropdown on the right (like the duration's row). */
  const selectRow = (label: string, control: ReactNode) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-[13px] font-semibold text-ink">{label}</span>
      <div className="w-40 shrink-0">{control}</div>
    </div>
  );
  const compactSelect = 'h-8 px-2.5 text-[13px]';
  /** The computed duration on one line: its name (the info says how it is worked out) and the value. */
  const durationRow = (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        Duración estimada
        <InfoIcon text="Se calcula sola a partir del texto y los videos." />
      </span>
      <span className="font-mono text-[13px] text-ink-2">{durationLabel ?? '—'}</span>
    </div>
  );
  const toggleRow = (checked: boolean, onChange: (v: boolean) => void, label: string, hint: string) => (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 cursor-pointer text-[13px] font-semibold leading-5 text-ink" onClick={() => onChange(!checked)}>
        {label.split(' ').slice(0, -1).join(' ')} {/* The last word and the info icon never part: when the name wraps, they go down together. */}
        <span className="whitespace-nowrap">
          {label.split(' ').slice(-1)[0]}
          <span className="ml-1.5 inline-flex align-[-3px]" onClick={(e) => e.stopPropagation()}>
            <InfoIcon text={hint} />
          </span>
        </span>
      </span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );

  // ---- A skill's levels: listed on its overview, each opening a page of its own (Shopify's variant page) ----
  const levelRows = versionList.map((t, i) => ({ ...t, sections: i === 0 ? (sections ?? EMPTY_SECTIONS) : (tabs[i - 1]?.sections ?? EMPTY_SECTIONS) }));
  const levelSummary = (sec: SectionTexts) =>
    sec.main
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? '';
  const openLevel = (i: number) => {
    setActiveTab(i);
    setPartOpen(false);
    setLevelOpen(true);
  };
  const newLevel = () => setTabDialog({ mode: 'add', index: tabs.length + 1, label: `Nivel ${tabs.length + 2}` });
  // A level renamed in its row (like a block's card): the pencil opens the name in place, Enter or leaving saves.
  const [renamingLevel, setRenamingLevel] = useState<{ index: number; label: string } | null>(null);
  const commitLevelName = () => {
    if (renamingLevel && renamingLevel.label.trim()) renameTab(renamingLevel.index, renamingLevel.label.trim());
    setRenamingLevel(null);
  };
  const removeLevel = async (i: number) => {
    const ok = await confirm({
      title: `¿Eliminar «${levelRows[i]?.label || 'Sin nombre'}»?`,
      message: 'Se pierde su rutina y su objetivo al guardar.',
      confirmLabel: 'Eliminar',
    });
    if (ok) removeTab(i);
  };
  const levelNumber = (i: number, on = false) => (
    <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-semibold', on ? 'bg-ink text-surface' : 'bg-surface-2 text-ink-2')}>{i + 1}</span>
  );
  const levelsList = (
    <div data-tour="parts" className="flex flex-col gap-2.5">
      <div className="flex items-end justify-between gap-3 px-0.5">
        <div>
          <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">Niveles</h3>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={newLevel} disabled={!editorReady}>
          Nuevo nivel
        </Button>
      </div>
      <div className="overflow-hidden rounded-xl border border-line-2 bg-surface shadow-card">
        {levelRows.map((l, i) => (
          <div
            key={l.id}
            draggable={levelRows.length > 1 && renamingLevel?.index !== i}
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
            onClick={() => renamingLevel?.index !== i && openLevel(i)}
            className={cn(
              'group flex cursor-pointer items-center gap-3 border-b border-line-3 px-4 py-3 last:border-b-0 hover:bg-surface-2',
              dragFrom === i && 'opacity-40',
              dragOver === i && dragFrom !== null && dragFrom !== i && (dragFrom < i ? 'shadow-[inset_0_-2px_0_var(--color-accent)]' : 'shadow-[inset_0_2px_0_var(--color-accent)]'),
            )}
          >
            {levelRows.length > 1 && (
              <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" className="-ml-1 shrink-0 cursor-grab text-faint-2 group-hover:text-ink-3" aria-hidden>
                <circle cx="2.5" cy="2.5" r="1.5" />
                <circle cx="7.5" cy="2.5" r="1.5" />
                <circle cx="2.5" cy="8" r="1.5" />
                <circle cx="7.5" cy="8" r="1.5" />
                <circle cx="2.5" cy="13.5" r="1.5" />
                <circle cx="7.5" cy="13.5" r="1.5" />
              </svg>
            )}
            {levelNumber(i)}
            <div className="min-w-0 flex-1">
              <div className="flex h-7 items-center gap-1">
                {renamingLevel?.index === i ? (
                  <input
                    autoFocus
                    value={renamingLevel.label}
                    onChange={(e) => setRenamingLevel({ index: i, label: e.target.value })}
                    onBlur={commitLevelName}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitLevelName();
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setRenamingLevel(null);
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    placeholder="Nombre del nivel"
                    aria-label="Nombre del nivel"
                    className="min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-0.5 text-[14px] font-semibold text-ink outline-none placeholder:text-muted-2"
                  />
                ) : (
                  <>
                    <span className="min-w-0 truncate text-[14px] font-semibold text-ink">{l.label || 'Sin nombre'}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingLevel({ index: i, label: i === 0 ? baseLabel : (tabs[i - 1]?.label ?? '') });
                      }}
                      className={cardIcon}
                      title="Cambiar nombre"
                      aria-label={`Cambiar nombre de ${l.label || 'el nivel'}`}
                    >
                      {pencilIcon}
                    </button>
                  </>
                )}
              </div>
              <div className="truncate font-mono text-[11.5px] text-ink-3">{levelSummary(l.sections) || 'Vacío'}</div>
            </div>
            {levelRows.length > 1 && renamingLevel?.index !== i && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void removeLevel(i);
                }}
                className={cn(cardIcon, 'hover:text-danger')}
                title="Eliminar nivel"
                aria-label={`Eliminar ${l.label || 'el nivel'}`}
              >
                {trashIcon}
              </button>
            )}
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0 text-faint-2 group-hover:text-ink-3"
              aria-hidden
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </div>
        ))}
      </div>
    </div>
  );
  const levelPage = (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto bg-surface-3">
      <div className="grid grid-cols-1 items-start gap-5 p-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Left: the skill and its levels, the open one marked. */}
        <section className="overflow-hidden rounded-xl border border-line-2 bg-surface shadow-card lg:sticky lg:top-6">
          <button type="button" onClick={() => setLevelOpen(false)} className="flex w-full items-center gap-3 border-b border-line-3 p-4 text-left hover:bg-surface-2" title="Volver al skill">
            {thumbnailAssetId ? <MediaThumb assetId={thumbnailAssetId} className="h-11 w-11 shrink-0 rounded-lg" /> : <span className="h-11 w-11 shrink-0 rounded-lg" style={{ background: HATCH }} />}
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[14px] font-semibold text-ink">{name.trim() || newLabel}</span>
                <Badge tone={status}>{es.status[status]}</Badge>
              </span>
              <span className="text-[12.5px] text-ink-3">{levelRows.length === 1 ? '1 nivel' : `${levelRows.length} niveles`}</span>
            </span>
          </button>
          <div className="flex flex-col p-1.5">
            {levelRows.map((l, i) => (
              <button
                key={l.id}
                type="button"
                onClick={() => openLevel(i)}
                className={cn('flex items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px]', activeTab === i ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-2 hover:bg-surface-2')}
              >
                {levelNumber(i, activeTab === i)}
                <span className="truncate">{l.label || 'Sin nombre'}</span>
              </button>
            ))}
          </div>
          <div className="border-t border-line-3 p-1.5">
            <button type="button" onClick={newLevel} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold text-accent-dark hover:bg-accent-tint">
              <span className="flex h-7 w-7 items-center justify-center text-[16px]">+</span>
              Nuevo nivel
            </button>
          </div>
        </section>

        {/* Right: the open level — its name, its parts (a click opens one in the editor), its goal. */}
        <div className="flex min-w-0 flex-col gap-5">
          <section className={card}>
            <div>
              {fieldLabel('Nombre del nivel')}
              <Input value={activeTab === 0 ? baseLabel : (tabs[activeTab - 1]?.label ?? '')} onChange={(e) => renameTab(activeTab, e.target.value)} placeholder="p. ej. Negativas, Primera dominada" />
            </div>
          </section>
          {partsList}
        </div>
      </div>
    </div>
  );

  const openDay = (i: number) => {
    setActiveDay(i);
    setPartOpen(false);
    setView('editor');
  };
  // ---- A program's weeks and days -------------------------------------------------------------------
  const daysHref = programId ? `${basePath}/${programId}/dias` : null;
  const dayKinds = days.map((d) => (d.isRestDay ? 'rest' : d.workoutKey && drafts[d.workoutKey] ? 'rutina' : 'empty'));
  // The details page says what the weeks are and opens their page (where they are edited and published).
  // The days page's sidebar: the program, then its weeks with their days (drag a day to move it; a week past seven is flagged).
  const dayRow = (i: number) => {
    const d = days[i]!;
    const w = !d.isRestDay && d.workoutKey ? drafts[d.workoutKey] : undefined;
    const on = i === activeDay;
    const kind = d.isRestDay ? 'rest' : !w ? 'empty' : 'rutina';
    const title = kind === 'rest' ? 'Descanso' : kind === 'empty' ? 'Vacío' : w!.name.trim() || 'Sin nombre';
    // Dragged over: it lands before this day (after it when moving down its own week).
    const from = dayDragging !== null ? days[dayDragging] : undefined;
    const over = from && dayDragging !== i && dayDragOver && 'i' in dayDragOver && dayDragOver.i === i ? { fits: true, after: dayDragging! < i && from.week === d.week } : null;
    return (
      <div
        key={i}
        role="button"
        tabIndex={0}
        draggable
        aria-current={on ? 'page' : undefined}
        onDragStart={(e) => {
          dayDragFrom.current = i;
          setDayDragging(i);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (dayDragFrom.current === null) return;
          e.preventDefault();
          if (!(dayDragOver && 'i' in dayDragOver && dayDragOver.i === i)) setDayDragOver({ i });
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dayDragFrom.current !== null) moveDay(dayDragFrom.current, i);
          endDayDrag();
        }}
        onDragEnd={endDayDrag}
        onClick={() => openDay(i)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openDay(i))}
        className={cn('group relative flex cursor-pointer items-center gap-2.5 py-2 pl-3 pr-2 hover:bg-surface-2', (on || picked.has(i)) && 'bg-surface-2', dayDragging === i && 'opacity-40')}
      >
        {on && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-accent" aria-hidden />}
        {/* Where the dragged day would land. */}
        {over && <span className={cn('pointer-events-none absolute inset-x-3 z-10 h-0.5 rounded bg-accent', over.after ? 'bottom-0 translate-y-1/2' : 'top-0 -translate-y-1/2')} aria-hidden />}
        <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" className="-ml-1 shrink-0 cursor-grab text-faint-2 group-hover:text-ink-3" aria-hidden>
          <circle cx="2.5" cy="2.5" r="1.5" />
          <circle cx="7.5" cy="2.5" r="1.5" />
          <circle cx="2.5" cy="8" r="1.5" />
          <circle cx="7.5" cy="8" r="1.5" />
          <circle cx="2.5" cy="13.5" r="1.5" />
          <circle cx="7.5" cy="13.5" r="1.5" />
        </svg>
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} className="flex shrink-0">
          <Checkbox
            checked={picked.has(i)}
            onChange={(v) =>
              setPicked((p) => {
                const n = new Set(p);
                if (v) n.add(i);
                else n.delete(i);
                return n;
              })
            }
            label={`Seleccionar ${dayLabel(i)}`}
          />
        </span>
        <span className={cn('w-[40px] shrink-0 font-mono text-[11px]', on ? 'text-ink' : 'text-muted')}>Día {indexInWeek(days, i) + 1}</span>
        <span
          className={cn('min-w-0 flex-1 truncate text-[13.5px]', kind === 'empty' ? 'font-semibold text-accent-dark' : kind === 'rest' ? 'text-muted' : on ? 'font-semibold text-ink' : 'text-ink')}
        >
          {title}
        </span>
        <span
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className={cn('shrink-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100', on ? 'opacity-100' : 'opacity-0')}
        >
          <ActionsMenu
            label="···"
            chevron={false}
            size="sm"
            ariaLabel={`Acciones de ${dayLabel(i)}`}
            items={[
              // A rest or empty day takes a new rutina (its settings show on the right).
              ...(kind !== 'rutina' ? [{ label: 'Agregar rutina', onSelect: () => startBlankDraft(i) }] : []),
              ...(kind !== 'rest' ? [{ label: 'Marcar como descanso', onSelect: () => void makeRestDay(i) }] : []),
              { label: 'Eliminar día', onSelect: () => void removeDay(i), danger: true },
            ]}
          />
        </span>
      </div>
    );
  };
  const endDayDrag = () => {
    dayDragFrom.current = null;
    setDayDragging(null);
    setDayDragOver(null);
  };
  const dropAtWeekEnd = (w: number) => ({
    onDragOver: (e: DragEvent) => {
      if (dayDragFrom.current === null) return;
      e.preventDefault();
      if (!(dayDragOver && 'w' in dayDragOver && dayDragOver.w === w)) setDayDragOver({ w });
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dayDragFrom.current !== null) moveDayToWeekEnd(dayDragFrom.current, w);
      endDayDrag();
    },
  });
  const pickedList = [...picked].sort((a, b) => a - b);
  const allPicked = days.length > 0 && picked.size === days.length;
  // The bulk bar: tick days to move them to a week, make them rest days or remove them.
  const bulkBar = programMode && days.length > 0 && (
    <div className="relative flex min-h-[44px] shrink-0 items-center gap-2.5 border-b border-line-3 px-3 py-1.5">
      <Checkbox
        checked={allPicked}
        indeterminate={picked.size > 0 && !allPicked}
        onChange={() => setPicked(picked.size > 0 ? new Set() : new Set(days.map((_, i) => i)))}
        label={picked.size > 0 ? 'Quitar la selección' : 'Seleccionar todos los días'}
      />
      <span className="truncate text-[13px] font-semibold text-ink-2">
        {picked.size > 0 ? `${picked.size} ${picked.size === 1 ? 'día' : 'días'}` : `${days.length} ${days.length === 1 ? 'día' : 'días'}`}
      </span>
      {picked.size > 0 && (
        <div className="ml-auto flex items-center gap-1.5">
          <div ref={moveRef}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-haspopup="dialog"
              aria-expanded={moveOpen}
              onClick={() => {
                const w = Math.min(moveWeek, weekCount);
                setMoveWeek(w);
                setMoveDayAt(String(days.filter((d, i) => d.week === w && !picked.has(i)).length + 1));
                setMoveOpen((o) => !o);
              }}
            >
              Mover
            </Button>
            {moveOpen &&
              (() => {
                const others = days.filter((d, i) => d.week === moveWeek && !picked.has(i)).length;
                const n = Math.min(Math.max(parseInt(moveDayAt, 10) || 1, 1), others + 1);
                return (
                  <form
                    className="absolute inset-x-2 top-full z-30 mt-1 flex flex-col gap-2.5 rounded-xl border border-line-2 bg-surface p-3 shadow-[0_12px_32px_-10px_rgba(0,0,0,0.25)]"
                    onSubmit={(e) => {
                      e.preventDefault();
                      moveDaysToWeek(pickedList, moveWeek, n - 1);
                      setMoveOpen(false);
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={moveWeek}
                        onChange={(e) => {
                          const w = Number(e.target.value);
                          setMoveWeek(w);
                          setMoveDayAt(String(days.filter((d, i) => d.week === w && !picked.has(i)).length + 1));
                        }}
                        className="h-8 min-w-0 flex-1 rounded-md border border-line-2 bg-surface px-2 text-[13px]"
                        aria-label="Semana"
                      >
                        {Array.from({ length: weekCount }, (_, w) => (
                          <option key={w} value={w}>
                            Semana {w + 1}
                          </option>
                        ))}
                        <option value={weekCount}>Semana nueva ({weekCount + 1})</option>
                      </select>
                      <select value={n} onChange={(e) => setMoveDayAt(e.target.value)} className="h-8 w-[88px] shrink-0 rounded-md border border-line-2 bg-surface px-2 text-[13px]" aria-label="Día">
                        {Array.from({ length: others + 1 }, (_, k) => (
                          <option key={k} value={k + 1}>
                            Día {k + 1}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="text-[11.5px] leading-4 text-ink-3">
                      {picked.size === 1 ? 'Queda' : 'Quedan desde'} el día {n} de la semana {moveWeek + 1}; los que siguen se recorren.
                    </p>
                    <Button type="submit" size="sm">
                      Mover
                    </Button>
                  </form>
                );
              })()}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void makeRestDays(pickedList)}>
            Descanso
          </Button>
          <Button type="button" variant="outline" size="sm" className="text-accent-dark" onClick={() => void removeDays(pickedList)}>
            Eliminar
          </Button>
        </div>
      )}
    </div>
  );
  const weeksSidebar = programMode && (
    <section className="flex min-h-0 flex-col rounded-xl border border-line-2 bg-surface shadow-card lg:max-h-full">
      <button
        type="button"
        onClick={() => programId && guardNav(() => router.push(`${basePath}/${programId}`))}
        className="flex w-full shrink-0 items-center gap-3 rounded-t-xl border-b border-line-3 p-4 text-left hover:bg-surface-2"
        title="Los detalles del programa"
      >
        {thumbnailAssetId ? <MediaThumb assetId={thumbnailAssetId} className="h-11 w-11 shrink-0 rounded-lg" /> : <span className="h-11 w-11 shrink-0 rounded-lg" style={{ background: HATCH }} />}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-ink">{name.trim() || newLabel}</span>
            <Badge tone={status}>{es.status[status]}</Badge>
          </span>
          <span className="text-[12.5px] text-ink-3">
            {weekCount === 1 ? '1 semana' : `${weekCount} semanas`} · {days.length === 1 ? '1 día' : `${days.length} días`}
          </span>
        </span>
      </button>
      {dayKinds.includes('empty') && (
        <p className="shrink-0 border-b border-line-3 bg-accent-tint/30 px-3 py-2 text-[12px] leading-5 text-accent-dark">
          Los días vacíos no dejan publicar: ponles una rutina o márcalos como descanso.
        </p>
      )}
      {bulkBar}
      {/* Only the weeks scroll: the sidebar stays the height of the page. */}
      <div className="max-h-[62vh] min-h-0 overflow-y-auto lg:max-h-none lg:flex-1">
        {Array.from({ length: weekCount }, (_, w) => {
          const ids = days.flatMap((d, i) => (d.week === w ? [i] : []));
          const open = !foldedWeeks.has(w);
          const long = ids.length > WEEK_MAX;
          const ticked = ids.filter((i) => picked.has(i)).length;
          const endOver = dayDragging !== null && dayDragOver && 'w' in dayDragOver && dayDragOver.w === w;
          const endFits = !!endOver;
          return (
            <div key={w} data-week={w} className="border-b border-line-3 last:border-b-0">
              <div className="sticky top-0 z-20 flex min-h-[38px] items-center gap-1.5 bg-surface-3/95 py-1 pl-1.5 pr-2 backdrop-blur" {...dropAtWeekEnd(w)}>
                {ids.length > 0 && (
                  <span className="flex shrink-0 pl-1.5">
                    <Checkbox
                      checked={ticked === ids.length}
                      indeterminate={ticked > 0 && ticked < ids.length}
                      onChange={() =>
                        setPicked((p) => {
                          const n = new Set(p);
                          for (const i of ids) {
                            if (ticked < ids.length) n.add(i);
                            else n.delete(i);
                          }
                          return n;
                        })
                      }
                      label={`Seleccionar la semana ${w + 1}`}
                    />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setFoldedWeeks((f) => {
                      const n = new Set(f);
                      if (n.has(w)) n.delete(w);
                      else n.add(w);
                      return n;
                    })
                  }
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-surface-2"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={cn('shrink-0 text-ink-3 transition-transform', open && 'rotate-90')}
                    aria-hidden
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-2">Semana {w + 1}</span>
                  {long && <LongWeekMark week={w} count={ids.length} />}
                </button>
                <ActionsMenu
                  label="···"
                  chevron={false}
                  size="sm"
                  ariaLabel={`Acciones de la semana ${w + 1}`}
                  items={[
                    { label: 'Duplicar semana', onSelect: () => duplicateWeek(w) },
                    { label: 'Eliminar semana', onSelect: () => void removeWeek(w), danger: true },
                  ]}
                />
              </div>
              {open && (
                <>
                  {ids.map(dayRow)}
                  <div {...dropAtWeekEnd(w)} className="relative">
                    {endFits && <span className="pointer-events-none absolute inset-x-3 top-0 z-10 h-0.5 -translate-y-1/2 rounded bg-accent" aria-hidden />}
                    <ActionsMenu
                      label="+ Agregar"
                      chevron={false}
                      align="left"
                      size="sm"
                      className="h-auto w-full justify-start rounded-none border-0 bg-transparent py-2 pl-[38px] pr-3 text-[12.5px] font-semibold text-accent-dark shadow-none hover:bg-accent-tint/50"
                      menuClassName="w-44"
                      items={[
                        { label: 'Rutina', onSelect: () => addDayToWeek(w, 'new') },
                        { label: 'Descanso', onSelect: () => addDayToWeek(w, 'rest') },
                      ]}
                    />
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="shrink-0 border-t border-line-3 p-1.5">
        <button type="button" onClick={addWeek} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-semibold text-accent-dark hover:bg-accent-tint">
          <span className="flex h-7 w-7 items-center justify-center text-[16px]">+</span>
          Nueva semana
        </button>
      </div>
    </section>
  );
  const settingsPage = (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto bg-surface-3">
      {/* Shopify's product page: the content in a wide column, the quick settings in a narrow one. */}
      <div className="grid grid-cols-1 items-start gap-5 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className={titledCard}>
            {cardTitle('Detalles')}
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
                <RichTextField value={description} onChange={setDescription} placeholder="Qué es, para quién y qué necesita…" />
              </div>
            </section>
          </div>

          {/* Both covers side by side filling the card: each grows by its shape (16:9 against 9:16), so they share one height undistorted. */}
          <div className={titledCard}>
            {cardTitle('Multimedia')}
            <section className={card}>
              {/* One slim row each, all added the same way (a click picks, a drop uploads): a program's or a skill's trailer
                  first, then the covers — the vertical one shows whole in the same box, so the rows line up. */}
              <div className="flex flex-col gap-3">
                {(programMode || skillMode) && (
                  <div className="flex items-center gap-4">
                    <span className="w-24 shrink-0 text-[13px] font-semibold text-ink-2">{es.fields.trailer}</span>
                    <div className="min-w-0 flex-1">
                      <MediaField
                        variant="bar"
                        hideLabel
                        kind="video"
                        label={es.fields.trailer}
                        value={trailerAssetId}
                        onChange={setTrailerAssetId}
                        help={`Opcional: se abre con «play» en la pantalla ${skillMode ? 'del skill' : 'del programa'}.`}
                      />
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-4">
                  <span className="w-24 shrink-0 text-[13px] font-semibold text-ink-2">Horizontal</span>
                  <div className="min-w-0 flex-1">
                    <MediaField
                      variant="bar"
                      hideLabel
                      kind="image"
                      aspect="16:9"
                      label="Portada horizontal"
                      value={thumbnailAssetId}
                      onChange={setThumbnailAssetId}
                      crop={thumbnailCrop}
                      onCropChange={setThumbnailCrop}
                      help="16:9 · la principal: tarjetas, listas y encabezados."
                    />
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="w-24 shrink-0 text-[13px] font-semibold text-ink-2">Vertical</span>
                  <div className="min-w-0 flex-1">
                    <MediaField
                      variant="bar"
                      hideLabel
                      kind="image"
                      aspect="9:16"
                      label="Portada vertical"
                      value={posterAssetId}
                      onChange={setPosterAssetId}
                      crop={posterCrop}
                      onCropChange={setPosterCrop}
                      help="9:16 · opcional: pósters y el destacado en Inicio."
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* A rutina's (or a skill level's) day, part by part, under the covers; a program's weeks open their own page (from the header). */}
          {!programMode && (skillMode ? levelsList : partsList)}
        </div>

        <div className="flex flex-col gap-5">
          <div className={titledCard}>
            {cardTitle(es.fields.status)}
            <section className={card}>
              <Dropdown value={status} options={statusOptions} onChange={setStatus} aria-label={es.fields.status} />
              {toggleRow(featured, setFeatured, es.fields.featured, es.fields.featuredHint)}
              {programMode && toggleRow(startAnyDay, setStartAnyDay, es.fields.startAnyDay, es.fields.startAnyDayHint)}
              {!programMode && !skillMode && (
                <>
                  {toggleRow(
                    listed,
                    setListed,
                    'Mostrar como rutina suelta',
                    'Aparece en Rutinas, la búsqueda e Inicio por sí sola. Apagado, el usuario solo la encuentra dentro de los programas que la usan.',
                  )}
                  {workout?.createdInProgram && !listed && (
                    <p className="text-[12px] leading-4 text-ink-3">
                      Escrita en el programa <strong className="font-semibold text-ink-2">«{workout.createdInProgram.name}»</strong>: mientras no se muestre como rutina suelta, su estado y dificultad
                      son los del programa.
                    </p>
                  )}
                  {workout && (workout.usedIn.programs.length > 0 || workout.usedIn.skills.length > 0) && (
                    <p className="text-[12px] leading-4 text-ink-3">
                      Usada en{' '}
                      <strong className="font-semibold text-ink-2">
                        {[
                          ...workout.usedIn.programs.map((p) => `el programa «${p.name}» (${p.days.map((d) => `día ${d}`).join(', ')})`),
                          ...workout.usedIn.skills.map((sk) => `el skill «${sk.name}»`),
                        ].join(', ')}
                      </strong>
                      . Lo que edites aquí cambia ahí también.
                    </p>
                  )}
                </>
              )}
            </section>
          </div>

          <div className={titledCard}>
            {cardTitle('Detalles')}
            <section className={card}>
              {selectRow(es.fields.difficulty, <Dropdown value={difficulty} options={difficultyOptions} onChange={setDifficulty} aria-label={es.fields.difficulty} className={compactSelect} />)}
              {durationRow}
            </section>
          </div>

          {!programMode && !skillMode && (
            <>
              <WorkoutMusclesCard
                cardClassName={card}
                mainText={(sections ?? EMPTY_SECTIONS).main}
                catalog={catalog}
                exerciseMuscles={exerciseMuscles}
                extra={extraMuscles}
                onExtraChange={setExtraMuscles}
              />
              <div className={titledCard}>
                {cardTitle(
                  <>
                    {ZONES_TITLE}
                    <InfoIcon text={ZONES_INFO} />
                  </>,
                )}
                <section className={card}>
                  <WorkoutZones hideTitle mainText={(sections ?? EMPTY_SECTIONS).main} catalog={catalog} exerciseMuscles={exerciseMuscles} extra={extraMuscles} />
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  // A program day's rutina's own settings, in the editor's place: what a rutina's Ajustes have, minus what the program decides.
  // Where else the active day's rutina is used (other days here, other programs, skills, the catalog): editing it changes it there too.
  const sharedWith = (() => {
    if (!activeDraft) return [];
    const out: string[] = [];
    const others = daysUsing(activeDraft.key).filter((i) => i !== activeDay);
    if (others.length) out.push(others.map((i) => dayLabel(i)).join(', '));
    for (const p of activeDraft.usedIn.programs) out.push(`el programa «${p.name}» (${p.days.map((d) => `día ${d}`).join(', ')})`);
    for (const sk of activeDraft.usedIn.skills) out.push(`el skill «${sk.name}»`);
    if (activeDraft.listed) out.push('el catálogo de la app (Rutinas)');
    return out;
  })();
  const sharedNotice = programMode && activeDayState && !activeDayState.isRestDay && sharedWith.length > 0 && (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-accent/30 bg-accent-tint/30 px-4 py-2.5 text-[12.5px] leading-5 text-ink-2">
      <span className="min-w-0 flex-1">
        Esta rutina también está en <strong className="font-semibold text-ink">{sharedWith.join(', ')}</strong>. Lo que edites aquí cambia en todos{applyDirect ? ', y se guarda al instante' : ''}.
      </span>
      <button
        type="button"
        onClick={forkActiveDraft}
        className="shrink-0 rounded-md border border-line-2 bg-surface px-2.5 py-1 font-mono text-[11px] text-ink hover:bg-surface-2"
        title="Crea una copia solo para este día; la original queda como está"
      >
        Editar solo aquí
      </button>
    </div>
  );
  /** Start a rutina of this day's own, named after the program and the day (renamed in its Detalles): its settings show on the right. */
  const startBlankDraft = (day = activeDay, week?: number) => {
    const key = newDraftKey();
    // A day just added isn't in `days` yet: its label is worked out from its week.
    const label = week === undefined ? dayLabel(day) : `Semana ${week + 1} · ${es.programs.day} ${daysInWeek(week) + 1}`;
    const rutinaName = `${name.trim() || 'Programa'} · ${label}`;
    setDrafts((ds) => ({
      ...ds,
      [key]: { ...blankDraft(key, status, difficulty), name: rutinaName },
    }));
    setDays((ds) => ds.map((d, i) => (i === day ? { ...d, workoutKey: key, isRestDay: false } : d)));
    setActiveDay(day);
    setActiveTab(0);
    setSegmentIdx(0);
    setView('editor');
    // Its settings show on the right; the editor opens when a block is written.
    setPartOpen(false);
  };
  const moonIcon = <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />;
  const dayEmptyState = programMode && activeDayState && !activeDayState.isRestDay && (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-12 text-center">
      <h3 className="text-[18px] font-bold text-ink">Este día está vacío</h3>
      <p className="text-[13px] text-ink-3">Ponle una rutina o márcalo como descanso: un día vacío no deja publicar el programa.</p>
      <div className="flex gap-2">
        <Button type="button" onClick={() => startBlankDraft()}>
          Agregar rutina
        </Button>
        <Button type="button" variant="outline" onClick={() => setDay(activeDay, { isRestDay: true })}>
          Marcar como descanso
        </Button>
      </div>
    </div>
  );
  // A rest day: says so, and offers what would put a rutina on it instead.
  const dayRestState = programMode && activeDayState?.isRestDay && (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-surface text-ink shadow-card">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {moonIcon}
          </svg>
        </span>
        <h3 className="text-[18px] font-bold text-ink">Día de descanso</h3>
      </div>
      {/* The rutina's settings show at once; its blocks are added from there. */}
      <Button type="button" onClick={() => startBlankDraft()}>
        Agregar rutina
      </Button>
    </div>
  );
  // A program day's rutina: its parts as cards and its own settings (what a rutina's overview has, minus what the program decides).
  const dayOverviewPage = programMode && activeDayState && !activeDayState.isRestDay && (
    <div className="flex min-w-0 flex-col gap-5">
      {/* The day's rutina, its settings stacked in one column (the weeks are in the sidebar beside it). */}
      <div className="flex min-w-0 flex-col gap-5">
        <div className={titledCard}>
          {cardTitle('Detalles')}
          <section className={card}>
            <div>
              {fieldLabel(es.fields.name)}
              <Input
                value={shown.name}
                onChange={(e) => patchActiveDraft({ name: e.target.value })}
                maxLength={200}
                placeholder="p. ej. Fuerza de piernas"
                aria-invalid={dayNameError === activeDay}
                className={cn(dayNameError === activeDay && 'border-accent')}
                autoFocus={dayNameError === activeDay}
              />
              {dayNameError === activeDay && <p className="mt-1 text-[12px] font-medium text-accent-dark">Toda rutina lleva nombre: es lo que el usuario ve en el día y al abrirla.</p>}
            </div>
            <div>
              {fieldLabel(es.fields.description)}
              <RichTextField key={shown.key} value={shown.description} onChange={(v) => patchActiveDraft({ description: v })} placeholder="Qué se trabaja hoy y qué necesita…" />
            </div>
          </section>
        </div>

        {/* The day's rutina's covers, one slim row each like the rutina page's (without one, the app shows a frame of its video). */}
        <div className={titledCard}>
          {cardTitle('Multimedia')}
          <section className={card}>
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-4">
                <span className="w-24 shrink-0 text-[13px] font-semibold text-ink-2">Horizontal</span>
                <div className="min-w-0 flex-1">
                  <MediaField
                    variant="bar"
                    hideLabel
                    kind="image"
                    aspect="16:9"
                    label="Portada horizontal"
                    value={shown.thumbnailAssetId}
                    onChange={(id) => patchActiveDraft({ thumbnailAssetId: id })}
                    crop={shown.thumbnailCrop}
                    onCropChange={(c) => patchActiveDraft({ thumbnailCrop: c })}
                    help={dayFrame ? '16:9 · sin una, la app usa un fotograma del video.' : '16:9 · junto al día en el programa y arriba en su rutina.'}
                  />
                </div>
              </div>
              <div className="flex items-center gap-4">
                <span className="w-24 shrink-0 text-[13px] font-semibold text-ink-2">Vertical</span>
                <div className="min-w-0 flex-1">
                  <MediaField
                    variant="bar"
                    hideLabel
                    kind="image"
                    aspect="9:16"
                    label="Portada vertical"
                    value={shown.posterAssetId}
                    onChange={(id) => patchActiveDraft({ posterAssetId: id })}
                    crop={shown.posterCrop}
                    onCropChange={(c) => patchActiveDraft({ posterCrop: c })}
                    help="9:16 · opcional: filas de pósters."
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        {partsList}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <div className={titledCard}>
          {cardTitle('En la app')}
          <section className={card}>
            {toggleRow(
              shown.listed,
              (v) => patchActiveDraft({ listed: v }),
              'Mostrar también como rutina suelta',
              'Aparece en Rutinas, la búsqueda e Inicio por sí sola, con su propio estado y dificultad. Apagado, el usuario solo la encuentra dentro de los programas que la usan.',
            )}
            {shown.listed || !shown.createdHere ? (
              <div className="flex flex-col gap-3">
                {selectRow(
                  es.fields.status,
                  <Dropdown
                    value={shown.status}
                    options={statusOptions}
                    onChange={(v) => patchActiveDraft({ status: v })}
                    disabled={!shown.id}
                    aria-label={es.fields.status}
                    className={compactSelect}
                  />,
                )}
                {selectRow(
                  es.fields.difficulty,
                  <Dropdown
                    value={shown.difficulty}
                    options={difficultyOptions}
                    onChange={(v) => patchActiveDraft({ difficulty: v })}
                    disabled={!shown.id}
                    aria-label={es.fields.difficulty}
                    className={compactSelect}
                  />,
                )}
                <p className="-mt-1 text-[11.5px] leading-4 text-ink-3">
                  {shown.id
                    ? 'Son los de la rutina (se guardan desde su página en Rutinas). Un programa publicado necesita sus rutinas publicadas.'
                    : 'Se crea con el estado y la dificultad del programa; después se cambian desde su página en Rutinas.'}
                </p>
              </div>
            ) : null}
            {sharedWith.length > 0 && (
              <p className="text-[12px] leading-4 text-ink-3">
                También está en <strong className="font-semibold text-ink-2">{sharedWith.join(', ')}</strong>: lo que edites aquí cambia en todos.
              </p>
            )}
          </section>
        </div>
        <section className={card}>{durationRow}</section>
        <WorkoutMusclesCard
          key={shown.key}
          cardClassName={card}
          mainText={shown.sections.main}
          catalog={catalog}
          exerciseMuscles={exerciseMuscles}
          extra={shown.extraMuscles}
          onExtraChange={(ids) => patchActiveDraft({ extraMuscles: ids })}
        />
        <div className={titledCard}>
          {cardTitle(
            <>
              {ZONES_TITLE}
              <InfoIcon text={ZONES_INFO} />
            </>,
          )}
          <section className={card}>
            <WorkoutZones hideTitle key={shown.key} mainText={shown.sections.main} catalog={catalog} exerciseMuscles={exerciseMuscles} extra={shown.extraMuscles} />
          </section>
        </div>
      </div>
    </div>
  );

  // Until the editor can open (the catalog and any variants are in), only the loader: then the whole page at once.
  // A new rutina's «create» dialog shows meanwhile instead.
  if (!editorReady) return <Loader className="flex-1" />;

  // The version of the rutina (Principal, RX, Escalada…; a skill's levels): a rutina-level choice, so it sits in the header, not among the block tabs.
  // Versions of a block are picked in its tab; this rutina-level menu stays for a skill's levels, a
  // program day's versions, and rutinas that already have whole versions.
  const versionMenu = !blockMode && (skillMode || versionList.length > 1) && (
    <div ref={versionRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setVersionOpen((o) => !o)}
        disabled={!editorReady}
        className={cn('inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-mono text-[11px] hover:bg-surface-3 disabled:opacity-40', versionOpen ? 'bg-surface-3 text-ink' : 'text-ink-2')}
        title={skillMode ? 'Nivel del skill' : 'Versión de la rutina (sus tres pestañas)'}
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
                  <button
                    type="button"
                    onClick={commitRename}
                    className="rounded px-1.5 py-1 text-[13px] font-bold text-accent-dark hover:bg-accent-tint"
                    title="Guardar (Enter)"
                    aria-label="Guardar nombre"
                  >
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
  );
  // ---- The days page: the weeks in the sidebar, the open day on the right ----------
  const dayPage = programMode && (
    // The sidebar keeps to the page's height (its weeks scroll inside it); only the day on the right scrolls.
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto bg-surface-3 p-6 lg:flex-row lg:overflow-hidden">
      <div className="flex min-h-0 w-full shrink-0 flex-col lg:w-[320px]">{weeksSidebar}</div>
      <div className="flex min-w-0 flex-1 flex-col lg:-my-6 lg:overflow-y-auto lg:py-6">
        {/* Full height, so a rest or empty day sits in the middle. */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {activeDayState ? (
            <>
              {sharedNotice}
              {activeDayState.isRestDay ? dayRestState : !activeDraft ? dayEmptyState : dayOverviewPage}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
              <h3 className="text-[18px] font-bold text-ink">{weekCount ? 'Agrega el primer día' : 'Este programa no tiene semanas todavía'}</h3>
              <p className="max-w-md text-[13px] text-ink-3">
                {weekCount
                  ? '«+ Agregar» en la semana, a la izquierda: una rutina o un descanso.'
                  : 'Cada semana tiene de 1 a 7 días: rutinas y descansos. El usuario los hace en orden, cuando quiera.'}
              </p>
              {!weekCount && (
                <Button type="button" onClick={addWeek}>
                  Nueva semana
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
  // The part open: its text (a level's goal is picked, not written), undo and redo floating over it; the rest is in the panel beside.
  const partEditor = (
    <>
      {partView === 'video' && classVideoSlot && (
        <div className="min-h-0 flex-1 overflow-y-auto bg-surface-3 p-6">
          <div className="flex flex-col gap-4 rounded-xl border border-line-2 bg-surface shadow-card p-5">
            {activeSection === 'main'
              ? videoField(
                  { kind: 'block', gi: activeGroup, variant: activeVersion },
                  `${manyBlocks ? blockName(activeGroup) : 'Rutina'} en video${activeVersion ? ` · ${activeVersion}` : (segmentGroups[activeGroup]?.members.length ?? 0) > 1 ? ' · Principal' : ''}`,
                )
              : videoField({ kind: activeSection as 'warmup' | 'cooldown' }, SECTION_VIDEO_LABEL[activeSection as VideoSection])}
            <p className="text-[12px] leading-5 text-ink-3">
              Opcional: una clase completa que el alumno sigue en lugar de la versión guiada. Con texto y clase, elige al empezar.{' '}
              {activeSection === 'main' && (segmentGroups[activeGroup]?.members.length ?? 0) > 1 ? 'Cada versión tiene la suya.' : ''}
            </p>
          </div>
        </div>
      )}
      {partView === 'goal' && goalSlot && editorReady && (
        <div className="min-h-0 flex-1 overflow-y-auto bg-surface-3">
          <SkillGoals
            parsed={parsed}
            goals={goalsFrom(parsed)}
            onChange={(goals) => setSectionText('goal', goalsText(goals, blockNames(parsed)))}
            isLast={skillMode && activeTab === tabs.length}
            segment={activeGroup}
            variant={activeVersion}
            kind={skillMode ? 'level' : 'rutina'}
          />
        </div>
      )}
      <div ref={editorHost} data-tour="editor" className={cn('relative min-h-0 flex-1', ((partView === 'video' && classVideoSlot) || (partView === 'goal' && goalSlot)) && 'hidden')}>
        {blankChoices}
        {blankState}
        {/* An empty editor offers the ways to start again (a template, a fragment, another rutina, a class), under its first line. */}
        {editorReady && activeSection !== 'goal' && !blankOpen && !value.trim() && (
          <div className="pointer-events-none absolute inset-x-0 top-20 z-10 flex justify-center">
            <Button type="button" variant="outline" size="sm" onClick={() => setStartAgain(true)} className="pointer-events-auto">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 3-6.7" />
                <path d="M3 3v6h6" />
              </svg>
              Empezar de otra forma
            </Button>
          </div>
        )}
        {!editorReady ? null : skillMode && activeSection === 'goal' ? (
          // A level's goal is picked from the exercises its rutina uses, not written.
          <SkillGoals parsed={parsed} goals={goalsFrom(parsed)} onChange={(goals) => setSectionText('goal', goalsText(goals, blockNames(parsed)))} isLast={activeTab === tabs.length} />
        ) : (
          <RutinaTextEditor
            key={`${programMode ? `day-${activeDay}-v${activeTab}` : activeTab === 0 ? 'base' : (activeVariant?.id ?? `new-${activeTab}`)}-${activeSection}${segmentedEditing ? `-s${activeSegment}` : ''}`}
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
            className="h-full"
          />
        )}
      </div>
    </>
  );
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {unsavedBar}
      {savingPill}
      {/* Header */}
      <header className="flex min-h-[60px] items-center justify-between gap-6 border-b border-line bg-surface px-7 py-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          {/* Where in the rutina the page is: «Rutinas / Murph / Calentamiento», «Programas / Fuerza / Día 3 · Piernas / Bloque 2»; every crumb goes back up. */}
          <nav data-tour="crumbs" className="flex min-w-0 flex-wrap items-center gap-2 font-mono text-[13px] font-medium text-muted">
            <button type="button" onClick={() => guardNav(() => router.push(basePath))} className="hover:text-ink-2">
              {listTitle}
            </button>
            <span>/</span>
            {blockMode ? (
              // A fragment's name is typed in its crumb (it grows with the text); required on save.
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(false);
                }}
                placeholder={newLabel}
                aria-label="Nombre del fragmento"
                aria-invalid={nameError}
                title={nameError ? es.app.nameRequired : 'Clic para cambiar el nombre'}
                className={cn(
                  'min-w-[8ch] max-w-[60ch] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-ink-2 [field-sizing:content] hover:border-line-2 focus:border-accent focus:outline-none',
                  nameError ? 'border-accent placeholder:text-accent-dark' : 'placeholder:text-faint',
                )}
              />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (programMode) {
                      if (programPage === 'days' && programId) guardNav(() => router.push(`${basePath}/${programId}`));
                      return;
                    }
                    setPartOpen(false);
                    setLevelOpen(false);
                  }}
                  className={cn('truncate', !partOpen && !levelOpen && (!programMode || view === 'settings') ? 'text-ink-2' : 'hover:text-ink-2')}
                  title={programMode ? 'Los detalles del programa' : skillMode ? 'El skill: sus niveles y ajustes' : 'La rutina: sus partes y ajustes'}
                >
                  {name.trim() || newLabel}
                </button>
                {programMode && view === 'editor' && activeDayState && (
                  <>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => setPartOpen(false)}
                      className={cn('truncate', !partOpen ? 'text-ink-2' : 'hover:text-ink-2')}
                      title="El día: las partes de su rutina y sus ajustes"
                    >
                      {dayLabel(activeDay)}
                    </button>
                  </>
                )}
                {skillMode && (levelOpen || partOpen) && (
                  <>
                    <span>/</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPartOpen(false);
                        setLevelOpen(true);
                      }}
                      className={cn('truncate', !partOpen ? 'text-ink-2' : 'hover:text-ink-2')}
                      title="El nivel: las partes de su rutina"
                    >
                      {versionList[activeTab]?.label || 'Sin nombre'}
                    </button>
                  </>
                )}
                {partOpen && view === 'editor' && (!programMode || activeDraft) && (
                  <>
                    <span>/</span>
                    {versionMenuCrumb ? versionMenuCrumb : <span className="text-ink-2">{activeSection === 'main' ? blockName(activeGroup) : SECTION_TAB[activeSection]}</span>}
                  </>
                )}
              </>
            )}
          </nav>
          {blockMode && nameError && <span className="text-xs font-medium text-accent-dark">{es.app.nameRequired}</span>}
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          {/* The part open: its text or its class video */}
          {partOpen && view === 'editor' && (classVideoSlot || goalSlot) && (!programMode || activeDraft) && (
            <div className="flex rounded-[7px] border border-line-2 bg-surface-2 p-[1px]" role="tablist">
              {([['text', 'Texto'], ...(classVideoSlot ? [['video', 'Video'] as const] : []), ...(goalSlot ? [['goal', 'Objetivo'] as const] : [])] as const).map(([key, label]) => {
                const on = partView === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setPartView(key)}
                    className={cn(
                      'flex h-6 items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-semibold',
                      on ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]' : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    {label}
                    {key === 'video' && partVideo && <KindIcon kind="video" className="opacity-70" />}
                    {key === 'goal' && blockGoals(activeGroup, activeVersion).length > 0 && <span className="font-mono text-[10.5px] text-ink-3">{blockGoals(activeGroup, activeVersion).length}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {skillMode && levelOpen && !partOpen && levelRows.length > 1 && (
            <Button type="button" variant="outline" size="sm" onClick={() => void removeLevel(activeTab)}>
              Eliminar nivel
            </Button>
          )}
          {/* A program's details page: its weeks and days are edited (and published) on their own page. */}
          {programMode && programPage === 'details' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!daysHref}
              title={daysHref ? undefined : 'Guarda el programa primero'}
              onClick={() => daysHref && guardNav(() => router.push(daysHref))}
            >
              Editar programa
            </Button>
          )}
          {/* The guide, a quiet icon button. */}
          <Button type="button" variant="outline" size="sm" data-tour="guide" onClick={() => setGuideOpen(true)} aria-label="Guía" title="Guía del editor" className="w-7 px-0">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
              <path d="M12 17h.01" />
            </svg>
          </Button>
          {!skillMode && versionMenu}
        </div>
      </header>

      {/* A program's details page; the editor stays mounted (its history) underneath. */}
      {settingsOpen && settingsPage}
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row', view !== 'editor' && 'hidden')}>
        {/* Left: the overview (the parts of the day as cards, the settings), or the part open in the editor */}
        {programMode && programPage === 'days' ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            {/* The day's page (the program's days on the left, the day on the right), or the part open in the editor. */}
            {!partOpen && dayPage}
            {/* The editor stays mounted (its history) under the page. */}
            <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-surface', (!partOpen || !activeDraft || !activeDayState || activeDayState.isRestDay) && 'hidden')}>{partEditor}</div>
          </div>
        ) : (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            {showOverview && (skillMode && levelOpen ? levelPage : settingsPage)}
            <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col bg-surface', showOverview && 'hidden')}>{partEditor}</div>
          </div>
        )}
        {/* Right: the live athlete-facing preview of the part open */}
        <aside
          data-tour="preview"
          className={cn(
            'flex w-full shrink-0 flex-col gap-3 overflow-y-auto border-t border-line bg-surface px-[22px] py-[22px] lg:w-[360px] lg:border-l lg:border-t-0',
            (!partOpen || (programMode && !activeDraft)) && 'hidden',
          )}
        >
          <section className="flex flex-col gap-3">
            <ExerciseMediaContext.Provider value={blockMode ? null : exerciseMedia}>
              <RutinaPreview
                model={previewModel}
                part={blockMode ? undefined : activeSection}
                name={
                  blockMode
                    ? name
                    : activeSection === 'main'
                      ? `${manyBlocks ? blockName(activeGroup) : programMode ? (activeDraft?.name ?? 'Rutina') : skillMode ? versionList[activeTab]?.label || 'Sin nombre' : name || 'Rutina'}${activeVersion ? ` · ${activeVersion}` : ''}`
                      : SECTION_TAB[activeSection]
                }
                emptyText={
                  activeSection === 'warmup'
                    ? 'Escribe el calentamiento o ponle una clase en video y aparecerá aquí tal como lo verá el alumno.'
                    : activeSection === 'cooldown'
                      ? 'Escribe el estiramiento o ponle una clase en video y aparecerá aquí tal como lo verá el alumno.'
                      : activeSection === 'goal'
                        ? 'Marca las metas del nivel y aparecerán aquí.'
                        : blockMode
                          ? 'Escribe el fragmento y aparecerá aquí tal como lo verá el alumno.'
                          : 'Escribe el bloque o ponle una clase en video y aparecerá aquí tal como lo verá el alumno.'
                }
              />
            </ExerciseMediaContext.Provider>
          </section>
        </aside>
      </div>
      {programMode && (
        <RutinaPicker
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          current={activeDraft?.id ?? null}
          programId={programId}
          onPick={(w) => void linkExisting(w).catch((e) => toast(e instanceof Error ? e.message : es.app.error, 'error'))}
        />
      )}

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

      {/* A version's name (from the block crumb's menu). */}
      <Dialog open={versionDialog !== null} onClose={() => setVersionDialog(null)} title="Nombre de la versión" className="max-w-sm">
        <div className="flex flex-col gap-4 p-5">
          <div>
            {fieldLabel('Nombre')}
            <Input
              autoFocus
              value={versionDialog?.label ?? ''}
              onChange={(e) => setVersionDialog((d) => (d ? { ...d, label: e.target.value } : d))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && versionDialog?.label.trim()) {
                  e.preventDefault();
                  renameVersion(versionDialog.index, versionDialog.label.trim());
                  setVersionDialog(null);
                }
              }}
              placeholder="p. ej. Escalada, RX, Casa"
            />
            <p className="mt-2 text-[12px] leading-snug text-muted">
              Así la verá el alumno al elegir cómo hacer el bloque. «Principal» es la versión sin nombre: al ponerle uno, pasa a ser una versión más.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setVersionDialog(null)}>
              {es.app.cancel}
            </Button>
            <Button
              type="button"
              disabled={!versionDialog?.label.trim()}
              onClick={() => {
                if (!versionDialog) return;
                renameVersion(versionDialog.index, versionDialog.label.trim());
                setVersionDialog(null);
              }}
            >
              {es.app.save}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={blockModal !== null} onClose={() => setBlockModal(null)} title="Guardar fragmento reutilizable" className="max-w-lg">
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
            <p className="mt-1.5 text-[12px] leading-snug text-muted">Escribe este nombre al inicio de una línea y el bloque aparecerá como sugerencia.</p>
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
            <Button type="button" onClick={() => blockModal && createBlock.mutate(blockModal)} disabled={createBlock.isPending || !blockModal?.name.trim() || !blockModal?.text.trim()}>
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

      <Dialog open={newExercise !== null} onClose={() => setNewExercise(null)} title="Crear ejercicio" className="max-w-3xl">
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
/**
 * A program at a glance: its days, one row each, saying what it is — a written
 * rutina, a video, both, a rest day or still empty (which keeps the program from
 * being published). A click on a day opens it.
 */
