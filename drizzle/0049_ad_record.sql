ALTER TABLE "performance_creative_tags" ADD COLUMN "record" jsonb;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "record_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "record_basis" text;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "record_cost_usd" real;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "record_tries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "mapped" jsonb;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "mapped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "performance_creative_tags" ADD COLUMN "checked_by" uuid;