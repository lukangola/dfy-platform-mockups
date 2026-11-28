ALTER TABLE "performance_client_configs" ADD COLUMN "other_fallback_margin" numeric(5, 4);--> statement-breakpoint
ALTER TABLE "performance_order_lines" ADD COLUMN "unit_cost" numeric(12, 4);--> statement-breakpoint
ALTER TABLE "performance_orders" ADD COLUMN "refunded_net" numeric(12, 2) DEFAULT '0' NOT NULL;