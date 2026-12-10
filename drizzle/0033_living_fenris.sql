ALTER TABLE `sales` ADD `order_revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `paid_amount` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `loyalty_snapshot` text;