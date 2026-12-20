-- Variants become a taxonomy («Gym», «Casa», …: `variants`), a rutina carries any
-- number of them (`workout_variants`), and a program has ONE structure of days,
-- each day with one or more rutinas (`program_day_workouts`) the member picks
-- between. `program_variants`, the enrollment's variant and the `variant` enum go.
--
-- Data: Gym and Casa are created as the two first variants; each rutina is tagged
-- with its old `variant`. Each program keeps the days of its first variant; the
-- rutinas of its other variants join the day at the same position (extra days of
-- those variants are dropped, their sessions remapped to the matching day or
-- marked as of a removed day). Revision snapshots are merged the same way.
-- Program versions in progress are dropped: their shape changed.
CREATE TABLE "variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "variants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "workout_variants" (
	"workout_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	CONSTRAINT "workout_variants_workout_id_variant_id_pk" PRIMARY KEY("workout_id","variant_id")
);
--> statement-breakpoint
CREATE TABLE "program_day_workouts" (
	"day_id" uuid NOT NULL,
	"workout_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "program_day_workouts_day_id_workout_id_pk" PRIMARY KEY("day_id","workout_id")
);
--> statement-breakpoint
ALTER TABLE "workout_variants" ADD CONSTRAINT "workout_variants_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD CONSTRAINT "workout_variants_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_day_workouts" ADD CONSTRAINT "program_day_workouts_day_id_program_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."program_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_day_workouts" ADD CONSTRAINT "program_day_workouts_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_variants_variant_idx" ON "workout_variants" USING btree ("variant_id","workout_id");--> statement-breakpoint
CREATE INDEX "program_day_workouts_workout_idx" ON "program_day_workouts" USING btree ("workout_id");--> statement-breakpoint
-- The two variants everything had so far.
INSERT INTO "variants" ("id", "slug", "name", "position") VALUES (gen_random_uuid(), 'gym', 'Gym', 0), (gen_random_uuid(), 'home', 'Casa', 1);--> statement-breakpoint
-- Each rutina keeps its variant as a tag.
INSERT INTO "workout_variants" ("workout_id", "variant_id")
SELECT w."id", v."id" FROM "workouts" w JOIN "variants" v ON v."slug" = w."variant"::text;--> statement-breakpoint
-- A program's structure is its first variant's days (by position; Gym first on a tie).
CREATE TEMP TABLE "primary_variant" AS
SELECT DISTINCT ON (pv."program_id") pv."program_id", pv."id" AS "variant_id"
FROM "program_variants" pv ORDER BY pv."program_id", pv."position", (pv."variant"::text <> 'gym');--> statement-breakpoint
-- Each day of every variant: the day of the primary variant at the same position (null when it has none).
CREATE TEMP TABLE "day_map" AS
SELECT d."id" AS "day_id", d."program_id", d."variant_id", d."position", pv."position" AS "variant_position",
       (SELECT pd."id" FROM "program_days" pd JOIN "primary_variant" p ON p."program_id" = pd."program_id" AND p."variant_id" = pd."variant_id"
         WHERE pd."program_id" = d."program_id" AND pd."position" = d."position") AS "target_day_id"
