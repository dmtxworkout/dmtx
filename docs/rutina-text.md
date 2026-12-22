# Rutina text notation

A rutina is an ordered list of **blocks** («Bloques»: a warm-up, a strength
piece, a metcon, a stretch — see [data-model.md](data-model.md)). Each block has
**its own text**, written as plain text in the admin editor and parsed by
`@dmtx/core` (`packages/core/src/rutina-text/`). The grammar is line based,
Spanish/English, case- and accent-insensitive. `serializeRutina` is the exact
inverse, so saved blocks reopen as text.

The block's **section** (Calentamiento / Rutina / Estiramiento) and its **name**
(«Fuerza», «Metcon») are columns of the block, set in the builder: they are
never typed in the text. There are no section headers, no `== Bloque ==`
headers and no versions in the text any more.

## Example (one block, «Metcon»)

```
For time cap 20 min
  41 burpees

  3 rondas, descanso 1 min
    19 Power Clean @135/95 lb
    10 Bar Muscle Up
    41 Single Cross Over

  41 burpees

Objetivo
  60 burpees
```

**Indentation scopes, like Python.** Whatever is indented under a line belongs
to it: items under `3 rondas` form that group; lines under a format header
(`AMRAP 5 min`) are that format's content. Dedenting back to the column of the
header returns to the block. Colons after group headers are optional. There is
no flat mode: a header with nothing indented under it is simply empty (and
warned about), and blank lines never close anything.

The editor edits one block at a time. Its «Objetivo» is a second text the goal
panel writes (`splitSections` / `joinSections` in `@dmtx/core` turn the stored
text into the two unindented texts, `main` and `goal`, and back).

## Lines

| Line | Meaning |
|---|---|
| `AMRAP 12 min` | **Part**: a format header; the groups indented under it play on that format. A block can hold several parts in sequence, plus loose groups outside any part (played once, in order). Parts and groups nest freely by indentation: `EMOM … › 3 rondas › AMRAP 3 min › exercises`. A container holds either exercise lines or child groups; lines after a nested group become loose runs among the children, order kept. A block without any part defaults to `For time`. |
| `3 rondas, descanso 1 min - Pierna:` | **Group header** → group with `rounds`, optional trailing rest item and label. Also `Superserie`, `Circuito 3 rondas`, `Bloque:`, `5 series`. Its items are the lines indented under it. A header with no exercise indented under it gets an `empty_group` warning. |
| `41 burpees` | **Item**: count + exercise + modifiers (see below). A loose item is its own single group. |
| `descanso 90s` | Rest line: rest item inside a group, or a loose rest group. |
| `# comentario` | Internal comment: never stored in the structure nor shown to the athlete. Survives because the block keeps its `sourceText`. |
| `// nota para el atleta` | A note the athlete sees. Alone on a line it attaches to what is right above it: the last exercise of the open group (or the group itself when empty), else the last group of the open part (or the part itself). With nothing above → `orphan_note` warning. |
| `Objetivo` | Opens the block's goals (see below); `Rutina` (or a dedent) returns to the content. |

## Format headers

| Text | `formatConfig` |
|---|---|
| `AMRAP 12 min` | `amrap` · totalSeconds |
| `EMOM 10 min` · `EMOM 10 x 90s` · `E2MOM 10` | `emom` · intervalSeconds (default 60) · rounds |
| `Tabata 8 x 20/10` · `Tabata` | `tabata` · rounds/work/rest (default 8 × 20/10) |
| `For time` · `For time 5 rondas cap 20 min` · `Por tiempo` | `for_time` · rounds? · timeCapSeconds? |
| `Chipper cap 25 min` | `chipper` · timeCapSeconds? |
| `Fuerza` · `Strength` | `strength` |
| `Circuito 3 rondas descanso 1 min cap 30 min` | `circuit` · rounds? · restBetweenRoundsSeconds? · timeCapSeconds? |

Each format line starts a new part; the part closes on dedent. The block's
`format` cache is its first part's (null when it has no part) and only serves
lists and the node's heading; a rutina's `format` is its first main block's.

Durations accept `12 min`, `90s`, `1:30`, `1 min 30 s`, and the paper
shorthands `12'` (minutes) and `30''` / `30"` (seconds).

**Keyword typos.** A line whose first word is within edit distance of a
keyword (`Intervalor 2:`, `3 rondsa:`) and that would be structural once fixed
gets an `unknown_keyword` diagnostic on that word with the fix as its
suggestion. Real exercise names are never flagged.

## Item modifiers (any order)

