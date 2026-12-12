ALTER TABLE "workout_blocks" ADD COLUMN "segment_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_blocks" ADD COLUMN "segment_label" text;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD COLUMN "segment_index" integer;--> statement-breakpoint
ALTER TABLE "workout_logs" ADD COLUMN "segment_label" text;