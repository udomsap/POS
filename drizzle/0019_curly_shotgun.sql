CREATE TABLE `maintenance_resets` (
	`id` text PRIMARY KEY NOT NULL,
	`created` integer NOT NULL,
	`payload` text NOT NULL,
	`state` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "reset_state" CHECK("maintenance_resets"."state" BETWEEN 0 AND 1)
);
--> statement-breakpoint
ALTER TABLE `moves` ADD `archived` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `archived` integer DEFAULT 0 NOT NULL;