ALTER TABLE "program_days" ADD COLUMN "week" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing programs keep their weeks of seven.
UPDATE "program_days" SET "week" = "position" / 7;
