CREATE TABLE `email_settings` (
 `id` integer PRIMARY KEY NOT NULL,
 `recipient` text DEFAULT '' NOT NULL,
 `sender` text DEFAULT '' NOT NULL,
 `enabled` integer DEFAULT 0 NOT NULL,
 `updated` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
INSERT INTO email_settings(id) VALUES(1);
--> statement-breakpoint
CREATE TABLE `email_outbox` (
 `id` text PRIMARY KEY NOT NULL,
 `sale_id` text,
 `kind` text NOT NULL,
 `recipient` text NOT NULL,
 `payload` text,
 `body` text,
 `created` integer NOT NULL,
 `status` text DEFAULT 'pending' NOT NULL,
 `attempts` integer DEFAULT 0 NOT NULL,
 `first_attempt` integer,
 `next_attempt` integer DEFAULT 0 NOT NULL,
 `lease_until` integer DEFAULT 0 NOT NULL,
 `lease_token` text,
 `provider_id` text,
 `accepted_at` integer,
 `last_error` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX email_sale_kind ON email_outbox(sale_id,kind);
--> statement-breakpoint
CREATE INDEX email_due ON email_outbox(status,next_attempt,lease_until);
--> statement-breakpoint
CREATE TRIGGER email_sale_created AFTER INSERT ON sales
WHEN (SELECT enabled FROM email_settings WHERE id=1)=1
BEGIN
 INSERT INTO email_outbox(id,sale_id,kind,recipient,payload,created)
 SELECT 'sale-'||NEW.id,NEW.id,'sale',recipient,
 json_object('sender',sender,'sale',json_object('id',NEW.id,'created',NEW.created,'cashier',NEW.cashier,'items',NEW.items,'discount',NEW.discount,'total',NEW.total,'method',NEW.method)),NEW.created
 FROM email_settings WHERE id=1;
END;
--> statement-breakpoint
CREATE TRIGGER email_sale_voided AFTER UPDATE OF voided ON sales
WHEN OLD.voided=0 AND NEW.voided=1 AND (SELECT enabled FROM email_settings WHERE id=1)=1
BEGIN
 INSERT INTO email_outbox(id,sale_id,kind,recipient,payload,created)
 SELECT 'void-'||NEW.id,NEW.id,'void',recipient,
 json_object('sender',sender,'sale',json_object('id',NEW.id,'created',NEW.created,'cashier',NEW.cashier,'items',NEW.items,'discount',NEW.discount,'total',NEW.total,'method',NEW.method,'void_by',NEW.void_by,'void_reason',NEW.void_reason)),CAST(strftime('%s','now') AS INTEGER)*1000
 FROM email_settings WHERE id=1;
END;
