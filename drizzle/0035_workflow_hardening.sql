DROP INDEX IF EXISTS `order_change_one_pending`;
--> statement-breakpoint
CREATE UNIQUE INDEX `order_change_one_pending` ON `order_change_requests` (`sale_id`, `kind`) WHERE `status`='pending';
