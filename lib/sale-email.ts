// Kept independent of request identity so background delivery uses server-owned settings.
import {gmailRelayReady,sendGmailRelay,type GmailRelayEnv} from './gmail-relay';
export type EmailEnv=GmailRelayEnv&{DB?:D1Database;RESEND_API_KEY?:string};
export function emailReady(env:EmailEnv,provider='resend'){return provider==='gmail'?gmailRelayReady(env):provider==='resend'&&!!env.RESEND_API_KEY;}
export function saleMessage(s:any,kind:string){
 const money=(n:number)=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(n/100);
 const time=new Date(s.created).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
 if(kind==='shipped'){
  const subject=`Wannabun — จัดส่งแล้ว | ${s.bill_no||s.id}`;
  const shippedAt=new Date(s.shipped_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
  const text=[subject,`เวลาจัดส่ง: ${shippedAt}`,`เลขพัสดุ: ${s.tracking||'ยังไม่ได้ระบุ'}`,...JSON.parse(s.items).map((item:any)=>`${item.name} × ${item.qty}`),`ยอดสุทธิ: ${money(s.total)}`].join('\n');
  return {subject,text};
 }
 const cancelled=kind==='void';
 const subject=`Wannabun — ${cancelled?'ยกเลิกบิล':'บันทึกขาย'} ${money(s.total)} | ${s.id}`;
 const methods:Record<string,string>={cash:'เงินสด',transfer:'โอน / พร้อมเพย์',card:'บัตร'};
 const text=[subject,`เวลาขาย: ${time}`,`พนักงานขาย: ${s.cashier}`,...JSON.parse(s.items).map((i:any)=>`${i.name} × ${i.qty} — ${money(i.qty*i.price)}`),`ส่วนลด: ${money(s.discount)}`,`ยอดสุทธิ: ${money(s.total)}`,`วิธีชำระที่พนักงานระบุ: ${methods[s.method]||s.method}`,cancelled?`ผู้ยกเลิก: ${s.void_by}\nเหตุผล: ${s.void_reason}`:'สถานะ: พนักงานยืนยันการขายแล้ว',s.method==='transfer'?'การบันทึกขายหรือแนบสลิปยังไม่ใช่การยืนยันเงินเข้าบัญชีอัตโนมัติ':'ข้อมูลนี้เป็นการบันทึกของพนักงาน ระบบยังไม่ได้ตรวจสอบการรับเงินจริงอัตโนมัติ'].join('\n');
 return {subject,text};
}
export async function drainSaleEmails(env:EmailEnv,send:typeof fetch=fetch,now=Date.now(),testId?:string){
 const db=env.DB;if(!db||(!emailReady(env)&&!emailReady(env,'gmail')))return;
 const settings=await db.prepare('SELECT enabled FROM email_settings WHERE id=1').first<{enabled:number}>();if(!settings?.enabled&&!testId)return;
 const rows=await db.prepare("SELECT * FROM email_outbox WHERE status IN ('pending','sending') AND next_attempt<=? AND lease_until<=? AND (? IS NULL OR id=?) AND (?=1 OR kind='test') AND ((provider='resend' AND ?=1) OR (provider='gmail' AND ?=1)) ORDER BY created LIMIT 5").bind(now,now,testId||null,testId||null,settings?.enabled?1:0,emailReady(env)?1:0,emailReady(env,'gmail')?1:0).all<any>();
 for(const row of rows.results){
  // Resend retains idempotency keys for 24h. Stop before expiry if a prior outcome
  // is uncertain, instead of risking delivery of a second copy.
  if(row.first_attempt&&now-row.first_attempt>=23*3600000){await db.prepare("UPDATE email_outbox SET status='review',last_error='ผลส่งเดิมไม่แน่นอน กรุณาตรวจสอบกับผู้ให้บริการก่อนส่งใหม่' WHERE id=? AND status IN ('pending','sending') AND lease_until<=?").bind(row.id,now).run();continue;}
  const lease=crypto.randomUUID();
  const claimed=await db.prepare("UPDATE email_outbox SET status='sending',lease_token=?,lease_until=?,attempts=attempts+1,first_attempt=COALESCE(first_attempt,?) WHERE id=? AND status IN ('pending','sending') AND next_attempt<=? AND lease_until<=? RETURNING *").bind(lease,now+60000,now,row.id,now,now).first<any>();if(!claimed)continue;
  let retry=true,error='เชื่อมต่อบริการอีเมลไม่สำเร็จ';
  try{
   if(!claimed.body){const payload=JSON.parse(claimed.payload);claimed.body=JSON.stringify({from:payload.sender,to:[claimed.recipient],reply_to:payload.replyTo||claimed.recipient,...saleMessage(payload.sale,claimed.kind)});await db.prepare('UPDATE email_outbox SET body=? WHERE id=? AND lease_token=?').bind(claimed.body,claimed.id,lease).run();}
   if(claimed.provider==='gmail'){
    const outcome=await sendGmailRelay(env,`wannabun/${claimed.id}`,claimed.body,send);
    if(outcome.accepted){await db.prepare("UPDATE email_outbox SET status='accepted',provider_id=?,accepted_at=?,lease_until=0,last_error='' WHERE id=? AND lease_token=?").bind(outcome.id,Date.now(),row.id,lease).run();continue;}
    if(outcome.review){await db.prepare("UPDATE email_outbox SET status='review',lease_until=0,last_error=? WHERE id=? AND lease_token=?").bind(outcome.error,row.id,lease).run();continue;}
    if(outcome.quota){await db.prepare("UPDATE email_outbox SET status='pending',first_attempt=NULL,next_attempt=?,lease_until=0,last_error=? WHERE id=? AND lease_token=?").bind(Date.now()+86400000,outcome.error,row.id,lease).run();continue;}
    retry=!!outcome.retry;error=outcome.error||error;
   }else{
   const response=await send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`wannabun/${claimed.id}`},body:claimed.body,signal:AbortSignal.timeout(10000)});
   const result:any=await response.json().catch(()=>null);
   if(response.ok&&typeof result?.id==='string'){
    await db.prepare("UPDATE email_outbox SET status='accepted',provider_id=?,accepted_at=?,lease_until=0,last_error='' WHERE id=? AND lease_token=?").bind(result.id,Date.now(),row.id,lease).run();continue;
   }
   retry=response.status===429||response.status>=500||response.status===409;
   error=`บริการส่งอีเมลตอบกลับ ${response.status}${retry?' จะลองใหม่':' กรุณาตรวจการตั้งค่าบริการ'}`;
   }
  }catch{/* Do not log provider responses or credentials. Retry the identical stored body/key. */}
  const delay=Math.min(3600000,30000*2**Math.min(claimed.attempts-1,7));
  await db.prepare('UPDATE email_outbox SET status=?,next_attempt=?,lease_until=0,last_error=? WHERE id=? AND lease_token=?').bind(retry?'pending':'failed',Date.now()+delay,error,row.id,lease).run();
 }
}
