CREATE TABLE "program_enrollments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"program_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"start_position" integer DEFAULT 0 NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "trailer_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "start_any_day" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "program_enrollments_running_idx" ON "program_enrollments" USING btree ("user_id") WHERE "program_enrollments"."ended_at" is null;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_trailer_asset_id_media_assets_id_fk" FOREIGN KEY ("trailer_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;