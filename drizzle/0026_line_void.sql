CREATE TRIGGER line_order_voided AFTER UPDATE OF voided ON sales
WHEN OLD.voided=0 AND NEW.voided=1 AND NEW.import_source='' AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT 'void:'||NEW.id,group_id,
  json_object('id',NEW.id,'kind','void','total',NEW.total,'voidBy',NEW.void_by,'voidReason',NEW.void_reason),
  CAST(strftime('%s','now') AS INTEGER)*1000
 FROM line_order_group WHERE id=1;
END;
