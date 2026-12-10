ALTER TABLE `loyalty_settings` ADD `discount_points` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `promotions` ADD `deleted` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `redemption_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `redemption_kind` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `redemption_discount` integer DEFAULT 0 NOT NULL;