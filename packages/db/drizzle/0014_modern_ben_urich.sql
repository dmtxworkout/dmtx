ALTER TABLE "welcome_settings" DROP CONSTRAINT "welcome_settings_image_asset_id_media_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "brand_settings" DROP CONSTRAINT "brand_settings_mark_asset_id_media_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "brand_settings" DROP CONSTRAINT "brand_settings_mark_dark_asset_id_media_assets_id_fk";
--> statement-breakpoint
ALTER TABLE "welcome_settings" DROP COLUMN "image_asset_id";--> statement-breakpoint
ALTER TABLE "brand_settings" DROP COLUMN "mark_asset_id";--> statement-breakpoint
ALTER TABLE "brand_settings" DROP COLUMN "mark_dark_asset_id";