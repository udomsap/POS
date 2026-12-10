CREATE INDEX sales_bill_month_sequence ON sales(substr(bill_no,1,7), CAST(substr(bill_no,11) AS INTEGER) DESC);
--> statement-breakpoint
DROP TRIGGER sales_bill_no_assign;
--> statement-breakpoint
CREATE TRIGGER sales_bill_no_assign AFTER INSERT ON sales WHEN NEW.bill_no IS NULL
BEGIN
 UPDATE sales SET bill_no='WB-'||substr(strftime('%Y%m%d',NEW.created/1000,'unixepoch','+7 hours'),3)||'-'||
 printf('%03d',COALESCE((SELECT MAX(CAST(substr(bill_no,11) AS INTEGER)) FROM sales
 WHERE substr(bill_no,1,7)='WB-'||substr(strftime('%Y%m',NEW.created/1000,'unixepoch','+7 hours'),3) AND id<>NEW.id),0)+1)
 WHERE id=NEW.id;
END;
