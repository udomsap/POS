type LineEnv={
 DB?:D1Database;
 LINE_CHANNEL_SECRET?:string;
 LINE_CHANNEL_ACCESS_TOKEN?:string;
 LINE_PAIRING_CODE?:string;
};

export async function receiveLineWebhook(request:Request,env:LineEnv,send:typeof fetch=fetch){
 if(request.method!=='POST')return new Response(null,{status:405});
 if(!env.LINE_CHANNEL_SECRET||!env.DB)return new Response(null,{status:503});
 const signature=request.headers.get('x-line-signature');
 if(!signature||!/^[A-Za-z0-9+/]{43}=$/.test(signature))return new Response(null,{status:401});
 const body=await request.arrayBuffer();
 if(body.byteLength>256000)return new Response(null,{status:413});
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.LINE_CHANNEL_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 const verified=await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),body);
 if(!verified)return new Response(null,{status:401});
 const token=env.LINE_CHANNEL_ACCESS_TOKEN;
 if(!token)return new Response(null,{status:200});
 const code=env.LINE_PAIRING_CODE;
 const payload=JSON.parse(new TextDecoder().decode(body));
 for(const event of payload.events??[]){
  const group=event.source?.groupId;
  if(event.source?.type!=='group'||!/^C[a-f0-9]{32}$/i.test(group)||event.type!=='message'||event.message?.type!=='text')continue;
  const command=event.message.text?.trim();
  if(code&&/^[A-Za-z0-9_-]{16,80}$/.test(code)&&command==='เชื่อม POS '+code){
   await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due) SELECT 'pairing-test',?,'{}',? WHERE NOT EXISTS(SELECT 1 FROM line_order_group WHERE id=1)").bind(group,Date.now()),
    env.DB.prepare('INSERT OR IGNORE INTO line_order_group(id,group_id) VALUES(1,?)').bind(group),
   ]);
   continue;
  }
  const summary=/^(สรุปยอดขาย|สรุปจัดส่ง(?:แล้ว)?)(?:\s+([\s\S]+))?$/.exec(command??'');
  if(!summary)continue;
  if(typeof event.replyToken!=='string'||!event.replyToken)continue;
  const linkedGroup=await env.DB.prepare('SELECT 1 FROM line_order_group WHERE id=1 AND group_id=?').bind(group).first();
  if(!linkedGroup)continue;
  const input=/^(.*?)(?:\s*หน้า\s+(\d{1,7}))?$/.exec(summary[2]??'');
  const dates=input?.[1].trim();
  const page=Number(input?.[2]??1);
  const range=lineSummaryRange(dates);
  const report=range&&page>0
   ?await lineSummary(env.DB,summary[1],range,page,dates)
   :{texts:['ระบุวันที่เป็น วัน/เดือน/ปี เช่น '+summary[1]+' 25/11/2569 หรือ '+summary[1]+' 01/11/2569 ถึง 25/11/2569 และใช้ หน้า 2 เพื่อดูรายการหน้าถัดไป'],nextCommand:undefined};
  const messages=report.texts.map((text,index)=>({
   type:'text',
   text,
   ...(report.nextCommand&&index===report.texts.length-1?{
    quickReply:{items:[{type:'action',action:{
     type:'message',label:'ดูหน้าถัดไป',text:report.nextCommand,
    }}]},
   }:{}),
  }));
  try{
   const response=await send('https://api.line.me/v2/bot/message/reply',{
    method:'POST',signal:AbortSignal.timeout(5000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({replyToken:event.replyToken,messages}),
   });
   if(!response.ok)console.error('LINE summary reply failed',response.status);
  }catch{console.error('LINE summary reply failed');}
 }
 return new Response(null,{status:200});
}

const day=86400000;
const bangkokOffset=7*3600000;

