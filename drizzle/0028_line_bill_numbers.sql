DROP TRIGGER IF EXISTS line_order_created;
--> statement-breakpoint
CREATE TRIGGER line_order_created AFTER UPDATE OF channel ON sales
WHEN NEW.import_source='' AND NEW.voided=0 AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT NEW.id,group_id,json_object('id',NEW.id,'billNo',NEW.bill_no,'channel',NEW.channel,'items',NEW.items,'total',NEW.total,'method',NEW.method,'cashier',NEW.cashier),NEW.created
 FROM line_order_group WHERE id=1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS line_order_shipped;
--> statement-breakpoint
CREATE TRIGGER line_order_shipped AFTER UPDATE OF shipped_at ON sales
WHEN OLD.shipped_at IS NULL AND NEW.shipped_at IS NOT NULL
 AND NEW.channel='online' AND NEW.import_source='' AND NEW.voided=0 AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT 'shipped:'||NEW.id,group_id,
  json_object('id',NEW.id,'billNo',NEW.bill_no,'kind','shipped','tracking',NEW.tracking,'shippedAt',NEW.shipped_at),
  NEW.shipped_at
 FROM line_order_group WHERE id=1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS line_order_voided;
--> statement-breakpoint
CREATE TRIGGER line_order_voided AFTER UPDATE OF voided ON sales
WHEN OLD.voided=0 AND NEW.voided=1 AND NEW.import_source='' AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT 'void:'||NEW.id,group_id,
  json_object('id',NEW.id,'billNo',NEW.bill_no,'kind','void','total',NEW.total,'voidBy',NEW.void_by,'voidReason',NEW.void_reason),
  CAST(strftime('%s','now') AS INTEGER)*1000
 FROM line_order_group WHERE id=1;
END;
--> statement-breakpoint
