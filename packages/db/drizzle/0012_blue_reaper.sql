ALTER TABLE "workout_logs" DROP CONSTRAINT "workout_logs_program_day_id_program_days_id_fk";
--> statement-breakpoint
ALTER TABLE "workout_logs" DROP COLUMN "program_day_removed";