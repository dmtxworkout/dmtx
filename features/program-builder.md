# Program builder, saved blocks and revisions

**Status:** built (2026-12-12) — see docs/data-model.md, docs/rutina-text.md, docs/admin-screens.md, docs/mobile-downloads.md
**Added:** 2026-12-12

## Summary

Rework how programs, rutinas and skills are built and versioned:

1. **A flow builder** for programs: weeks branch into their days, each day's blocks hang under it, and every setting opens in a **floating card** on the canvas (the pattern of YouSendIt's automation builder).
2. **Blocks become real rows** (`workout_blocks`), and a block can be **linked to a saved block** (`saved_blocks`) shared by many rutinas — edit once, every rutina sees it; «Desvincular» makes a copy.
3. **Versions (Gym / Casa) are separate rutinas or programs** with a `place` column, not versions inside a block.
4. **Revisions**: publishing a block, saved block, rutina, program or skill creates an immutable revision. Sessions, enrollments and skill progress point to the revision they were done on, so history always shows exactly what the member did. Members on an old revision can be moved to the new one (by an admin or by themselves). Old revisions can be deleted with a 30-day trash.

Design canvas (interactive concept, Spanish UI; open it in Play to click through the floating card): https://claude.ai/code/artifact/c83338b1-7c80-4e30-afa4-1b6efb31962c — it reflects every decision below. Its data is illustrative (sessions, dates, counts).

## No backward compatibility

The app is still in development. **Do not write compatibility layers or data migrations for existing rows.** It is fine to wipe the local and the production databases and start from zero:

- Replace the migration history with a fresh init migration for the new schema (delete `packages/db/drizzle/*` and its `meta`, then `pnpm db:generate`), and reset the Neon branches (drop and recreate the `public` schema, then `pnpm db:migrate`).
- Media in Cloudflare (Images/Stream) can stay; rows that pointed to it are gone, which is fine.
- Old app builds do not need to keep working (no translating `segmentIndex` to block ids, etc.).
- Add a **seed script** with test data (see «Test data»), so a fresh database is usable at once.

## Glossary (portal term ⇄ table)

| Portal (Spanish UI) | Table | What it is |
|---|---|---|
| Programa | `programs` | weeks of days |
| Semana / Día | `program_days` (`week`, `position`) | a week has 1–7 days, rest days included |
| Rutina | `workouts` | an ordered list of blocks |
| Bloque (Calentamiento, Fuerza, Metcon, Estiramiento) | `workout_blocks` | **new** — one card in the builder; done and logged as one session |
| Bloque guardado | `saved_blocks` | **new** — reusable block linked from many rutinas (replaces `reusable_blocks`) |
| (structure inside a block: `EMOM 10 min`, `3 rondas`, a loose exercise) | `block_groups` | **renamed** from today's `workout_blocks` |
| Ejercicio en una línea («10 burpees») | `block_items` | **renamed** from `workout_items` |
| Ejercicio del catálogo | `exercises` | unchanged |
| Versión publicada | `*_revisions` | **new** — immutable snapshots |

«Parte» in the rutina-text parser (a format header such as `AMRAP 12 min`, `kind = 'part'`) keeps its meaning **inside** `block_groups`; never call a block a «parte» in code or UI.

## Decisions (resolved)

- **Block storage:** a rutina is an ordered list of `workout_blocks`. Each block either has its own content (`source_text`, `video_asset_id`, its own `block_groups`) or links a `saved_block_id` (no content of its own). Editing a saved block rewrites only the saved block's groups — **one write however many rutinas use it**; rutinas read the saved block's groups through the link.
- **Desvincular** copies the saved block's current content into the rutina's block and clears `saved_block_id`.
- **Versions:** no per-block versions, no global version list. A home version is **another rutina or program** with `place = 'home'` (`place` enum: `gym` | `home`; UI «Gym» / «Casa»). Level stays in the existing `difficulty`. Shared warm-ups/stretches between the Gym and Casa rutinas are linked saved blocks, so nothing is duplicated. Portal action «Duplicar como Casa» creates the copy with the same saved-block links and `place = 'home'`. (Grouping siblings so the app can show «También en Casa» is a later, optional `sibling_group_id`; not in this work.)
- **Revisions are created on publish only** (never on autosave; drafts stay as today, e.g. `programs.draft`).
- **What pins and what is live:** structure is pinned by revision (a program's days, a skill's levels and goals); **content inside a rutina is live** (fixing an exercise reaches everyone at once). History stays exact because each session records the block revision it was done on.
- **Multiple programs at once:** a member can follow several programs, **one revision per program**.
- **Moving people to a new revision:** never automatic. Offered when publishing (default: leave them), later from the version history, and **by the member** from the app.
- **Deleting revisions:** allowed (not the live one), with a typed-name confirmation and a **30-day trash**; after 30 days a cron purges the revision and everything that belongs only to it (enrollments, sessions, marks, skill progress). No «archive» state.
- **Skill progress is never taken away:** levels unlocked are kept (by level id) when moving to a new revision; new goals only apply to levels not passed yet.