function lineSummaryRange(input?:string){
 if(!input){
  const start=Math.floor((Date.now()+bangkokOffset)/day)*day-bangkokOffset;
  return {start,end:start+day};
 }
 const match=/^(\d{1,2}\/\d{1,2}\/\d{4})(?:\s*ถึง\s*(\d{1,2}\/\d{1,2}\/\d{4}))?$/.exec(input);
 if(!match)return;
 const parseDate=(value:string)=>{
  const [date,month,inputYear]=value.split('/').map(Number);
  const year=inputYear>=2400?inputYear-543:inputYear;
  const utc=new Date(Date.UTC(year,month-1,date));
  if(year!==utc.getUTCFullYear()||month!==utc.getUTCMonth()+1||date!==utc.getUTCDate())return;
  return utc.getTime()-bangkokOffset;
 };
 const start=parseDate(match[1]);
 const last=parseDate(match[2]??match[1]);
 if(start===undefined||last===undefined||last<start)return;
 return {start,end:last+day};
}

type ReportBill={
 channel:string;
 bill_number:string;
 items?:string;
 total?:number;
 amount_unknown?:number;
 customer_name?:string;
 tracking?:string;
};

function shortLine(value:string,max:number){
 const line=value.replace(/\s+/g,' ').trim();
 if(line.length<=max)return line;
 return line.slice(0,max-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
}

async function lineSummary(db:D1Database,command:string,{start,end}:{start:number;end:number},page:number,dates?:string):Promise<{texts:string[];nextCommand?:string}>{
 const sales=command==='สรุปยอดขาย';
 const format=new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeZone:'Asia/Bangkok'});
 const date=end-start===day?format.format(start):format.format(start)+' ถึง '+format.format(end-day);
 const dateColumn=sales?'created':'shipped_at';
 const filter=`archived=0 AND voided=0 AND ${dateColumn}>=? AND ${dateColumn}<?`;
 const pageSize=10;
 const [totals,details]=await db.batch([
  db.prepare(`
  SELECT channel,COUNT(*) AS bills,
   COALESCE(SUM(CASE WHEN amount_unknown=0 THEN total ELSE 0 END),0) AS total,
   SUM(CASE WHEN amount_unknown=1 THEN 1 ELSE 0 END) AS incomplete
  FROM sales
  WHERE ${filter}
  GROUP BY channel
  `).bind(start,end),
  db.prepare(`
   SELECT channel,COALESCE(NULLIF(bill_no,''),id) AS bill_number,
    ${sales?'items,total,amount_unknown':'customer_name,tracking'}
   FROM sales WHERE ${filter}
   ORDER BY CASE channel WHEN 'online' THEN 0 ELSE 1 END,${dateColumn},id
   LIMIT ? OFFSET ?
  `).bind(start,end,pageSize,(page-1)*pageSize),
 ]);
 const results=totals.results as {channel:string;bills:number;total:number;incomplete:number}[];
 const rows=details.results as ReportBill[];
 const money=new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'});
 const total=results.reduce((sum,row)=>sum+row.total,0);
 const bills=results.reduce((sum,row)=>sum+row.bills,0);
 const pages=Math.max(1,Math.ceil(bills/pageSize));
 const [year,month,dateOfMonth]=new Date(start+bangkokOffset).toISOString().slice(0,10).split('-');
 const commandWithDates=command+' '+(dates||dateOfMonth+'/'+month+'/'+(Number(year)+543));
 if(page>pages)return {texts:['รายงานมี '+pages+' หน้า พิมพ์ '+commandWithDates+' หน้า '+pages]};
 const lines=[(sales?'สรุปยอดขาย':'สรุปจัดส่งแล้ว')+' · '+date+'\nหน้า '+page+'/'+pages];
 for(const [channel,label] of [['online','ออนไลน์'],['store','หน้าร้าน']]){
  const row=results.find(record=>record.channel===channel);
  lines.push(label);
  for(const bill of rows.filter(record=>record.channel===channel)){
   const number=shortLine(bill.bill_number,100);
   if(sales){
    let products='';
    try{
     const items=JSON.parse(bill.items??'[]') as {name:string;qty:number}[];
     products=items.map(item=>item.name+' × '+item.qty).join(', ');
    }catch{/* Historical bills can have no readable item snapshot. */}
    const itemText=shortLine(products,1200);
    const overflow=products.replace(/\s+/g,' ').trim().length>1200?' (ดูสินค้าทั้งหมดใน POS)':'';
    lines.push(number+' · '+(bill.amount_unknown?'ยอดไม่ครบ':money.format((bill.total??0)/100))+'\n'+(itemText||'ไม่มีรายละเอียดสินค้า')+overflow);
   }else{
    lines.push(number+' · ลูกค้า '+(shortLine(bill.customer_name??'',160)||'ไม่ระบุ')+'\nTracking '+(shortLine(bill.tracking??'',160)||'ไม่ระบุ'));
   }
  }
  lines.push('รวม'+label+'ทั้งช่วง '+(row?.bills??0)+' บิล'+(sales?' · '+money.format((row?.total??0)/100):''));
 }
 const incomplete=results.reduce((sum,row)=>sum+row.incomplete,0);
 lines.push('รวมทั้งหมด '+bills+' บิล'+(sales?' · '+money.format(total/100):''));
 if(sales&&incomplete)lines.push('ยอดเงินไม่รวมบิลที่ราคาไม่ครบ '+incomplete+' บิล');
 const nextCommand=page<pages?commandWithDates+' หน้า '+(page+1):undefined;
 if(nextCommand)lines.push('กดดูหน้าถัดไป หรือพิมพ์ '+nextCommand);
 const messages:string[]=[];
 let bubble='';
 for(const line of lines){
  if(bubble.length+line.length+2>5000){
   messages.push(bubble);
   bubble='';
  }
  bubble+=(bubble?'\n\n':'')+line;
 }
 messages.push(bubble);
 return {texts:messages,nextCommand};
}

