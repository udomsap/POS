ALTER TABLE sales ADD COLUMN bill_no TEXT;
--> statement-breakpoint
WITH ranked AS (
 SELECT id, strftime('%Y%m',created/1000,'unixepoch','+7 hours') AS month,
 row_number() OVER (PARTITION BY strftime('%Y%m',created/1000,'unixepoch','+7 hours') ORDER BY created,id) AS seq
 FROM sales
)
UPDATE sales SET bill_no='WB-'||substr(strftime('%Y%m%d',created/1000,'unixepoch','+7 hours'),3)||'-'||printf('%03d',(SELECT seq FROM ranked WHERE ranked.id=sales.id));
--> statement-breakpoint
CREATE UNIQUE INDEX sales_bill_no_unique ON sales(bill_no);
--> statement-breakpoint
CREATE TRIGGER sales_bill_no_assign AFTER INSERT ON sales WHEN NEW.bill_no IS NULL
BEGIN
 UPDATE sales SET bill_no='WB-'||substr(strftime('%Y%m%d',NEW.created/1000,'unixepoch','+7 hours'),3)||'-'||
 printf('%03d',COALESCE((SELECT MAX(CAST(substr(bill_no,11) AS INTEGER)) FROM sales
 WHERE bill_no LIKE 'WB-'||substr(strftime('%Y%m',NEW.created/1000,'unixepoch','+7 hours'),3)||'%' AND id<>NEW.id),0)+1)
 WHERE id=NEW.id;
END;