FROM "program_days" d JOIN "program_variants" pv ON pv."id" = d."variant_id";--> statement-breakpoint
-- The rutinas of a day: the primary variant's first, then the other variants' at that position.
INSERT INTO "program_day_workouts" ("day_id", "workout_id", "position")
SELECT DISTINCT ON (m."target_day_id", d."workout_id") m."target_day_id", d."workout_id", m."variant_position"
FROM "program_days" d JOIN "day_map" m ON m."day_id" = d."id"
WHERE d."workout_id" IS NOT NULL AND m."target_day_id" IS NOT NULL
ORDER BY m."target_day_id", d."workout_id", m."variant_position";--> statement-breakpoint
-- Sessions done on a day of another variant count for the matching day; with no match they are of a removed day.
UPDATE "workout_logs" l SET "program_day_id" = m."target_day_id"
FROM "day_map" m WHERE l."program_day_id" = m."day_id" AND m."target_day_id" IS NOT NULL AND m."target_day_id" <> m."day_id";--> statement-breakpoint
UPDATE "workout_logs" l SET "program_day_id" = NULL, "program_day_removed" = true
FROM "day_map" m WHERE l."program_day_id" = m."day_id" AND m."target_day_id" IS NULL;--> statement-breakpoint
DELETE FROM "program_days" d USING "day_map" m WHERE m."day_id" = d."id" AND (m."target_day_id" IS NULL OR m."target_day_id" <> d."id");--> statement-breakpoint
-- Revision snapshots: `variants[{…, days}]` become `days`, each day with the rutinas of every variant at its position.
UPDATE "program_revisions" r SET "snapshot" = jsonb_build_object('days', coalesce((
  SELECT jsonb_agg(jsonb_build_object(
    'dayId', d."d"->'dayId', 'week', d."d"->'week', 'position', d."d"->'position', 'isRestDay', d."d"->'isRestDay',
    'workoutIds', coalesce((
      SELECT jsonb_agg(k."w" ORDER BY k."vp") FROM (
        SELECT DISTINCT ON (od."od"->>'workoutId') od."od"->'workoutId' AS "w", coalesce((ov."ov"->>'position')::int, 0) AS "vp"
        FROM jsonb_array_elements(r."snapshot"->'variants') AS ov("ov"), jsonb_array_elements(ov."ov"->'days') AS od("od")
        WHERE od."od"->'position' = d."d"->'position' AND jsonb_typeof(od."od"->'workoutId') = 'string'
        ORDER BY od."od"->>'workoutId', coalesce((ov."ov"->>'position')::int, 0)) k), '[]'::jsonb)
  ) ORDER BY (d."d"->>'position')::int)
  FROM jsonb_array_elements(coalesce((SELECT fv."fv"->'days' FROM jsonb_array_elements(r."snapshot"->'variants') AS fv("fv") ORDER BY coalesce((fv."fv"->>'position')::int, 0), (fv."fv"->>'variant' <> 'gym') LIMIT 1), '[]'::jsonb)) AS d("d")
), '[]'::jsonb))
WHERE r."snapshot" ? 'variants';--> statement-breakpoint
DELETE FROM "program_drafts";--> statement-breakpoint
-- A rutina revision keeps its variants as ids now.
UPDATE "workout_revisions" r SET "snapshot" = (r."snapshot" - 'variant') || jsonb_build_object('variantIds', coalesce((SELECT jsonb_build_array(to_jsonb(v."id"::text)) FROM "variants" v WHERE v."slug" = r."snapshot"->>'variant'), '[]'::jsonb))
WHERE r."snapshot" ? 'variant';--> statement-breakpoint
UPDATE "workout_drafts" d SET "payload" = (d."payload" - 'variant') || jsonb_build_object('variantIds', coalesce((SELECT jsonb_build_array(to_jsonb(v."id"::text)) FROM "variants" v WHERE v."slug" = d."payload"->>'variant'), '[]'::jsonb))
WHERE d."payload" ? 'variant';--> statement-breakpoint
DROP TABLE "day_map";--> statement-breakpoint
DROP TABLE "primary_variant";--> statement-breakpoint
ALTER TABLE "program_days" DROP CONSTRAINT "program_days_variant_id_program_variants_id_fk";--> statement-breakpoint
ALTER TABLE "program_days" DROP CONSTRAINT "program_days_workout_id_workouts_id_fk";--> statement-breakpoint
ALTER TABLE "program_variants" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "program_variants" CASCADE;--> statement-breakpoint
ALTER TABLE "workouts" DROP COLUMN "variant";--> statement-breakpoint
ALTER TABLE "program_days" DROP COLUMN "variant_id";--> statement-breakpoint
ALTER TABLE "program_days" DROP COLUMN "workout_id";--> statement-breakpoint
ALTER TABLE "program_enrollments" DROP COLUMN "variant";--> statement-breakpoint
DROP TYPE "public"."variant";
