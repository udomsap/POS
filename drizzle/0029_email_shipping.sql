CREATE TRIGGER email_sale_shipped AFTER UPDATE OF shipped_at ON sales
WHEN OLD.shipped_at IS NULL AND NEW.shipped_at IS NOT NULL
 AND NEW.channel='online' AND NEW.import_source='' AND NEW.voided=0 AND NEW.archived=0
 AND (SELECT enabled FROM email_settings WHERE id=1)=1
BEGIN
 INSERT OR IGNORE INTO email_outbox(id,sale_id,kind,recipient,provider,payload,created)
 SELECT 'shipped-'||NEW.id,NEW.id,'shipped',recipient,provider,
  json_object('sender',sender,'replyTo',COALESCE(NULLIF(reply_to,''),recipient),
   'sale',json_object('id',NEW.id,'bill_no',NEW.bill_no,'created',NEW.created,'shipped_at',NEW.shipped_at,'tracking',NEW.tracking,'cashier',NEW.cashier,'items',NEW.items,'total',NEW.total)),
  NEW.shipped_at
 FROM email_settings WHERE id=1;
END;