| Text | Field |
|---|---|
| `41 burpees` · `burpees x41` · `10 reps` | `reps` |
| `flexiones 3x5` · `3 x 5 flexiones` · `3 series de 5` | `sets` × `reps` |
| `plancha 30s` · `30''` · `1 min` · `1'` · `1:30` · `3x45s plancha` | `measure: time` · `workSeconds` (× sets) |
| `400 m carrera` · `remo 1 km` · `4x400 m` | `measure: distance` · `distanceMeters` (× sets) |
| `@60 kg` · `@135/95 lb` · `60 kg` | `loadPrescription: absolute` (`womenValue` from the second number; unit defaults to kg) |
| `@80%` | `percent_1rm` |
| `@RPE 8` | `rpe` |
| `+20 kg` · `@corporal` | `bodyweight` (+ addedValue) |
| `tempo 0-3-1-1` · `@0311` | `tempoOverride` — **hold arriba · negativa · hold abajo · positiva** (glossary order; `X` = explosive) |
| `c/lado` · `por lado` · `each side` | `perSide` |
| `desc 90s` · `descanso 1 min` (inline) | `restBetweenSeconds` |
| `intervalo 1:` · `min 1:` · `min 1 10 flexiones` (no colon after the word) · `1)` prefix | `intervalIndex` (EMOM only; stripped elsewhere) |
| `intervalo 2:` on its own line (EMOM) | A group holding that interval's work (the lines indented under it); the player rotates over such slots. `min 2:` is accepted too |
| `intervalo N:` outside an EMOM | Ignored, with an `interval_outside_emom` warning |
| `// nota` (trailing) | `notes`, shown to the athlete |
| `# comentario` (trailing) | Internal; dropped. Runs to the end of the line, so a `//` note before it ends there |
| `max` · `al fallo` | no count, noted |

Whatever is left after removing modifiers is the exercise name, matched against
the catalog by name **or alias**. Only an exact match resolves (accents and
case ignored; plural and singular count as the same word, so `10 sentadillas`
finds "Sentadilla"). A typo or a partial name is an error, with the closest
catalog names as suggestions (prefix, token prefix, Damerau-Levenshtein ≥ 0.78)
so one click writes it properly; nothing half-written reaches the block or its
preview. A tie between two exercises is a warning. Tabata items need no count;
elsewhere a missing count is a warning.

## Diagnostics

`parseRutina` returns `{ main, groups, goals, diagnostics, lines }`: `main` is
the first part's format, `groups` the block's structure (`ParsedGroup`, parts
holding `children`), `goals` the «Objetivo» lines. Each diagnostic carries a
0-based `line`, column `from/to`, `severity` (`error` blocks saving) and a
`code`: `unknown_exercise` (also for a typo or a partial name), `missing_exercise`,
`ambiguous_exercise`, `missing_count`, `format_needs_config`, `empty_group`,
`rest_with_more`, `two_items`, `orphan_note`, `interval_outside_emom`,
`unknown_keyword`, `archived_exercise`, `goal_structure`, `goal_needs_amount`.
`lines[i].kind` classifies every line for editor styling.

**Objetivo**: the block's goals — the marks the user works towards (a skill
level's unlock the next level; a rutina's are goals of its own) — one exercise
line each, with an amount: `3 Dominadas`, `Plancha 60s`, `400 m Carrera`,
`Sentadilla 1x5 @100 kg`. Each goal belongs to the block whose text holds it, so
nothing names a block. It is not typed by hand: the admin's goal panel
(`skill-goals.tsx`) writes it with `goalLine(goal)` / `goalsText(goals)` from
the exercises the block uses, and it is not offered by autocomplete. What a goal
measures is decided by the block's line, never picked: an exercise with a load
is always reps at a weight (`5 reps @80 kg`), else its reps, time or distance (a bare name, the exercise's own `measure`: a hold in time);
when the line changes, the panel offers «Ajustar». Formats, rondas and descansos
are errors there (`goal_structure`), as is a line without an amount
(`goal_needs_amount`). `goalsFrom(parsed)` turns them into `SkillGoal[]`
(metric reps / time_seconds / distance_meters / load_kg with reps; the block is
implied). `toBlockInput` leaves the section out of the groups.

`toBlockInput(parsed)` yields `{ format, groups }` — the `BlockGroupInput[]` of a
`WorkoutBlockInput` / `CreateSavedBlockInput`; `blockCaches({ format, groups,
videoSeconds })` the block's caches (format, duration — the video's length when
it has one, else `estimateDurationSeconds` of the groups: timers for
AMRAP/EMOM/Tabata, a pace heuristic capped by time caps otherwise — hasVideo,
isGuided); `blockHeading(groups, hasVideo)` what an unnamed block node is headed
by («Circuito · 4 rondas»); `deriveMuscles` / `deriveEquipment` what a block
works and needs. `completionsAt(text, offset, catalog, opts)` powers the
editor's autocomplete: units after a bare number (`12 mi` → `12 min`, `800 met`
→ `800 m`, `@60 k` → `60 kg`), exercises after a count, loads/tempos/modifiers
after a complete exercise, tempo patterns after `tempo`, and a "Crear ejercicio"
entry when nothing matches. With `structure: true` (the default) it also offers
formats and their parameters, `N rondas`, `descanso`, templates and other
rutinas' blocks, and lists everything on an empty line; the admin editor passes
`structure: false` because those come from its "+" menu instead. What that menu
inserts carries placeholders (`${minutos}`, `${ejercicio}`…) that the editor
highlights: the first is selected, Tab jumps to the next, typing fills it.
