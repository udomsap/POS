export type GmailRelayEnv={GMAIL_RELAY_URL?:string;GMAIL_RELAY_SECRET?:string};
export function gmailRelayReady(env:GmailRelayEnv){return (env.GMAIL_RELAY_SECRET?.length||0)>=32&&/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(env.GMAIL_RELAY_URL||'');}
export async function sendGmailRelay(env:GmailRelayEnv,id:string,body:string,send:typeof fetch){
 const issuedAt=Date.now();
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.GMAIL_RELAY_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`${issuedAt}\n${id}\n${body}`));
 const signature=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 const response=await send(env.GMAIL_RELAY_URL!,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({issuedAt,id,body,signature}),signal:AbortSignal.timeout(20000)});
 const result=await response.json().catch(()=>null) as {ok?:boolean;id?:string;code?:string}|null;
 if(response.ok&&result?.ok===true&&result.id===`gmail/${id}`)return {accepted:true,id:result.id};
 if(result?.code==='uncertain'||result?.code==='conflict')return {review:true,error:'Gmail มีผลส่งเดิมที่ไม่แน่นอน กรุณาตรวจกล่องส่งแล้วก่อนดำเนินการต่อ'};
 if(result?.code==='quota')return {retry:true,quota:true,error:'โควตา Gmail วันนี้เต็ม รอลองใหม่ใน 24 ชั่วโมง'};
 if(result?.code==='busy')return {retry:true,error:'Gmail กำลังส่งรายการอื่น จะลองใหม่'};
 if(result?.code==='configuration'||result?.code==='unauthorized'||result?.code==='invalid')return {retry:false,error:'กรุณาตรวจ URL, คีย์ และอีเมลผู้รับใน Google Apps Script'};
 return {retry:response.ok||response.status===429||response.status>=500,error:'ยังยืนยันผลส่ง Gmail ไม่ได้ จะตรวจงานเดิมอีกครั้ง'};
}
