ALTER TABLE `email_outbox` ADD `provider` text DEFAULT 'resend' NOT NULL;--> statement-breakpoint
ALTER TABLE `email_settings` ADD `provider` text DEFAULT 'resend' NOT NULL;
--> statement-breakpoint
DROP TRIGGER IF EXISTS email_sale_created;
--> statement-breakpoint
CREATE TRIGGER email_sale_created AFTER INSERT ON sales
WHEN (SELECT enabled FROM email_settings WHERE id=1)=1
BEGIN
 INSERT INTO email_outbox(id,sale_id,kind,recipient,provider,payload,created)
 SELECT 'sale-'||NEW.id,NEW.id,'sale',recipient,provider,
 json_object('sender',sender,'replyTo',COALESCE(NULLIF(reply_to,''),recipient),'sale',json_object('id',NEW.id,'created',NEW.created,'cashier',NEW.cashier,'items',NEW.items,'discount',NEW.discount,'total',NEW.total,'method',NEW.method)),NEW.created
 FROM email_settings WHERE id=1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS email_sale_voided;
--> statement-breakpoint
CREATE TRIGGER email_sale_voided AFTER UPDATE OF voided ON sales
WHEN OLD.voided=0 AND NEW.voided=1 AND (SELECT enabled FROM email_settings WHERE id=1)=1
BEGIN
 INSERT INTO email_outbox(id,sale_id,kind,recipient,provider,payload,created)
 SELECT 'void-'||NEW.id,NEW.id,'void',recipient,provider,
 json_object('sender',sender,'replyTo',COALESCE(NULLIF(reply_to,''),recipient),'sale',json_object('id',NEW.id,'created',NEW.created,'cashier',NEW.cashier,'items',NEW.items,'discount',NEW.discount,'total',NEW.total,'method',NEW.method,'void_by',NEW.void_by,'void_reason',NEW.void_reason)),CAST(strftime('%s','now') AS INTEGER)*1000
 FROM email_settings WHERE id=1;
END;
