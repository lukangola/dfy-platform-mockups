ALTER TABLE "performance_client_configs" ADD COLUMN "subscription_markers_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "performance_order_lines" ADD COLUMN "plan_interval_days" integer;--> statement-breakpoint
ALTER TABLE "performance_orders" ADD COLUMN "subscription_kind" text;--> statement-breakpoint
ALTER TABLE "performance_orders" ADD COLUMN "plan_interval_days" integer;