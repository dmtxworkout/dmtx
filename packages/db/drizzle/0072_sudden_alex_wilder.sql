ALTER TABLE "programs" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "draft_updated_at" timestamp with time zone;