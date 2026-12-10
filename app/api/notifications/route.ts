import {env} from 'cloudflare:workers';
import {db,current,allow,json,checkOrigin,fail,str,log,errorResponse} from '@/lib/server';
import {emailReady,drainSaleEmails} from '@/lib/sale-email';
export const dynamic='force-dynamic';
export async function GET(){try{const user=await current();allow(user,['owner']);
 const [settingsResult,rows,lineGroup]=await db().batch([db().prepare('SELECT * FROM email_settings WHERE id=1'),db().prepare('SELECT id,sale_id,kind,recipient,status,created,attempts,accepted_at,last_error FROM email_outbox ORDER BY created DESC LIMIT 100'),db().prepare('SELECT group_id FROM line_order_group WHERE id=1')]);const settings=settingsResult.results[0]||null;
 return json({settings,ready:emailReady(env,(settings as any)?.provider||'resend'),providers:{resend:emailReady(env),gmail:emailReady(env,'gmail')},rows:rows.results,lineReady:!!env.LINE_CHANNEL_ACCESS_TOKEN&&!!(lineGroup.results[0] as any)?.group_id});
}catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{checkOrigin(req);const user=await current();allow(user,['owner']);if(!req.headers.get('content-type')?.includes('application/json'))fail('JSON required');const raw=await req.text();if(raw.length>4000)fail('ข้อมูลมากเกินไป');const b=JSON.parse(raw);
 if(b.action==='save'){
  const provider=b.provider||'resend';if(!['gmail','resend'].includes(provider))fail('วิธีส่งอีเมลไม่ถูกต้อง');
  const recipient=typeof b.recipient==='string'?b.recipient.trim():'',replyTo=typeof b.replyTo==='string'?b.replyTo.trim():recipient,sender=provider==='gmail'?recipient:typeof b.sender==='string'?b.sender.trim():'';
  const valid=(s:string)=>s.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
  if((recipient&&!valid(recipient))||(replyTo&&!valid(replyTo))||(sender&&!valid(sender)))fail('อีเมลไม่ถูกต้อง');
  if(typeof b.enabled!=='boolean')fail('สถานะไม่ถูกต้อง');
  if(b.enabled&&(!recipient||!replyTo||!sender||!emailReady(env,provider)))fail('กรุณาระบุอีเมลผู้รับ คำตอบกลับ ผู้ส่ง และเชื่อมบริการส่งอีเมลก่อนเปิดใช้');
  await db().batch([db().prepare('UPDATE email_settings SET recipient=?,reply_to=?,sender=?,provider=?,enabled=?,updated=? WHERE id=1').bind(recipient,replyTo,sender,provider,b.enabled?1:0,Date.now()),log(user.displayName,'ตั้งค่าอีเมลแจ้งขาย',b.enabled?'เปิดใช้งาน':'ปิดใช้งาน')]);return json({ok:true});
 }
 if(b.action==='retry'){
  const id=str(b.id,160),row=await db().prepare('SELECT * FROM email_outbox WHERE id=?').bind(id).first<any>();if(!row)fail('ไม่พบรายการ',404);
  if(!['pending','failed'].includes(row.status))fail('รายการนี้ส่งแล้ว กำลังส่ง หรือจำเป็นต้องตรวจสอบผลเดิมก่อน');
  if(row.first_attempt&&Date.now()-row.first_attempt>=23*3600000)fail('กรุณาตรวจสอบผลส่งกับผู้ให้บริการก่อน ไม่สามารถส่งซ้ำอัตโนมัติ');
  await db().batch([db().prepare("UPDATE email_outbox SET status='pending',next_attempt=0 WHERE id=? AND status IN ('pending','failed')").bind(id),log(user.displayName,'ลองส่งอีเมลเดิม',id)]);
  await drainSaleEmails(env);return json({ok:true});
 }
 if(b.action==='test'){
  const s=await db().prepare('SELECT * FROM email_settings WHERE id=1').first<any>();if(!emailReady(env,s.provider)||!s.recipient||!s.sender)fail('กรุณาบันทึกผู้รับ ผู้ส่ง และเชื่อมบริการส่งอีเมลก่อน');
  const id=str(b.id,80);if(!/^[a-zA-Z0-9-]+$/.test(id))fail('รหัสไม่ถูกต้อง');
  const recent=await db().prepare("SELECT id FROM email_outbox WHERE kind='test' AND created>? AND id<>?").bind(Date.now()-60000,id).first();if(recent)fail('กรุณารอหนึ่งนาทีก่อนทดสอบอีกครั้ง',429);
  await db().prepare("INSERT OR IGNORE INTO email_outbox(id,sale_id,kind,recipient,provider,body,created) VALUES(?,NULL,'test',?,?,?,?)").bind(id,s.recipient,s.provider,JSON.stringify({from:s.sender,to:[s.recipient],reply_to:s.reply_to||s.recipient,subject:'Wannabun — ทดสอบแจ้งเตือน',text:'เชื่อมต่อการส่งอีเมลจาก Wannabun แล้ว นี่คือข้อความทดสอบ ไม่มีการสร้างบิลหรือตัดสต็อก'}),Date.now()).run();await drainSaleEmails(env,fetch,Date.now(),id);return json({ok:true});
 }
 fail('คำสั่งไม่ถูกต้อง');
}catch(e){return errorResponse(e);}}
