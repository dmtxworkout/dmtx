ALTER TABLE "workouts" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "draft_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "draft_updated_at" timestamp with time zone;