ALTER TABLE `sales` ADD `channel` text DEFAULT 'store' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `shipping_address` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `tracking` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `shipped_at` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `shipping_version` integer DEFAULT 0 NOT NULL;