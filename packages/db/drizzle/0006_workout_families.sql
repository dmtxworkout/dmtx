ALTER TABLE "workouts" ADD COLUMN "family_id" uuid;--> statement-breakpoint
CREATE INDEX "workouts_family_idx" ON "workouts" USING btree ("family_id");