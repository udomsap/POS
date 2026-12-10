CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`points` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `customers_name` ON `customers` (`name`);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_phone` ON `customers` (`phone`) WHERE "customers"."phone" <> '' AND "customers"."active"=1;
--> statement-breakpoint
CREATE TABLE `loyalty_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT 0 NOT NULL,
	`spend` integer DEFAULT 10000 NOT NULL,
	`points` integer DEFAULT 1 NOT NULL,
	`version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `points_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`sale_id` text NOT NULL,
	`created` integer NOT NULL,
	`delta` integer NOT NULL,
	`kind` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `points_sale_kind` ON `points_ledger` (`sale_id`,`kind`);
--> statement-breakpoint
CREATE INDEX `points_customer` ON `points_ledger` (`customer_id`,`created`);
--> statement-breakpoint
CREATE TABLE `promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`value` integer NOT NULL,
	`product_id` text,
	`minimum` integer DEFAULT 0 NOT NULL,
	`points_cost` integer DEFAULT 0 NOT NULL,
	`starts` integer,
	`ends` integer,
	`active` integer DEFAULT 1 NOT NULL,
	`version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `sales` ADD `customer_id` text;
--> statement-breakpoint
ALTER TABLE `sales` ADD `customer_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sales` ADD `promotion_id` text;
--> statement-breakpoint
ALTER TABLE `sales` ADD `promotion_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `sales` ADD `points_earned` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `sales` ADD `points_spent` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE INDEX `sales_customer` ON `sales` (`customer_id`,`created`);
--> statement-breakpoint
CREATE INDEX `sales_promotion` ON `sales` (`promotion_id`);
--> statement-breakpoint
INSERT INTO loyalty_settings(id) VALUES (1);
--> statement-breakpoint
CREATE TRIGGER sale_points_available BEFORE INSERT ON sales WHEN NEW.points_spent>0 AND NOT EXISTS(SELECT 1 FROM customers WHERE id=NEW.customer_id AND active=1 AND points>=NEW.points_spent) BEGIN SELECT RAISE(ABORT,'POINTS_INSUFFICIENT'); END;
