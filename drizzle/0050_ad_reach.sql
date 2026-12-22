CREATE TABLE "performance_ad_reach" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"account_id" text NOT NULL,
	"ad_id" text NOT NULL,
	"day" text NOT NULL,
	"spend" numeric(12, 4) NOT NULL,
	"impressions" integer NOT NULL,
	"reach" integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "performance_ad_reach_uq" ON "performance_ad_reach" USING btree ("brand_id","platform","ad_id","day");--> statement-breakpoint
CREATE INDEX "performance_ad_reach_brand_day_idx" ON "performance_ad_reach" USING btree ("brand_id","day");