function orderText(body:string){
 const order=JSON.parse(body);
 if(!order.id)return 'Wannabun POS เชื่อมกลุ่มแจ้งออเดอร์แล้ว (ข้อความทดสอบ)';
 const billNumber=order.billNo||order.id;
 if(order.kind==='shipped'){
  const time=new Date(order.shippedAt).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
  const customerName=shortLine(String(order.customerName??''),160)||'ไม่ระบุ';
  return [order.test?'🧪 ทดสอบแจ้งจัดส่ง · Wannabun':'📦 จัดส่งแล้ว · Wannabun','เลขบิล '+billNumber,'ลูกค้า '+customerName,'เวลาจัดส่ง '+time,'เลขพัสดุ '+(order.tracking||'ยังไม่ได้ระบุ')].join('\n');
 }
 const money=new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'});
 if(order.kind==='void'){
  return ['❌ ยกเลิกบิล · Wannabun','เลขบิล '+billNumber,'ยอดสุทธิ '+money.format(order.total/100),'ผู้ยกเลิก '+(order.voidBy||'ไม่ระบุ'),'เหตุผล '+(order.voidReason||'ไม่ระบุ')].join('\n');
 }
 const methods:Record<string,string>={cash:'เงินสด',transfer:'โอน / พร้อมเพย์',card:'บัตร'};
 const heading=['🛍️ มีออเดอร์ใหม่ · Wannabun',billNumber+' · '+(order.channel==='online'?'ขายออนไลน์':'ขายหน้าร้าน'),'ยอดสุทธิ '+money.format(order.total/100)+' · '+(methods[order.method]||order.method),'พนักงาน '+order.cashier];
 const items=JSON.parse(order.items).map((item:{name:string;qty:number})=>item.name+' × '+item.qty);
 const message=[...heading,'',...items].join('\n');
 return message.length<=4900?message:message.slice(0,4800)+'\n… ดูรายการทั้งหมดในประวัติการขาย';
}

