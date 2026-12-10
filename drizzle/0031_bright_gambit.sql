CREATE TABLE `order_change_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`kind` text NOT NULL,
	`requester_id` text NOT NULL,
	`requester_name` text NOT NULL,
	`before_json` text NOT NULL,
	`after_json` text NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created` integer NOT NULL,
	`decision_by` text,
	`decision_at` integer,
	`decision_note` text DEFAULT '' NOT NULL,
	CONSTRAINT "order_change_status" CHECK("order_change_requests"."status" IN ('pending','applying','approved','rejected'))
);
--> statement-breakpoint
CREATE INDEX `order_change_pending` ON `order_change_requests` (`status`,`created`);--> statement-breakpoint
CREATE INDEX `order_change_requester` ON `order_change_requests` (`requester_id`,`created`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_change_one_pending` ON `order_change_requests` (`sale_id`,`kind`,`requester_id`) WHERE "order_change_requests"."status"='pending';