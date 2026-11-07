ALTER TABLE "workouts" ADD COLUMN "poster_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN "featured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "poster_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "featured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "poster_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "featured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workouts" ADD CONSTRAINT "workouts_poster_asset_id_media_assets_id_fk" FOREIGN KEY ("poster_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_poster_asset_id_media_assets_id_fk" FOREIGN KEY ("poster_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skills" ADD CONSTRAINT "skills_poster_asset_id_media_assets_id_fk" FOREIGN KEY ("poster_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;