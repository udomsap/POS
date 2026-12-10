import {current,allow,checkOrigin,db,json,errorResponse,fail,str,int,log} from '@/lib/server';
import {digest} from '@/lib/passwords';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{allow(await current(),['owner']);const source=new URL(req.url).searchParams.get('source')||'Order Wannabun2026 (2).xlsx / Order';const r=await db().batch<Record<string,any>>([
 db().prepare("SELECT COUNT(*) bills,COALESCE(SUM(total),0) recordedAmount,COALESCE(SUM(CASE WHEN amount_unknown=0 THEN total ELSE 0 END),0) knownTotal,COALESCE(SUM(amount_unknown),0) unknownBills,MIN(created) firstDate,MAX(created) lastDate FROM sales WHERE import_source=? AND archived=0").bind(source),
 db().prepare("SELECT COUNT(*) lines,COALESCE(SUM(CAST(json_extract(value,'$.qty') AS INTEGER)),0) quantity FROM sales,json_each(sales.items) WHERE import_source=? AND archived=0").bind(source),
 db().prepare('SELECT COUNT(*) products,COALESCE(SUM(stock),0) stock FROM products'),
 db().prepare('SELECT COALESCE(SUM(points),0) points FROM customers')
 ]);return json({...r[0].results[0],...r[1].results[0],...r[2].results[0],...r[3].results[0]});}catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);const user=await current();allow(user,['owner']);const raw=await req.text();if(raw.length>500000)fail('ข้อมูลมากเกินไป');const b=JSON.parse(raw),source=str(b.source,200),fileHash=str(b.fileHash,64);if(!/^[a-f0-9]{64}$/.test(fileHash))fail('ชุดนำเข้าไม่ถูกต้อง');
 if(b.action==='archive-import'){
  const r=await db().batch<Record<string,any>>([
   db().prepare("UPDATE sales SET archived=1 WHERE import_source=? AND json_extract(import_data,'$.fileHash')=? AND stock_applied=0 AND points_earned=0 AND points_spent=0 AND archived=0").bind(source,fileHash),
   db().prepare("UPDATE customers SET active=0,version=version+1 WHERE id LIKE 'legacy-%' AND points=0 AND id IN(SELECT customer_id FROM sales WHERE import_source=? AND json_extract(import_data,'$.fileHash')=?) AND NOT EXISTS(SELECT 1 FROM sales WHERE sales.customer_id=customers.id AND sales.archived=0)").bind(source,fileHash),
   log(user.displayName,'เก็บชุดนำเข้าเดิมเป็นสำเนา',source)
  ]);return json({ok:true,archived:r[0].meta.changes});
 }
 if(!Array.isArray(b.orders)||!b.orders.length||b.orders.length>10)fail('ชุดนำเข้าไม่ถูกต้อง');
 const results=[];
 for(const o of b.orders){
  const id=str(o.id,80);if(!/^IMP-[a-f0-9]{32}$/.test(id))fail('รหัสออเดอร์ไม่ถูกต้อง');
  const fingerprint=await digest(JSON.stringify(o)+fileHash),existing=await db().prepare('SELECT import_data,import_source FROM sales WHERE id=?').bind(id).first<any>();
  if(existing){if(existing.import_source!==source||JSON.parse(existing.import_data).fingerprint!==fingerprint)fail('ออเดอร์เดิมมีข้อมูลต่างกัน กรุณาตรวจสอบ '+id,409);results.push({id,skipped:true});continue;}
  const date=str(o.date,10),created=Date.parse(date+'T00:00:00+07:00');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(created)||new Date(created+7*3600000).toISOString().slice(0,10)!==date||created>Date.now())fail('วันที่ไม่ถูกต้อง');
  const name=str(o.customerName,160),address=str(o.shippingAddress,1000),tracking=typeof o.tracking==='string'?o.tracking.trim():'';if(tracking&&!/^[A-Za-z0-9-]{5,100}$/.test(tracking))fail('เลข Tracking ไม่ถูกต้อง');
  if(!Array.isArray(o.items)||!o.items.length||o.items.length>100)fail('รายการสินค้าไม่ถูกต้อง');
  const items=[];let total=0,unknown=0;
  for(const line of o.items){const itemName=str(line.name,200),qty=int(line.qty,1,10000),sourceRow=int(line.sourceRow,1,100000),amount=line.lineTotal===null?null:int(line.lineTotal,0,100000000);let product:any=null;
   if(line.productId){product=await db().prepare('SELECT id,name,barcode,category,subcategory,size FROM products WHERE id=?').bind(str(line.productId)).first<any>();if(!product||product.name.replace(/\s/g,'').toLowerCase()!==itemName.replace(/\s/g,'').toLowerCase())fail('ชื่อสินค้าไม่ตรงกับรายการที่จับคู่');}
   const pid=product?.id||'legacy-'+(await digest(itemName)).slice(0,24);if(amount===null)unknown=1;else total+=amount;
   items.push({id:pid,name:itemName,barcode:product?.barcode||'',category:product?.category||line.category||'ข้อมูลย้อนหลัง',subcategory:product?.subcategory||'',size:product?.size||'',price:amount===null?0:amount/qty,qty,cost:null,line_total:amount,price_known:amount!==null,source_row:sourceRow,historical:true});
  }
  int(total,0,100000000);const rawContact=str(o.sourceContact,3000),customerId='legacy-'+(await digest((rawContact+(name==='ไม่ระบุ'?'|'+(o.lineName||''):'')).replace(/\s/g,'').toLowerCase())).slice(0,32);
  const found=name!=='ไม่ระบุ'&&address!=='ไม่ระบุ'?await db().prepare('SELECT id FROM customers WHERE active=1 AND name=? AND address=? LIMIT 1').bind(name,address).first<any>():null;
  const cid=found?.id||customerId,meta=JSON.stringify({...o,fingerprint,fileHash,source});
  await db().batch<Record<string,any>>([
   db().prepare("INSERT INTO customers(id,name,phone,notes,address,points,created,updated) VALUES(?,?,'',?,?,0,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,address=excluded.address,active=1,updated=excluded.updated,version=customers.version+1").bind(cid,name,'นำเข้าจาก '+source,address,created,Date.now()),
   db().prepare("INSERT OR IGNORE INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,customer_id,customer_name,channel,shipping_address,tracking,import_source,import_data,amount_unknown,stock_applied,points_earned,points_spent) VALUES(?,?,?,?,?,?,0,?,'historical',NULL,0,?,?,'online',?,?,?,?,?,0,0,0)").bind(id,created,user.userId,'นำเข้าจาก Order',JSON.stringify(items),total,total,cid,name,address,tracking,source,meta,unknown),
   log(user.displayName,'นำเข้าประวัติย้อนหลัง',id+' · '+source)
  ]);results.push({id,skipped:false});
 }
 return json({ok:true,results});
 }catch(e){return errorResponse(e);}}
