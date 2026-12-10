ALTER TABLE `promotions` ADD `rules` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `promotions` ADD `reward_qty` integer DEFAULT 1 NOT NULL;