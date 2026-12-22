CREATE TABLE "performance_ad_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"ad_id" text NOT NULL,
	"day" text NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"spend" numeric(12, 4) NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"outbound_clicks" integer DEFAULT 0 NOT NULL,
	"landing_page_views" integer DEFAULT 0 NOT NULL,
	"add_to_carts" integer DEFAULT 0 NOT NULL,
	"purchases" integer DEFAULT 0 NOT NULL,
	"purchase_value" numeric(14, 4) DEFAULT '0' NOT NULL,
	"video_3s" integer DEFAULT 0 NOT NULL,
	"thruplays" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "performance_ads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"ad_id" text NOT NULL,
	"ad_name" text NOT NULL,
	"adset_id" text DEFAULT '' NOT NULL,
	"adset_name" text DEFAULT '' NOT NULL,
	"campaign_id" text DEFAULT '' NOT NULL,
	"campaign_name" text DEFAULT '' NOT NULL,
	"status" text,
	"ad_created_at" timestamp with time zone,
	"creative_key" text NOT NULL,
	"media_type" text DEFAULT 'other' NOT NULL,
	"thumbnail_url" text,
	"link" text,
	"url_tags" text,
	"title" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "performance_ad_days_uq" ON "performance_ad_days" USING btree ("brand_id","platform","ad_id","day","country");--> statement-breakpoint
CREATE INDEX "performance_ad_days_brand_day_idx" ON "performance_ad_days" USING btree ("brand_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "performance_ads_brand_platform_ad_uq" ON "performance_ads" USING btree ("brand_id","platform","ad_id");--> statement-breakpoint
CREATE INDEX "performance_ads_brand_creative_idx" ON "performance_ads" USING btree ("brand_id","creative_key");