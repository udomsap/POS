import {itemEditStatements} from './order-item-edit';
import {db,fail,str,uuid,log} from './server';
import {isAdministrator,can,canApproveOrders} from './permissions';
export {shippingNeedsApproval} from './document-permissions';
export type ApprovalKind='order-items'|'shipping'|'shipping-address'|'shipping-tracking'|'shipping-status'|'slip'|'order-details'|'void'|'production';
const snapshotFields=['order_revision','paid_amount','total','subtotal','discount','loyalty_snapshot','document_locks','shipping_address','tracking','shipped_at','shipping_version','slip','production_printed_at','production_printed_by','customer_name','channel','voided','archived','items','stock_applied','customer_id','points_earned','points_spent'] as const;
function fieldsFor(kind?:string):readonly string[]{return kind==='order-details'?['customer_name','voided','archived']:kind==='shipping-address'?['shipping_address','channel','voided','archived']:kind==='shipping-tracking'?['tracking','shipped_at','channel','voided','archived']:kind==='shipping-status'?['shipped_at','tracking','channel','voided','archived']:snapshotFields;}
export function orderSnapshot(s:any,kind?:string){return Object.fromEntries(fieldsFor(kind).map(k=>[k,s[k]??null]));}
export function canAccessOrder(u:any,s:any){return isAdministrator(u)||canApproveOrders(u)||can(u,'sales.view')||can(u,'slips.all')||(u.userId===s.user_id&&can(u,'slips.own'));}
export async function queueOrderChange(u:any,s:any,kind:ApprovalKind,after:any,reason:unknown){
 if(!canAccessOrder(u,s))fail('คุณไม่มีสิทธิ์เข้าถึงบิลนี้',403);if(s.voided||s.archived)fail('บิลนี้ถูกยกเลิกหรือเก็บถาวรแล้ว',409);
 const why=str(reason,300),before=JSON.stringify(orderSnapshot(s,kind)),next=JSON.stringify(after),id=uuid();
 const existing=await db().prepare("SELECT id,requester_id,after_json FROM order_change_requests WHERE sale_id=? AND kind=? AND status='pending'").bind(s.id,kind).first<any>();
 if(existing){if(existing.requester_id!==u.userId||existing.after_json!==next)fail('มีคำขอส่วนนี้รออนุมัติอยู่แล้ว กรุณารอผลหรือยกเลิกคำขอเดิมก่อน',409);return {ok:true,pendingApproval:true,requestId:existing.id};}
 await db().batch([db().prepare("INSERT INTO order_change_requests(id,sale_id,kind,requester_id,requester_name,before_json,after_json,reason,created) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,s.id,kind,u.userId,u.displayName,before,next,why,Date.now()),log(u.displayName,'ขออนุมัติแก้ไข',s.id+' · '+kind+' · '+why)]);
 return {ok:true,pendingApproval:true,requestId:id};
}
export function voidOrderStatements(s:any,reason:string,actor:string){
 const statements=[db().prepare('UPDATE sales SET voided=CASE WHEN archived=0 THEN voided+1 ELSE -1 END,void_reason=?,void_by=? WHERE id=?').bind(reason,actor,s.id)];
 for(const it of (s.stock_applied===0?[]:JSON.parse(s.items))){statements.push(db().prepare('UPDATE products SET stock=stock+?,version=version+1 WHERE id=?').bind(it.qty,it.id));statements.push(db().prepare("INSERT INTO moves (id,created,product_id,name,type,qty,after,ref,actor) SELECT ?,?,id,name,'void',?,stock,?,? FROM products WHERE id=?").bind(uuid(),Date.now(),it.qty,s.id,actor,it.id));}
 if(s.customer_id){const delta=s.points_spent-s.points_earned;statements.push(db().prepare('UPDATE customers SET points=points+?,version=version+1,updated=? WHERE id=?').bind(delta,Date.now(),s.customer_id));if(delta)statements.push(db().prepare('INSERT INTO points_ledger(id,customer_id,sale_id,created,delta,kind) VALUES(?,?,?,?,?,?)').bind(uuid(),s.customer_id,s.id,Date.now(),delta,'void'));}
 statements.push(log(actor,'ยกเลิกบิล',s.id+' : '+reason));return statements;
}
export async function decideOrderChange(u:any,id:string,approve:boolean,note:string){
 if(!canApproveOrders(u))fail('เฉพาะผู้มีสิทธิ์อนุมัติ (Manager / Owner) เท่านั้นที่อนุมัติได้',403);
 const request=await db().prepare('SELECT * FROM order_change_requests WHERE id=?').bind(id).first<any>();if(!request)fail('ไม่พบคำขอ',404);if(request.status!=='pending')fail('คำขอนี้ได้รับการพิจารณาแล้ว',409);
 if(!approve){const result=await db().prepare("UPDATE order_change_requests SET status='rejected',decision_by=?,decision_at=?,decision_note=? WHERE id=? AND status='pending'").bind(u.displayName,Date.now(),note,id).run();if(!result.meta.changes)fail('คำขอเปลี่ยนไปแล้ว',409);await log(u.displayName,'ปฏิเสธแก้ไข',request.sale_id+' · '+id+' · '+note).run();return {ok:true};}
 const sale=await db().prepare('SELECT * FROM sales WHERE id=?').bind(request.sale_id).first<any>();const before=JSON.parse(request.before_json),next=JSON.parse(request.after_json);
 if(!sale||sale.voided||sale.archived||Object.keys(before).some(k=>!snapshotFields.includes(k as any)||(sale[k]??null)!==before[k]))fail('ข้อมูลบิลเปลี่ยนไปแล้ว กรุณาปฏิเสธคำขอนี้และให้ผู้ขอส่งใหม่',409);
 // The CHECK guard aborts the entire atomic batch if another decision or order write won the race.
 const guard=db().prepare("UPDATE order_change_requests SET status=CASE WHEN status='pending' AND EXISTS(SELECT 1 FROM sales WHERE id=? AND "+Object.keys(before).map(k=>k+' IS ?').join(' AND ')+") THEN 'applying' ELSE 'conflict' END WHERE id=?").bind(sale.id,...Object.keys(before).map(k=>before[k]),id);
 const statements=[guard];
 if(request.kind==='order-items')statements.push(...await itemEditStatements(sale,next,u.displayName,id));
 else if(request.kind==='shipping-address')statements.push(db().prepare('UPDATE sales SET shipping_address=?,document_locks=document_locks | 1,shipping_version=shipping_version+1 WHERE id=?').bind(next.address,sale.id));
 else if(request.kind==='shipping-tracking')statements.push(db().prepare('UPDATE sales SET tracking=?,shipped_at=?,document_locks=document_locks | ?,shipping_version=shipping_version+1 WHERE id=?').bind(next.tracking,next.tracking?(sale.shipped_at||Date.now()):sale.shipped_at,next.tracking?6:2,sale.id));
 else if(request.kind==='shipping-status')statements.push(db().prepare('UPDATE sales SET shipped_at=?,document_locks=document_locks | 4,shipping_version=shipping_version+1 WHERE id=?').bind(next.shipped?(sale.shipped_at||Date.now()):null,sale.id));
 else if(request.kind==='shipping')statements.push(db().prepare('UPDATE sales SET document_locks=document_locks | ?,shipping_address=?,tracking=?,shipped_at=?,shipping_version=shipping_version+1 WHERE id=?').bind((sale.shipping_address||next.address?1:0)|(sale.tracking||next.tracking?2:0)|(sale.shipped_at||next.shipped?4:0),next.address,next.tracking,next.shipped?(sale.shipped_at||Date.now()):null,sale.id));
 else if(request.kind==='slip')statements.push(db().prepare('UPDATE sales SET slip=?,document_locks=document_locks | 16 WHERE id=?').bind(next.slip,sale.id));
 else if(request.kind==='order-details')statements.push(db().prepare('UPDATE sales SET customer_name=? WHERE id=?').bind(next.customerName,sale.id));
 else if(request.kind==='production')statements.push(db().prepare('UPDATE sales SET production_printed_at=?,production_printed_by=?,document_locks=document_locks | 8 WHERE id=?').bind(next.printed?Date.now():null,next.printed?u.displayName:null,sale.id));
 else if(request.kind==='void')statements.push(...voidOrderStatements(sale,next.reason,u.displayName));
 else fail('ประเภทคำขอไม่ถูกต้อง');
 statements.push(db().prepare("UPDATE order_change_requests SET status='approved',decision_by=?,decision_at=?,decision_note=? WHERE id=? AND status='applying'").bind(u.displayName,Date.now(),note,id),log(u.displayName,'อนุมัติแก้ไข',sale.id+' · '+id+' · '+request.kind));
 try{await db().batch(statements);}catch(e){if(String(e).includes('order_change_status'))fail('คำขอหรือข้อมูลบิลเปลี่ยนจากเครื่องอื่น กรุณารีเฟรช',409);throw e;}return {ok:true};
}

export function directOrderHistory(u:any,sale:any,kind:ApprovalKind,after:any,reason:unknown){const id=uuid(),why=typeof reason==='string'&&reason.trim()?reason.trim().slice(0,300):'บันทึกโดย Admin / Owner';return db().prepare("INSERT INTO order_change_requests(id,sale_id,kind,requester_id,requester_name,before_json,after_json,reason,status,created,decision_by,decision_at,decision_note) SELECT ?,?,?,?,?,?,?,?,'approved',?,?,?,'บันทึกโดยตรงตามสิทธิ์' WHERE changes()>0").bind(id,sale.id,kind,u.userId,u.displayName,JSON.stringify(orderSnapshot(sale,kind)),JSON.stringify(after),why,Date.now(),u.displayName,Date.now());}
