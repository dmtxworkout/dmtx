CREATE TABLE "welcome_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"screen" jsonb NOT NULL,
	"image_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_fonts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"family" text NOT NULL,
	"weight" integer NOT NULL,
	"italic" boolean NOT NULL,
	"file_name" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"format" text NOT NULL,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "brand_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"brand" jsonb NOT NULL,
	"logo_asset_id" uuid,
	"logo_dark_asset_id" uuid,
	"mark_asset_id" uuid,
	"mark_dark_asset_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "welcome_settings" ADD CONSTRAINT "welcome_settings_image_asset_id_media_assets_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_settings" ADD CONSTRAINT "brand_settings_logo_asset_id_media_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_settings" ADD CONSTRAINT "brand_settings_logo_dark_asset_id_media_assets_id_fk" FOREIGN KEY ("logo_dark_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_settings" ADD CONSTRAINT "brand_settings_mark_asset_id_media_assets_id_fk" FOREIGN KEY ("mark_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "brand_settings" ADD CONSTRAINT "brand_settings_mark_dark_asset_id_media_assets_id_fk" FOREIGN KEY ("mark_dark_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brand_fonts_face" ON "brand_fonts" USING btree ("family","weight","italic");