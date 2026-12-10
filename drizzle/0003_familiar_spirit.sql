ALTER TABLE `auth_accounts` ADD `username` text;--> statement-breakpoint
CREATE UNIQUE INDEX `auth_accounts_username_unique` ON `auth_accounts` (`username`);