-- The variants model (2026-12-21): a rutina's variants become rows (`workout_variants`) that own the blocks,
-- their tags move to `workout_variant_tags`, a program day holds one rutina, a session records its variant.
-- No data is carried over: the content and progress tables are emptied first (the seed refills a test database;
-- production is reset before this is applied).
truncate table
  set_results, workout_logs, skill_progress, program_enrollments,
  activity_events, activity_daily, activity_daily_users, content_likes,
  block_revisions, workout_revisions, program_revisions, skill_revisions,
  program_drafts, workout_drafts, skill_drafts,
  block_items, block_groups, workout_blocks, saved_blocks,
  skill_levels, skills, program_day_workouts, program_days, programs, workouts, workout_muscles, workout_variants
restart identity cascade;--> statement-breakpoint
CREATE TABLE "workout_variant_tags" (
	"workout_variant_id" uuid NOT NULL,
	"variant_id" uuid NOT NULL,
	CONSTRAINT "workout_variant_tags_workout_variant_id_variant_id_pk" PRIMARY KEY("workout_variant_id","variant_id")
);
--> statement-breakpoint
ALTER TABLE "program_day_workouts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "program_day_workouts" CASCADE;--> statement-breakpoint
ALTER TABLE "workout_variants" DROP CONSTRAINT "workout_variants_variant_id_variants_id_fk";
--> statement-breakpoint
DROP INDEX "workout_variants_variant_idx";--> statement-breakpoint
DROP INDEX "workouts_family_idx";--> statement-breakpoint
ALTER TABLE "workout_variants" DROP CONSTRAINT "workout_variants_workout_id_variant_id_pk";--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD COLUMN "variant_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "id" uuid PRIMARY KEY NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "has_video" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "is_guided" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "format" "workout_format";--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "estimated_duration_seconds" integer;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_variants" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "program_days" ADD COLUMN "workout_id" uuid;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD COLUMN "workout_variant_id" uuid;--> statement-breakpoint
ALTER TABLE "workout_variant_tags" ADD CONSTRAINT "workout_variant_tags_workout_variant_id_workout_variants_id_fk" FOREIGN KEY ("workout_variant_id") REFERENCES "public"."workout_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_variant_tags" ADD CONSTRAINT "workout_variant_tags_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_variant_tags_variant_idx" ON "workout_variant_tags" USING btree ("variant_id","workout_variant_id");--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD CONSTRAINT "workout_blocks_variant_id_workout_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."workout_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_days" ADD CONSTRAINT "program_days_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_workout_variant_id_workout_variants_id_fk" FOREIGN KEY ("workout_variant_id") REFERENCES "public"."workout_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_blocks_variant_idx" ON "workout_blocks" USING btree ("variant_id","position");--> statement-breakpoint
CREATE INDEX "workout_variants_workout_idx" ON "workout_variants" USING btree ("workout_id","position");--> statement-breakpoint
CREATE INDEX "program_days_workout_idx" ON "program_days" USING btree ("workout_id");--> statement-breakpoint
ALTER TABLE "workout_variants" DROP COLUMN "variant_id";--> statement-breakpoint
ALTER TABLE "workouts" DROP COLUMN "family_id";