import type {
  BlockSection,
  BlockType,
  FormatConfig,
  LoadPrescription,
  MeasurementType,
  Tempo,
  WorkoutFormat,
} from '@dmtx/schemas';

/** The subset of an exercise the parser needs to resolve names. */
export interface CatalogExercise {
  id: string;
  name: string;
  aliases?: string[];
  /** Archived: still resolves in existing rutinas, never suggested. */
  archived?: boolean;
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
  | 'goal_needs_amount'
  | 'goal_unknown_block'
  | 'goal_needs_block';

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

export interface ParsedBlock {
  line: number;
  section: BlockSection;
  /** `part`: a format header and the blocks indented under it (`children`). */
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
  /** Blocks nested under this one (a part's content, or a group holding parts/blocks). A container holds either `items` or `children`, not both. */
  children?: ParsedBlock[];
  /** The segment («== Fuerza ==», or a version of it «== Fuerza · Escalada ==») a top-level main block belongs to; the app plays and logs each block on its own. */
  segment?: { index: number; label: string | null; variant: string | null } | null;
}

/**
 * A segment of the main section: a «== Nombre ==» header, or the unnamed
 * content before the first one. `index` is the BLOCK it is: headers with the
 * same name and a version («== Metcon · Escalada ==») share it.
 */
export interface ParsedSegment {
  index: number;
  label: string | null;
  /** The version of the block this text is; null for the block itself. */
  variant: string | null;
  /** The header's line; -1 for the unnamed content before the first header. */
  line: number;
}

export interface SectionFormat {
  format: WorkoutFormat;
  config: FormatConfig;
  line: number;
}

export type LineKind = 'blank' | 'comment' | 'note' | 'section' | 'segment' | 'format' | 'group' | 'rest' | 'item';

export interface LineInfo {
  kind: LineKind;
  section: BlockSection;
}

export interface ParsedRutina {
  /** Main section format; null → caller defaults to `for_time`. */
  main: SectionFormat | null;
  warmup: SectionFormat | null;
  cooldown: SectionFormat | null;
  blocks: ParsedBlock[];
  /** The main section's segments, in order; empty when it has no «== … ==» header (one implicit segment). */
  segments: ParsedSegment[];
  diagnostics: Diagnostic[];
  lines: LineInfo[];
}
