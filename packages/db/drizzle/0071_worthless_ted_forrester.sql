ALTER TABLE "workouts" ADD COLUMN "listed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD COLUMN "program_day_id" uuid;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD CONSTRAINT "workout_logs_program_day_id_program_days_id_fk" FOREIGN KEY ("program_day_id") REFERENCES "public"."program_days"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "workouts" SET "listed" = false WHERE "owner_program_id" IS NOT NULL OR "owner_skill_id" IS NOT NULL;