export async function sendLineOrderTest(env:LineEnv,id:string,send:typeof fetch=fetch){
 const {DB:db,LINE_CHANNEL_ACCESS_TOKEN:token}=env;
 if(!db||!token)return {status:'unavailable' as const};
 const group=await db.prepare('SELECT group_id FROM line_order_group WHERE id=1').first<{group_id:string}>();
 if(!group)return {status:'not-linked' as const};
 const now=Date.now();
 const existing=await db.prepare('SELECT status FROM line_order_outbox WHERE id=?').bind(id).first<{status:string}>();
 if(existing)return {status:existing.status as 'accepted'|'failed'|'review'|'sending'};
 const recent=await db.prepare("SELECT id FROM line_order_outbox WHERE id LIKE 'line-test-%' AND first_attempt>? LIMIT 1").bind(now-60000).first<{id:string}>();
 if(recent)return {status:'rate-limited' as const};
 const body=JSON.stringify({id,billNo:'TEST-LINE',kind:'shipped',customerName:'ลูกค้าทดสอบ',tracking:'TEST123456',shippedAt:now,test:true});
 const insert=await db.prepare("INSERT OR IGNORE INTO line_order_outbox(id,group_id,body,due,first_attempt,status) VALUES(?,?,?,?,?,'sending')").bind(id,group.group_id,body,now+60000,now).run();
 if(!insert.meta.changes){
  const row=await db.prepare('SELECT status FROM line_order_outbox WHERE id=?').bind(id).first<{status:string}>();
  return {status:(row?.status||'sending') as 'accepted'|'failed'|'review'|'sending'};
 }
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('wannabun-line:'+id)));
 digest[6]=(digest[6]&15)|64;
 digest[8]=(digest[8]&63)|128;
 const hex=Array.from(digest.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
 const retryKey=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 let status:'accepted'|'failed'|'review'='review';
 try{
  const response=await send('https://api.line.me/v2/bot/message/push',{
   method:'POST',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Line-Retry-Key':retryKey},
   body:JSON.stringify({to:group.group_id,messages:[{type:'text',text:orderText(body)}]}),
  });
  if(response.ok||(response.status===409&&response.headers.has('x-line-accepted-request-id')))status='accepted';
  else if(response.status===400)status='failed';
 }catch{}
 await db.prepare('UPDATE line_order_outbox SET status=? WHERE id=? AND status=?').bind(status,id,'sending').run();
 return {status};
}

export async function drainLineOrders(env:LineEnv,send:typeof fetch=fetch){
 const {DB:db,LINE_CHANNEL_ACCESS_TOKEN:token}=env;
 if(!db||!token)return;
 const now=Date.now();
 // Older outbox entries for cancellations and shipments do not carry the sales channel.
 await db.prepare(`
  UPDATE line_order_outbox SET status='skipped'
  WHERE status='pending' AND due<=? AND id<>'pairing-test'
   AND COALESCE((
    SELECT channel FROM sales WHERE sales.id=json_extract(line_order_outbox.body,'$.id')
   ),'')<>'online'
 `).bind(now).run();
 const {results}=await db.prepare("SELECT id FROM line_order_outbox WHERE status='pending' AND due<=? ORDER BY due LIMIT 5").bind(now).all<{id:string}>();
 for(const {id} of results){
  const job=await db.prepare("UPDATE line_order_outbox SET due=?,first_attempt=COALESCE(first_attempt,?) WHERE id=? AND status='pending' AND due<=? RETURNING group_id,body,first_attempt").bind(now+60000,now,id,now).first<{group_id:string;body:string;first_attempt:number}>();
  if(!job)continue;
  let status='pending';
  if(now-job.first_attempt>=23*3600000)status='review';
  else{
   // The persisted UUID identifies this exact request even if its response is lost.
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('wannabun-line:'+id)));
   digest[6]=(digest[6]&15)|64;
   digest[8]=(digest[8]&63)|128;
   const hex=Array.from(digest.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('');
   const retryKey=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
   try{
    const response=await send('https://api.line.me/v2/bot/message/push',{
     method:'POST',signal:AbortSignal.timeout(10000),
     headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','X-Line-Retry-Key':retryKey},
     body:JSON.stringify({to:job.group_id,messages:[{type:'text',text:orderText(job.body)}]}),
    });
    if(response.ok||(response.status===409&&response.headers.has('x-line-accepted-request-id')))status='accepted';
    else if(response.status===400)status='failed';
   }catch{/* The next attempt uses the same retry key. */}
  }
  if(status!=='pending')await db.prepare('UPDATE line_order_outbox SET status=? WHERE id=? AND due=?').bind(status,id,now+60000).run();
 }
}
