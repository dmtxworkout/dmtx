ALTER TABLE "workouts" ADD COLUMN "thumbnail_crop" jsonb;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "poster_crop" jsonb;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "thumbnail_crop" jsonb;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "poster_crop" jsonb;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "thumbnail_crop" jsonb;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "poster_crop" jsonb;