## Data model

Use the existing helpers (`primaryId`, `timestamps`, `softDelete`, `publishable`). Types flow from `@dmtx/schemas` first (CLAUDE.md hard rule).

### Content

**`workouts`** (rutina)
- keep: `id, slug, name, description, difficulty, thumbnail/poster + crops, featured_at, listed, owner_program_id, owner_skill_id, status, publishable, timestamps, softDelete`
- add: `place` (`gym` | `home`, default `gym`), `current_revision_id` → `workout_revisions`
- derived caches (recomputed when the rutina's own blocks change): `estimated_duration_seconds`, `format` (first main block's), `has_video`, `is_guided`, `full_body`
- **drop:** `source_text`, `video_asset_id`, `segment_videos`, `warmup_video_asset_id`, `cooldown_video_asset_id`, `variant_of_id`, `variant_label`, `scoring_goal` (unused), `goals` (moves to blocks)

**`workout_blocks`** (new — «Bloque»)
- `id, workout_id → workouts (cascade), position, section (warmup | main | cooldown), name` («Fuerza», «Metcon»; null for an unnamed one)
- `saved_block_id → saved_blocks (restrict)` **or** own content: `source_text, video_asset_id → media_assets (set null), goals jsonb` (the block's «Objetivo»)
- `current_revision_id → block_revisions`
- derived caches for own content: `format, duration_seconds, has_video, is_guided`
- CHECK: `saved_block_id is null` or (`source_text is null` and `video_asset_id is null`)
- index `(workout_id, position)`

**`saved_blocks`** (new — «Bloque guardado»; replaces `reusable_blocks`, drop that table)
- `id, name, section (warmup | main | cooldown), source_text, video_asset_id, goals jsonb, current_revision_id, softDelete, timestamps`
- derived caches: `format, duration_seconds, has_video, is_guided, muscle_ids jsonb, equipment_ids jsonb`
- deleting is refused (409) while any `workout_blocks.saved_block_id` points to it (same pattern as rutinas used by programs)

**`block_groups`** (renamed from `workout_blocks`)
- owner: `workout_block_id → workout_blocks (cascade)` **xor** `saved_block_id → saved_blocks (cascade)` (CHECK exactly one)
- keep: `parent_group_id` (was `parent_block_id`), `position, kind, format, format_config, type, rounds, label, notes`
- **drop:** `workout_id, section, segment_index, segment_label, segment_variant`
- indexes on `workout_block_id`, `saved_block_id`, `parent_group_id`
- Optional improvement in the same pass: consecutive loose items become **one** group of type `sequence` (1 round) instead of one `single` group each.

**`block_items`** (renamed from `workout_items`): same columns, `group_id → block_groups` (was `block_id`).

**`workout_muscles`**: derived from the rutina's **main-section** blocks — own blocks' exercises plus linked saved blocks' `muscle_ids`. When a saved block of section `main` is published, recompute `workout_muscles` of the rutinas linking it in the background (`ctx.waitUntil`); it is the only fan-out write and it is small.

**`programs`**: add `place`, `current_revision_id`. Keep `draft` (autosave), `start_any_day`, trailer, covers, etc.

**`program_days`**: unchanged shape (`program_id, week, position, is_rest_day, workout_id`); it is the **live** structure; revisions snapshot it.

**`skills`**: add `current_revision_id`. **`skill_levels`**: unchanged shape (live structure).

### Revisions (all immutable; `number` is 1, 2, 3… per entity)

Common columns: `id, number, published_at, published_by → user, deleted_at` (trash), unique `(owner_id, number)`.

| Table | Owner | Snapshot |
|---|---|---|
| `block_revisions` | `workout_block_id` **xor** `saved_block_id` | `source_text, video_asset_id, goals` |
| `workout_revisions` | `workout_id` | jsonb: name, description, covers, difficulty, place, and the block list `[{workoutBlockId, savedBlockId?, position, section, name}]` |
| `program_revisions` | `program_id` | jsonb: details + days `[{dayId, week, position, isRestDay, workoutId}]` |
| `skill_revisions` | `skill_id` | jsonb: details + levels `[{levelId, position, name, workoutId, unlockGoals}]` |

Rules:
- Publishing a rutina creates a `block_revision` for each own block whose content changed, and a `workout_revision` only if the rutina's details or block list changed.
- Publishing a saved block creates a `block_revision` of the saved block **only** — never a revision of the rutinas that link it.
- A rutina revision does not pin a linked saved block's revision; the **session** pins it (`block_revision_id`).
- To show a past session: read its `block_revision.source_text` and parse it with `@dmtx/core` (the parser/serializer already round-trip). `block_groups`/`block_items` are always the current version, used to play.

### Progress

**`workout_logs`** (one session of one block)
- add: `workout_revision_id`, `workout_block_id → workout_blocks (set null)`, `block_revision_id → block_revisions`
- rename `segment_label` → `block_name` (snapshot, like `workout_name`)
- **drop:** `segment_index`, `segment_variant`
- keep: `user_id, workout_id, program_day_id, program_day_removed, workout_name, format, mode, started_at, completed_at, duration_seconds, rounds_completed, total_volume, notes`

**`set_results`**: add `block_item_id → block_items (set null)`; keep `exercise_id, exercise_name, position, round, set_number`, the marks.

**`program_enrollments`**: add `program_revision_id`; the unique running index becomes `(user_id, program_id) where ended_at is null` (several programs at once, one revision each). The app reads the enrollment's days from its revision's snapshot.

**`skill_progress`**: add `skill_revision_id`; replace the `unlocked_levels` count with `unlocked_level_ids` (jsonb uuid[]), so progress survives reordering and new revisions.

**Goals** (`workout_blocks.goals`, `saved_blocks.goals`, `skill_levels.unlock_goals`) refer to a block by **id**, not by `segmentIndex` / `segmentVariant`.

## Moving members to a new revision

Same model as YouSendIt's `moveEnrollmentsToLiveVersion` / `migrationPreview`: one live revision; people on an older one stay there until moved explicitly.

**Program rules** (per enrollment): if the member's next day still exists in the new revision (same `program_days.id`), continue there; if it was removed, continue at the next day that exists; if none is left, the enrollment ends as completed. Sessions already done keep counting (they point to their day and revisions).

**Skill rules**: keep every unlocked level id; a level unlocked that no longer exists counts as passed; new goals apply only to levels not passed yet.

**Where:**
- **On publish** of a program/skill with members on older revisions, a dialog: «12 personas siguen la versión anterior» — ○ «Dejarlas en su versión» (default) / ○ «Pasarlas a la nueva: 9 siguen en el mismo día · 2 avanzan · 1 termina».
- **Later**, from the version history: «Pasar a la versión en vivo a quienes siguen en la v3», with the same preview.
- **The member** in the app: on a program/skill they follow on an old revision, a notice «Este programa tiene una versión nueva» with «Cambiarme», previewing what happens to them («Sigues en el día 9»).
- API: a preview endpoint (counts) and a move endpoint, both for admin (all members of a revision) and member (self). Idempotent.

## Deleting revisions

- The live revision cannot be deleted (publish another first).
- Dialog shows the counts and, when members are on it, a choice: «Pasar a las 14 a la versión en vivo y eliminar» / «Terminar su programa y eliminar», plus «Esto borra sus sesiones, marcas y progreso de esta versión».
- Confirm by **typing the revision name** («Fuerza base v3»), GitHub-style.
- Sets `deleted_at`: from that moment the revision, its enrollments, sessions, marks and progress are hidden in the portal and the app (member history and stats too). `activity_daily` aggregates have no user ids and are left alone.
- The version history has an «Eliminadas» section with «Recuperar» for 30 days (restores everything; members moved away on delete are not moved back).
- A daily Cron Trigger on the Worker purges revisions deleted more than 30 days ago and everything that belongs only to them.

## Rutina text notation (`@dmtx/core`, `docs/rutina-text.md`)

- Each `workout_block` / `saved_block` has **its own text**; the editor edits one block at a time. Section headers (`Calentamiento`, `Estiramiento`) and block headers (`== Fuerza ==`) are no longer typed: the section and name are columns of the block.
- **Remove** block versions (`== Metcon · Casa ==`, `== X @ Y ==`) and whole-rutina variants from parser, serializer, diagnostics, editor autocomplete and the Guía.
- Keep everything inside a block: formats («partes» such as `AMRAP 12 min`), groups, items, modifiers, notes, `Objetivo`.
- «Fragmentos reutilizables» (text snippets pasted as copies) are replaced by saved blocks; drop the `reusable_blocks` API/route and its admin screen.

## Admin portal (see the design canvas)

**Program builder** (`/programas/:id`, replaces the separate Detalles and Semanas y días pages; one publish bar «Cambios sin publicar · Descartar · Publicar cambios»):

- **Canvas** (dotted background, pan, zoom control top-right, starts at 70%): the program node at the top; for each week, a «+» connector (insert a week), the week node («Semana N · 7 días · 4 rutinas · 3 descansos», total duration), then a **dashed rounded container** with one **branch per day** (up to 7; a «Día N» pill above each), and «+ Agregar día» as a ghost branch while the week has fewer than 7. Weeks are not collapsible. «+ Nueva semana» at the end.
- **Day node** (240 px wide): cover, «Día N», rutina name, duration; rest day = moon + «Descanso»; empty day = dashed orange «Vacío»; link icon when the rutina is used elsewhere.
- **Block nodes** hang under their day, chained by a line, with «+» to add a block. Each node: the block's name as heading (an unnamed main block takes its format as heading, e.g. «Circuito · 4 rondas»; named blocks, the warm-up and the stretch show the format as the first line), then a **preview of what the member sees**: each exercise with reps (one line each, ellipsis if long), the note, or the class video thumbnail with its length. No icons in the heading. A linked block shows «Guardado · en 12 rutinas».
- **Floating card** (top-left over the canvas, rounded, soft shadow, header = round icon + title + help + ×; the canvas shifts right while it is open; one width for all, 560 px): opens on any click.
  - **Programa:** Detalles (nombre, descripción), Multimedia (tráiler, horizontal, vertical), Estado (estado, «Destacar en Inicio», «Empezar cualquier día»), Dificultad, **Lugar (Gym / Casa)**, Duración estimada, «Duplicar como Casa», **Historial de versiones**.
  - **Semana:** días / rutinas / duración, the day list (drag to reorder), «+ Agregar día» (or «Semana completa (7 días)»), «Duplicar semana», «Eliminar semana». A week has no fields of its own.
  - **Día con rutina:** shared-rutina notice with «Editar solo aquí», Detalles, Multimedia, En la app («Mostrar también como rutina suelta» → Estado, Dificultad), **Lugar**, Duración, Músculos, Zonas, «Usar otra rutina», «Marcar como descanso», «Eliminar día», **Historial de versiones** of the rutina.
  - **Descanso / Vacío:** as today («Usar una rutina existente», «Crear una rutina nueva», «Día de descanso»).
  - **Bloque:** «Texto | Video» switch; the dark text editor (today's `rutina-text-editor.tsx`) or the block's class video; «Quitar este bloque»; for a linked block: «Editar en todas» (edits the saved block; shows «En 12 rutinas · 3 programas publicados» before publishing) and «Desvincular»; «Guardar como bloque guardado» for an own block; **Historial de versiones**.
- **Historial de versiones** (same component everywhere): one row per revision — «v3 · 12 dic · Jorge», a change summary («AMRAP 12 → 15 min · se quitó Wall ball»), sessions done on it; «Ver» (renders it as it was), «Restaurar» (publishes a new revision copying it), «Pasar a esta versión a quienes siguen en…» (programs/skills), «Eliminar» (flow above); an «Eliminadas» section with «Recuperar».
- The **rutina page** (`/rutinas/:id`) uses the same block nodes + floating card for one rutina (no weeks), and a **Bloques guardados** list page (`/bloques`) lists saved blocks with their usage.
- Skills: levels shown the same way (level node → its rutina's blocks); levels and goals pinned by skill revision.

## Mobile app

- Rutina screen: blocks listed in order (no version chips); each block plays and logs on its own as today; sessions send `workoutBlockId` (+ revision ids, filled by the API from the current revisions if the app does not know them).
- Several programs at once: Inicio's «Hoy» and the Calendario show one day per running program; «Dejar este programa» ends only that one.
- Old revision notice with «Cambiarme» (programs, skills).
- Past sessions render the block from `block_revision_id`, marks beside it; «Este bloque cambió desde que lo hiciste» when it differs from the current one.
- Explorar: filter by «Gym / Casa» (`place`).

## Test data (seed)

Add `pnpm db:seed` (`packages/db/src/seed.ts`, run with `tsx`, reads `DATABASE_URL`; idempotent: truncates content and progress tables first; refuses to run when `NODE_ENV=production` unless `--force`). No media assets (all asset ids null). Spanish names.

- 1 admin user and 3 members (Better Auth hashed passwords; print the credentials) with completed profiles.
- Taxonomy: the muscle zones and ~20 muscles, ~10 equipment items (barra, mancuernas, kettlebell, banda, banco, barra de dominadas, cajón, peso corporal…).
- ~30 exercises with muscles and equipment (enough for the rutinas below).
- Saved blocks: «Calentamiento general», «Calentamiento de hombros», «Estiramiento general», «Movilidad de cadera».
- Rutinas (each with 2–4 blocks, mixing own and linked saved blocks, every format at least once: Fuerza, AMRAP, EMOM, For time, Tabata, Circuito): «Empuje A», «Tirón A», «Piernas A», «Full body A», each in **Gym** and a **Casa** sibling built with «Duplicar como Casa» logic (same saved blocks, different main blocks); 2 listed standalone rutinas.
- Programs: «Fuerza base» (Gym, 4 weeks, 4–7 days/week with rest days and one week of 5 days) with **2 revisions** (v2 moved a day and changed one rutina); «Fuerza base · Casa» (home, 2 weeks).
- Skill «Dominadas» with 4 levels and goals, 2 revisions (v2 changed level 3's goals).
- Progress: member A follows «Fuerza base» on **v1** (mid-program, ~8 sessions with marks) and «Fuerza base · Casa» at the same time; member B follows v2; member C has «Dominadas» on v1 with 2 levels unlocked. One block with 2 revisions and sessions on both. One program revision deleted 5 days ago (in the trash).

## Build order

Each phase ends with `pnpm typecheck`, `pnpm lint`, the package tests and the docs updated. Commit per phase (no co-author/attribution trailers — CLAUDE.md).

1. **Schema + seed.** Zod schemas in `@dmtx/schemas` first, then Drizzle schema, fresh init migration, reset local DB, seed. Update `docs/data-model.md`.
2. **Core.** `@dmtx/core` rutina-text: per-block parsing, remove versions/variants, optional `sequence` groups; derived caches (duration, format, muscles, equipment) per block. Update `docs/rutina-text.md` and tests.
3. **API.** Workouts/blocks/saved blocks CRUD and publish (revisions), program/skill publish with revisions, move-preview/move endpoints (admin and member), revision delete/restore + purge cron, logs with the new ids, multi-program `/app/my-program`, `place` filter. Update the API client.
4. **Admin builder.** Program builder canvas + floating card + block nodes with preview; rutina page on the same components; saved blocks page; version history component; delete/restore dialogs. Update `docs/admin-screens.md`.
5. **Mobile.** Rutina screen and player with blocks, sessions with ids, multiple programs, new-version notice and self-move, past sessions from revisions, Gym/Casa filter.
6. **Roadmap.** Mark it built in `docs/roadmap.md` and move this file's status to built.

## Open questions

- `sibling_group_id` for Gym/Casa siblings («También en Casa» in the app): later.
- Whether «Restaurar» should also offer moving members to the restored revision at once (default: no, same dialog as publishing).
