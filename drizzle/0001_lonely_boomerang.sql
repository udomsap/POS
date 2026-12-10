CREATE UNIQUE INDEX `one_pending_per_cashier` ON `sales` (`user_id`) WHERE "sales"."voided" = 0 AND "sales"."slip" IS NULL;--> statement-breakpoint
CREATE INDEX `sales_created` ON `sales` (`created`);