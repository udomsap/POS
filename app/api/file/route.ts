import {directOrderHistory,queueOrderChange} from '@/lib/order-approvals';
import {canEditDocument} from '@/lib/document-permissions';
import {imageType} from '@/lib/image-validation';
import {discardUnreferenced,uploadedKey} from '@/lib/file-lifecycle';
import {current,allow,db,bucket,checkOrigin,fail,str,uuid,json,errorResponse,log,requirePermission} from '@/lib/server';
import {can,canApproveOrders} from '@/lib/permissions';
import {compactBytes} from '@/lib/stored-file';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{const u=await current();const params=new URL(req.url).searchParams;const customSale=params.get('customSale');const approvalId=params.get('approvalSlip');
 if(approvalId){const request=await db().prepare("SELECT requester_id,after_json FROM order_change_requests WHERE id=? AND kind='slip'").bind(str(approvalId,80)).first<any>();if(!request||(!canApproveOrders(u)&&request.requester_id!==u.userId))fail('คุณไม่มีสิทธิ์ดูไฟล์คำขอนี้',403);const key=JSON.parse(request.after_json).slip;const file=await bucket().get(key);if(!file)fail('ไม่พบไฟล์',404);return new Response(file!.customMetadata?.wannabunCodec==='gzip'?file!.body.pipeThrough(new DecompressionStream('gzip')):file!.body,{headers:{'Content-Type':file!.httpMetadata?.contentType||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
 if(customSale){
  const own=!can(u,'sales.view')&&!can(u,'slips.all');
  if(own&&!can(u,'slips.own'))fail('คุณไม่มีสิทธิ์ดูไฟล์บิลนี้',403);
  const record=await db().prepare('SELECT items FROM sales WHERE id=?'+(own?' AND user_id=?':'')).bind(str(customSale,80),...(own?[u.userId]:[])).first<{items:string}>();
  const pdfKey=record&&JSON.parse(record.items).find((item:any)=>typeof item.custom_pdf==='string'&&/^custom-pdf\/[a-f0-9-]+\.pdf$/.test(item.custom_pdf))?.custom_pdf;
  if(!pdfKey)fail('ไม่พบไฟล์',404);
  const pdf=await bucket().get(pdfKey);
  if(!pdf)fail('ไม่พบไฟล์',404);
  return new Response(pdf!.body,{headers:{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="custom-design.pdf"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 const key=params.get('key');if(!key||!/^uploads\/[a-f0-9-]+\.(jpg|png|webp)$/.test(key))fail('ไม่พบไฟล์',404);const sale=await db().prepare('SELECT user_id FROM sales WHERE slip=?').bind(key).first<{user_id:string}>();if(sale){if(!can(u,'slips.all')&&!(sale.user_id===u.userId&&can(u,'slips.own')))fail('คุณไม่มีสิทธิ์ดูสลิปนี้',403);}else{const p=await db().prepare('SELECT id FROM products WHERE image=?').bind('/api/file?key='+encodeURIComponent(key!)).first();if(!p)fail('ไม่พบไฟล์',404);if(!can(u,'products.view')){
 const receipt=params.get('receipt'),own=!can(u,'sales.view')&&!can(u,'slips.all');
 if(!receipt||(own&&!can(u,'slips.own')))fail('คุณไม่มีสิทธิ์ดูรูปสินค้า',403);
 const line=await db().prepare("SELECT 1 FROM sales s, json_each(s.items) i WHERE s.id=?"+(own?" AND s.user_id=?":"")+" AND json_extract(i.value,'$.id')=? LIMIT 1").bind(str(receipt,80),...(own?[u.userId]:[]),p!.id).first();
 if(!line)fail('ไม่พบไฟล์',404);
 }}const file=await bucket().get(key!);if(!file)fail('ไม่พบไฟล์',404);return new Response(file!.customMetadata?.wannabunCodec==='gzip'?file!.body.pipeThrough(new DecompressionStream('gzip')):file!.body,{headers:{'Content-Type':file!.httpMetadata?.contentType||'application/octet-stream','Cache-Control':sale?'private, no-store':'private, max-age=300', 'ETag':file!.httpEtag,'X-Content-Type-Options':'nosniff'}});}catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);const u=await current();if(Number(req.headers.get('content-length')||0)>6000000)fail('ไฟล์ใหญ่เกิน 5 MB');const form=await req.formData();const kind=str(form.get('kind'));const id=str(form.get('id'));const file=form.get('file');if(!(file instanceof File)||file.size>5*1024*1024||file.size<12)fail('กรุณาเลือกภาพ JPG, PNG หรือ WebP ไม่เกิน 5 MB');
 if(kind==='product')requirePermission(u,'products.manage');else if(kind!=='slip')fail('ประเภทไฟล์ไม่ถูกต้อง');
 const target=await db().prepare(kind==='slip'?'SELECT * FROM sales WHERE id=?':'SELECT * FROM products WHERE id=?').bind(id).first<any>();if(!target)fail('ไม่พบรายการ',404);if(kind==='slip'&&!can(u,'slips.all')&&!(target.user_id===u.userId&&can(u,'slips.own')))fail('คุณไม่มีสิทธิ์แนบสลิปบิลนี้',403);
 if(kind==='slip'&&(target.voided||target.archived))fail('บิลนี้ถูกยกเลิกหรือเก็บถาวรแล้ว',409);
 const replacingSlip=kind==='slip'&&(!!target.slip||!!(target.document_locks&16));
 if(replacingSlip&&!canEditDocument(u,target,'slips.replace'))fail('คุณไม่มีสิทธิ์เปลี่ยนสลิปเดิมของบิลนี้',403);
 const pendingReplacement=replacingSlip&&!canApproveOrders(u);if(pendingReplacement)str(form.get('reason'),300);
 const bytes=new Uint8Array(await (file as File).arrayBuffer());let ext='';try{ext=imageType(bytes);}catch(e:any){fail(e.message);}
 const compact=await compactBytes(bytes);const key='uploads/'+uuid()+'.'+ext;await bucket().put(key,compact.bytes,{httpMetadata:{contentType:'image/'+(ext==='jpg'?'jpeg':ext)},customMetadata:compact.compressed?{wannabunCodec:'gzip',originalBytes:String(bytes.length)}:{}});
 if(pendingReplacement){try{return json(await queueOrderChange(u,target,'slip',{slip:key},form.get('reason')));}catch(e){await bucket().delete(key);throw e;}}
 if(kind==='slip'){try{const result=await db().batch([db().prepare('UPDATE sales SET slip=?,document_locks=document_locks | 16 WHERE id=? AND slip IS ? AND voided=0 AND archived=0').bind(key,id,target.slip),directOrderHistory(u,target,'slip',{slip:key},form.get('reason')),db().prepare('INSERT INTO audit(id,created,actor,action,detail) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sales WHERE id=? AND slip=?)').bind(uuid(),Date.now(),u.displayName,'แนบสลิป',id,id,key)]);if(!result[0].meta.changes)fail('สลิปเปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);}catch(e){await bucket().delete(key);throw e;}try{await discardUnreferenced(uploadedKey(target.slip));}catch{}return json({ok:true,key});}
 try{await db().batch([db().prepare(kind==='slip'?'UPDATE sales SET slip=? WHERE id=?':'UPDATE products SET image=?,version=version+1 WHERE id=?').bind(kind==='slip'?key:'/api/file?key='+encodeURIComponent(key),id),log(u.displayName,kind==='slip'?'แนบสลิป':'เปลี่ยนรูปสินค้า',id)]);}catch(e){await bucket().delete(key);throw e;}try{await discardUnreferenced(uploadedKey(kind==='slip'?target.slip:target.image));}catch(e){console.error('Old upload cleanup deferred',e);}return json({ok:true,key});
 }catch(e){return errorResponse(e);}}
