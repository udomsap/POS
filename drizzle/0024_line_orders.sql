CREATE TABLE line_order_group (
 id integer PRIMARY KEY CHECK(id=1),
 group_id text NOT NULL
);
--> statement-breakpoint
CREATE TABLE line_order_outbox (
 id text PRIMARY KEY,
 group_id text NOT NULL,
 body text NOT NULL,
 due integer NOT NULL,
 first_attempt integer,
 status text NOT NULL DEFAULT 'pending'
);
--> statement-breakpoint
CREATE INDEX line_order_due ON line_order_outbox(status,due);
--> statement-breakpoint
CREATE TRIGGER line_order_created AFTER UPDATE OF channel ON sales
WHEN NEW.import_source='' AND NEW.voided=0 AND NEW.archived=0
BEGIN
 INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due)
 SELECT NEW.id,group_id,json_object('id',NEW.id,'channel',NEW.channel,'items',NEW.items,'total',NEW.total,'method',NEW.method,'cashier',NEW.cashier),NEW.created
 FROM line_order_group WHERE id=1;
END;
