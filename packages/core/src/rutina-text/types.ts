import type {
  BlockType,
  FormatConfig,
  LoadPrescription,
  MeasurementType,
  Tempo,
  TextSection,
  WorkoutFormat,
} from '@dmtx/schemas';

/** The subset of an exercise the parser needs to resolve names. */
export interface CatalogExercise {
  id: string;
  name: string;
  aliases?: string[];
  /** Archived: still resolves in existing rutinas, never suggested. */
  archived?: boolean;
  /** What a bare line of it is scored in (reps, time, distance). */
  measure?: MeasurementType;
}

export type Severity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'unknown_exercise'
  | 'unknown_keyword'
  | 'missing_exercise'
  | 'ambiguous_exercise'
  | 'missing_count'
  | 'format_needs_config'
  | 'unsupported'
  | 'orphan_rest'
  | 'interval_outside_emom'
  | 'orphan_note'
  | 'empty_group'
  | 'rest_with_more'
  | 'two_items'
  | 'archived_exercise'
  | 'goal_structure'
  | 'goal_needs_amount';

/** A problem on one line. `from`/`to` are column offsets within that line. */
export interface Diagnostic {
  line: number;
  from: number;
  to: number;
  severity: Severity;
  code: DiagnosticCode;
  message: string;
  /** Candidate exercise names for `unknown_exercise` / `ambiguous_exercise`. */
  suggestions?: string[];
}

export interface ExerciseMatch {
  id: string;
  name: string;
  confidence: 'exact' | 'fuzzy';
  /** The exercise is archived: it still resolves (old rutinas keep working) but gets a warning. */
  archived?: boolean;
}

export interface ParsedItem {
  line: number;
  kind: 'exercise' | 'rest';
  /** The text that was matched against the catalog ('' for rests). */
  rawName: string;
  /** Column range of `rawName` within the line (for highlighting). */
  nameRange: [number, number] | null;
  match: ExerciseMatch | null;
  measure: MeasurementType;
  sets: number | null;
  reps: number | null;
  workSeconds: number | null;
  distanceMeters: number | null;
  restBetweenSeconds: number | null;
  tempoOverride: Tempo | null;
  loadPrescription: LoadPrescription | null;
  perSide: boolean;
  intervalIndex: number | null;
  notes: string | null;
}

/**
 * A GROUP of a block's text: a part (a format header and the groups indented
 * under it), a group of items («3 rondas»), a loose exercise line, or a rest.
 */
export interface ParsedGroup {
  line: number;
  /** `part`: a format header and the groups indented under it (`children`). */
  kind: 'group' | 'rest' | 'part';
  type: BlockType;
  rounds: number | null;
  label: string | null;
  /** A note the athlete sees, written as "// texto" on its own line under the header. */
  notes: string | null;
  items: ParsedItem[];
  /** A loose exercise/rest line (no group header). */
  loose: boolean;
  /** For a part: its format + timing. */
  format?: FormatConfig | null;
  /** Groups nested under this one (a part's content, or a group holding parts/groups). A container holds either `items` or `children`, not both. */
  children?: ParsedGroup[];
}

export interface SectionFormat {
  format: WorkoutFormat;
  config: FormatConfig;
  line: number;
}

export type LineKind = 'blank' | 'comment' | 'note' | 'section' | 'format' | 'group' | 'rest' | 'item';

export interface LineInfo {
  kind: LineKind;
  section: TextSection;
}

/** One block's text, parsed: its format, its groups, and the goals of its «Objetivo». */
export interface ParsedRutina {
  /** The first part's format; null → a plain sequence (the caller defaults to `for_time`). */
  main: SectionFormat | null;
  groups: ParsedGroup[];
  /** The «Objetivo» lines: one exercise with its mark each (see `goalsFrom`). */
  goals: ParsedItem[];
  diagnostics: Diagnostic[];
  lines: LineInfo[];
}
