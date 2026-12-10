import assert from 'node:assert/strict';
const base='http://127.0.0.1:8787',password=crypto.randomUUID(),username='notify_'+Date.now();
async function request(path,body,cookie='',status=200,origin=base,identity=false){const send=()=>fetch(base+path+(body?"":"?refresh="+crypto.randomUUID()),{method:body?'POST':'GET',signal:AbortSignal.timeout(60000),headers:{"Accept-Encoding":"identity",Cookie:cookie,...(body?{Origin:origin}:{}),...(body?{'Content-Type':'application/json'}:{}),...(identity?{'oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'seedy@sites.test'}:{})},...(body?{body:JSON.stringify(body)}:{})});let r=await send();if(r.status===503){await r.text();r=await send();}const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return {d,cookie:r.headers.get('set-cookie')?.split(';')[0]};}
await request('/api/notifications',null,'',401);
const owner=(await request('/api/auth',{action:'owner-password',password},'',200,base,true)).cookie;
const initial=(await request('/api/notifications',null,owner)).d;assert.equal(initial.ready,false);assert.equal(initial.settings.enabled,0);
await request('/api/notifications',{action:'save',enabled:true,recipient:'owner@example.com',sender:'orders@example.com'},owner,400);
await request('/api/notifications',{action:'save',enabled:false,recipient:'bad',sender:''},owner,400);
await request('/api/notifications',{action:'save',enabled:false,recipient:'owner@example.com',replyTo:'replies@example.com',sender:'orders@example.com'},owner);
await request('/api/notifications',{action:'test',id:'test-'+crypto.randomUUID()},owner,400);
const end=(await request('/api/notifications',null,owner)).d;assert.equal(end.settings.recipient,'owner@example.com');assert.equal(end.settings.reply_to,'replies@example.com');assert.equal(end.settings.enabled,0);assert.equal(end.rows.length,0);assert.ok(!JSON.stringify(end).includes('RESEND_API_KEY'));
await request('/api/auth',{action:'staff-password',username,name:'Notification QA',role:'cashier',password},owner);
const staff=(await request('/api/auth',{action:'login',username,password})).cookie;
await request('/api/notifications',null,staff,403);
await request('/api/notifications',{action:'save',enabled:false,recipient:'',sender:''},staff,403);
console.log('PASS owner-only settings/history, anonymous/staff denied, disabled default, cannot enable/test without service, email validation, recipient/Reply-To settings persistence, no messages created');
