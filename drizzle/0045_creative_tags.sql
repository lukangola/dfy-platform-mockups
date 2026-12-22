CREATE TABLE "performance_creative_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"brand_id" uuid NOT NULL,
	"creative_key" text NOT NULL,
	"code" text,
	"transcript" text,
	"hook_line" text,
	"transcribed_at" timestamp with time zone,
	"media_note" text,
	"ai" jsonb,
	"ai_at" timestamp with time zone,
	"manual" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "performance_client_configs" ADD COLUMN "creative_taxonomy" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "performance_creative_tags_brand_key_uq" ON "performance_creative_tags" USING btree ("brand_id","creative_key");--> statement-breakpoint
CREATE UNIQUE INDEX "performance_creative_tags_brand_code_uq" ON "performance_creative_tags" USING btree ("brand_id","code");