CREATE TABLE "program_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"program_id" uuid NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "skill_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"skill_id" uuid NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workout_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"workout_id" uuid NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "program_drafts" ADD CONSTRAINT "program_drafts_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_drafts" ADD CONSTRAINT "program_drafts_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_drafts" ADD CONSTRAINT "skill_drafts_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_drafts" ADD CONSTRAINT "skill_drafts_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_drafts" ADD CONSTRAINT "workout_drafts_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_drafts" ADD CONSTRAINT "workout_drafts_workout_id_workouts_id_fk" FOREIGN KEY ("workout_id") REFERENCES "public"."workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "program_drafts_program_idx" ON "program_drafts" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "skill_drafts_skill_idx" ON "skill_drafts" USING btree ("skill_id");--> statement-breakpoint
CREATE INDEX "workout_drafts_workout_idx" ON "workout_drafts" USING btree ("workout_id");--> statement-breakpoint
-- The single draft each entity could hold becomes its first version in progress, named after the next revision number.
INSERT INTO "program_drafts" ("id", "name", "program_id", "payload", "created_at", "updated_at")
SELECT gen_random_uuid(), 'Versión ' || (coalesce((SELECT max(r."number") FROM "program_revisions" r WHERE r."program_id" = p."id"), 0) + 1), p."id", p."draft", coalesce(p."draft_updated_at", now()), coalesce(p."draft_updated_at", now())
FROM "programs" p WHERE p."draft" IS NOT NULL;--> statement-breakpoint
INSERT INTO "workout_drafts" ("id", "name", "workout_id", "payload", "created_at", "updated_at")
SELECT gen_random_uuid(), 'Versión ' || (coalesce((SELECT max(r."number") FROM "workout_revisions" r WHERE r."workout_id" = w."id"), 0) + 1), w."id", w."draft", coalesce(w."draft_updated_at", now()), coalesce(w."draft_updated_at", now())
FROM "workouts" w WHERE w."draft" IS NOT NULL;--> statement-breakpoint
INSERT INTO "skill_drafts" ("id", "name", "skill_id", "payload", "created_at", "updated_at")
SELECT gen_random_uuid(), 'Versión ' || (coalesce((SELECT max(r."number") FROM "skill_revisions" r WHERE r."skill_id" = s."id"), 0) + 1), s."id", s."draft", coalesce(s."draft_updated_at", now()), coalesce(s."draft_updated_at", now())
FROM "skills" s WHERE s."draft" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "workouts" DROP COLUMN "draft";--> statement-breakpoint
ALTER TABLE "workouts" DROP COLUMN "draft_updated_at";--> statement-breakpoint
ALTER TABLE "programs" DROP COLUMN "draft";--> statement-breakpoint
ALTER TABLE "programs" DROP COLUMN "draft_updated_at";--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "draft";--> statement-breakpoint
ALTER TABLE "skills" DROP COLUMN "draft_updated_at";