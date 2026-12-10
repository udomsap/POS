import {db,current,allow,checkOrigin,json,errorResponse,fail,str,log} from '@/lib/server';
export const dynamic='force-dynamic';
export async function GET(){try{allow(await current(),['owner']);const rows=await db().batch<Record<string,any>>([
 db().prepare('SELECT COUNT(*) products,COALESCE(SUM(stock),0) units FROM products'),
 db().prepare('SELECT COUNT(*) sales FROM sales WHERE archived=0'),
 db().prepare('SELECT id,created,state FROM maintenance_resets ORDER BY created DESC LIMIT 1')
]);return json({...rows[0].results[0],...rows[1].results[0],backup:rows[2].results[0]||null});}catch(e){if(String(e).includes('reset_state'))return json({error:'มีข้อมูลใหม่หลังล้าง หรือสำเนานี้ถูกคืนค่าแล้ว จึงไม่คืนค่าทับข้อมูลปัจจุบัน'},409);return errorResponse(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);const user=await current();allow(user,['owner']);const b:any=await req.json();const id=str(b.id,80);if(!/^[a-zA-Z0-9-]+$/.test(id))fail('รหัสไม่ถูกต้อง');
 if(b.action==='reset'){
  if(b.confirm!=='ล้างประวัติและตั้งสต็อกเป็น 0')fail('กรุณายืนยันข้อความให้ตรงกัน');
  if(await db().prepare('SELECT id FROM maintenance_resets WHERE id=?').bind(id).first())return json({ok:true,id});
  await db().batch<Record<string,any>>([
   db().prepare(`INSERT INTO maintenance_resets(id,created,payload,state) SELECT ?,?,json_object('products',json((SELECT json_group_array(json_object('id',id,'stock',stock,'version',version)) FROM products)),'sales',json((SELECT json_group_array(id) FROM sales WHERE archived=0)),'moves',json((SELECT json_group_array(id) FROM moves WHERE archived=0)),'emails',json((SELECT json_group_array(json_object('id',id,'status',status)) FROM email_outbox WHERE sale_id IN(SELECT id FROM sales WHERE archived=0)))),1`).bind(id,Date.now()),
   db().prepare("UPDATE email_outbox SET status='cancelled' WHERE status='pending' AND sale_id IN(SELECT id FROM sales WHERE archived=0)"),
   db().prepare('UPDATE sales SET archived=1 WHERE archived=0'),
   db().prepare('UPDATE moves SET archived=1 WHERE archived=0'),
   db().prepare('UPDATE products SET stock=0,version=version+1'),
   log(user.displayName,'เริ่มข้อมูลขายและสต็อกใหม่','สำเนากู้คืน '+id+' · คงสินค้า สมาชิก แต้ม และโปรโมชั่น')
  ]);return json({ok:true,id});
 }
 if(b.action==='restore'){
  const saved=await db().prepare('SELECT state FROM maintenance_resets WHERE id=?').bind(id).first<{state:number}>();if(!saved)fail('ไม่พบสำเนา',404);if(saved!.state===0)return json({ok:true});
  await db().batch<Record<string,any>>([
   // CHECK aborts the entire transaction if work has resumed or another restore wins.
   db().prepare(`UPDATE maintenance_resets SET state=CASE WHEN NOT EXISTS(SELECT 1 FROM sales WHERE archived=0) AND NOT EXISTS(SELECT 1 FROM moves WHERE archived=0) AND (SELECT COUNT(*) FROM products)=json_array_length(payload,'$.products') AND NOT EXISTS(SELECT 1 FROM json_each(payload,'$.products') old LEFT JOIN products p ON p.id=json_extract(old.value,'$.id') WHERE p.id IS NULL OR p.stock<>0 OR p.version<>json_extract(old.value,'$.version')+1) THEN state-1 ELSE -1 END WHERE id=?`).bind(id),
   db().prepare("UPDATE products SET stock=(SELECT json_extract(value,'$.stock') FROM maintenance_resets,json_each(payload,'$.products') WHERE maintenance_resets.id=? AND json_extract(value,'$.id')=products.id),version=version+1").bind(id),
   db().prepare("UPDATE sales SET archived=0 WHERE id IN(SELECT value FROM maintenance_resets,json_each(payload,'$.sales') WHERE maintenance_resets.id=?)").bind(id),
   db().prepare("UPDATE moves SET archived=0 WHERE id IN(SELECT value FROM maintenance_resets,json_each(payload,'$.moves') WHERE maintenance_resets.id=?)").bind(id),
   db().prepare("UPDATE email_outbox SET status=(SELECT json_extract(value,'$.status') FROM maintenance_resets,json_each(payload,'$.emails') WHERE maintenance_resets.id=? AND json_extract(value,'$.id')=email_outbox.id) WHERE status='cancelled' AND id IN(SELECT json_extract(value,'$.id') FROM maintenance_resets,json_each(payload,'$.emails') WHERE maintenance_resets.id=?)").bind(id,id),
   log(user.displayName,'คืนค่าก่อนล้างข้อมูล',id)
  ]);return json({ok:true});
 }
 fail('ไม่พบคำสั่ง');
 }catch(e){if(String(e).includes('reset_state'))return json({error:'มีข้อมูลใหม่หลังล้าง หรือสำเนานี้ถูกคืนค่าแล้ว จึงไม่คืนค่าทับข้อมูลปัจจุบัน'},409);return errorResponse(e);}}
