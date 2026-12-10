CREATE TRIGGER line_order_shipped AFTER UPDATE OF shipped_at ON sales
WHEN OLD.shipped_at IS NULL AND NEW.shipped_at IS NOT NULL
 AND NEW.channel='online' AND NEW.import_source='' AND NEW.voided=0 AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT 'shipped:'||NEW.id,group_id,
  json_object('id',NEW.id,'kind','shipped','tracking',NEW.tracking,'shippedAt',NEW.shipped_at),
  NEW.shipped_at
 FROM line_order_group WHERE id=1;
END;
