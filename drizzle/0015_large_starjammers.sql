ALTER TABLE `loyalty_settings` ADD `redemption_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `loyalty_settings` ADD `discount_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `loyalty_settings` ADD `reward_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `loyalty_settings` ADD `same_sale_enabled` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `loyalty_settings` ADD `discount_value` integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE `sales` ADD `loyalty_version` integer;
--> statement-breakpoint
DROP TRIGGER IF EXISTS sale_points_available;
--> statement-breakpoint
CREATE TRIGGER sale_points_available BEFORE INSERT ON sales
WHEN NEW.points_spent>0 AND NOT EXISTS(
 SELECT 1 FROM customers c,loyalty_settings l WHERE c.id=NEW.customer_id AND c.active=1 AND l.id=1
 AND l.redemption_enabled=1 AND c.points+CASE WHEN l.same_sale_enabled=1 THEN NEW.points_earned ELSE 0 END>=NEW.points_spent
) BEGIN SELECT RAISE(ABORT,'POINTS_INSUFFICIENT'); END;
--> statement-breakpoint
CREATE TRIGGER sale_loyalty_version BEFORE INSERT ON sales
WHEN NEW.loyalty_version IS NOT NULL AND NEW.loyalty_version<>(SELECT version FROM loyalty_settings WHERE id=1)
BEGIN SELECT RAISE(ABORT,'LOYALTY_CHANGED'); END;
