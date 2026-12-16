-- Program variants: a program holds one or more variants («Gym», «Casa»), each with
-- its own days, instead of a `place` of its own. The enum and the rutina column are
-- renamed; every program gets one variant carrying its old `place`, with its days,
-- enrollments, revision snapshots and draft payloads moved onto it.
ALTER TYPE "public"."place" RENAME TO "variant";--> statement-breakpoint
CREATE TABLE "program_variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"program_id" uuid NOT NULL,
	"variant" "variant" NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workouts" RENAME COLUMN "place" TO "variant";--> statement-breakpoint
ALTER TABLE "program_variants" ADD CONSTRAINT "program_variants_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "program_variants_program_variant" ON "program_variants" USING btree ("program_id","variant");--> statement-breakpoint
-- One variant per program: its old place.
INSERT INTO "program_variants" ("id", "program_id", "variant", "position", "created_at", "updated_at")
SELECT gen_random_uuid(), p."id", p."place", 0, p."created_at", p."updated_at" FROM "programs" p;--> statement-breakpoint
ALTER TABLE "program_days" ADD COLUMN "variant_id" uuid;--> statement-breakpoint
UPDATE "program_days" d SET "variant_id" = v."id" FROM "program_variants" v WHERE v."program_id" = d."program_id";--> statement-breakpoint
ALTER TABLE "program_days" ALTER COLUMN "variant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "program_days" ADD CONSTRAINT "program_days_variant_id_program_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."program_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_enrollments" ADD COLUMN "variant" "variant" DEFAULT 'gym' NOT NULL;--> statement-breakpoint
UPDATE "program_enrollments" e SET "variant" = p."place" FROM "programs" p WHERE p."id" = e."program_id";--> statement-breakpoint
-- Revision snapshots: `place` + `days` become `variants: [{variantId, variant, position, days}]`.
UPDATE "program_revisions" r
SET "snapshot" = (r."snapshot" - 'place' - 'days')
  || jsonb_build_object('variants', jsonb_build_array(jsonb_build_object(
       'variantId', v."id"::text,
       'variant', coalesce(r."snapshot"->'place', to_jsonb(v."variant"::text)),
       'position', 0,
       'days', coalesce(r."snapshot"->'days', '[]'::jsonb))))
FROM "program_variants" v WHERE v."program_id" = r."program_id";--> statement-breakpoint
-- Draft payloads (the publish payload as saved): `place` + `days` become `variants: [{id, variant, days}]`.
UPDATE "program_drafts" d
SET "payload" = (d."payload" - 'place' - 'days')
  || jsonb_build_object('variants', jsonb_build_array(jsonb_build_object(
       'id', v."id"::text,
       'variant', coalesce(d."payload"->'place', to_jsonb(v."variant"::text)),
       'days', coalesce(d."payload"->'days', '[]'::jsonb))))
FROM "program_variants" v WHERE v."program_id" = d."program_id";--> statement-breakpoint
-- The rutinas of a draft carry `place` too.
UPDATE "program_drafts" SET "payload" = jsonb_set("payload", '{workouts}', (
  SELECT coalesce(jsonb_agg(CASE WHEN w ? 'place' THEN (w - 'place') || jsonb_build_object('variant', w->'place') ELSE w END), '[]'::jsonb)
  FROM jsonb_array_elements("payload"->'workouts') w))
WHERE jsonb_typeof("payload"->'workouts') = 'array';--> statement-breakpoint
UPDATE "workout_drafts" SET "payload" = ("payload" - 'place') || jsonb_build_object('variant', "payload"->'place') WHERE "payload" ? 'place';--> statement-breakpoint
UPDATE "workout_revisions" SET "snapshot" = ("snapshot" - 'place') || jsonb_build_object('variant', "snapshot"->'place') WHERE "snapshot" ? 'place';--> statement-breakpoint
ALTER TABLE "programs" DROP COLUMN "place";
