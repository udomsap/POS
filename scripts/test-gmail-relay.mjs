import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash,createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';

const secret='test-only-shared-secret-with-at-least-32-characters';
const owner='owner@example.com';
const message=JSON.stringify({from:owner,to:[owner],reply_to:owner,subject:'Wannabun — ทดสอบแจ้งเตือน',text:'Test only'});
const script=fs.readFileSync('public/setup/wannabun-gmail.gs.txt','utf8');
function relay(){
 const properties=new Map([['RELAY_SECRET',secret],['OWNER_EMAIL',owner]]),sent=[];
 const flags={quota:100,busy:false,sendError:false,acceptedWriteError:false};
 const props={getProperty:k=>properties.get(k)||null,setProperty(k,v){if(flags.acceptedWriteError&&v.includes('"state":"accepted"'))throw Error('state write failed');properties.set(k,v);},getProperties:()=>Object.fromEntries(properties),deleteProperty:k=>properties.delete(k)};
 const context=vm.createContext({PropertiesService:{getScriptProperties:()=>props},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,s)=>[...createHash('sha256').update(s).digest()],computeHmacSha256Signature:(s,k)=>[...createHmac('sha256',k).update(s).digest()]},MailApp:{getRemainingDailyQuota:()=>flags.quota,sendEmail(m){sent.push(m);if(flags.sendError)throw Error('unknown result');}},LockService:{getScriptLock:()=>({tryLock:()=>!flags.busy,releaseLock(){}})},ContentService:{MimeType:{JSON:'application/json'},createTextOutput:text=>({text,setMimeType(){return this;}})},Date,JSON,Number,Object,Array,Math,Error});
 vm.runInContext(script,context);
 return {properties,sent,flags,post:e=>JSON.parse(context.doPost({postData:{contents:JSON.stringify(e)}}).text)};
}
function envelope(id='wannabun/test-1',body=message,issuedAt=Date.now()){
 return {id,body,issuedAt,signature:createHmac('sha256',secret).update(`${issuedAt}\n${id}\n${body}`).digest('hex')};
}
{
 const f=relay(),e=envelope();assert.equal(f.post(e).ok,true);assert.equal(f.post(e).ok,true);assert.equal(f.sent.length,1);
 assert.equal(f.post(envelope(e.id,message.replace('Test only','Changed'))).code,'conflict');assert.equal(f.sent.length,1);
 assert.equal(f.post({...envelope('wannabun/bad-signature'),signature:'0'.repeat(64)}).code,'unauthorized');
 assert.equal(f.post(envelope('wannabun/expired',message,Date.now()-600000)).code,'invalid');
 assert.equal(f.post(envelope('wannabun/other-recipient',message.replace('"to":["owner@example.com"]','"to":["other@example.com"]'))).code,'invalid');
 assert.equal(f.sent.length,1);
}
{
 const f=relay();f.flags.quota=0;assert.equal(f.post(envelope()).code,'quota');assert.equal(f.sent.length,0);assert.equal([...f.properties.keys()].filter(k=>k.startsWith('mail_')).length,0);
 f.flags.quota=100;assert.equal(f.post(envelope()).ok,true);assert.equal(f.sent.length,1);
}
{
 const f=relay();f.flags.sendError=true;assert.equal(f.post(envelope()).code,'uncertain');f.flags.sendError=false;assert.equal(f.post(envelope()).code,'uncertain');assert.equal(f.sent.length,1);
}
{
 const f=relay();f.flags.acceptedWriteError=true;assert.equal(f.post(envelope()).code,'uncertain');f.flags.acceptedWriteError=false;assert.equal(f.post(envelope()).code,'uncertain');assert.equal(f.sent.length,1);
}
{
 const f=relay();f.flags.busy=true;assert.equal(f.post(envelope()).code,'busy');f.flags.busy=false;f.properties.delete('RELAY_SECRET');assert.equal(f.post(envelope()).code,'configuration');assert.equal(f.sent.length,0);
}

const options={compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}};
const relayCode=ts.transpileModule(fs.readFileSync('lib/gmail-relay.ts','utf8'),options).outputText;
const relayUrl='data:text/javascript;base64,'+Buffer.from(relayCode).toString('base64');
const emailCode=ts.transpileModule(fs.readFileSync('lib/sale-email.ts','utf8'),options).outputText.replace(/(['"])\.\/gmail-relay\1/,JSON.stringify(relayUrl));
const {drainSaleEmails,emailReady}=await import('data:text/javascript;base64,'+Buffer.from(emailCode).toString('base64'));
const sql=new DatabaseSync(':memory:');
for(const e of JSON.parse(fs.readFileSync('drizzle/meta/_journal.json','utf8')).entries)sql.exec(fs.readFileSync(`drizzle/${e.tag}.sql`,'utf8'));
const DB={prepare(query){let values=[];return {bind(...a){values=a;return this;},async first(){return sql.prepare(query).get(...values)||null;},async all(){return {results:sql.prepare(query).all(...values)};},async run(){return {meta:sql.prepare(query).run(...values)};}};}};
const env={DB,GMAIL_RELAY_URL:'https://script.google.com/macros/s/test-deployment/exec',GMAIL_RELAY_SECRET:secret};
assert.equal(emailReady(env,'gmail'),true);assert.equal(emailReady({...env,GMAIL_RELAY_URL:'https://attacker.example/exec'},'gmail'),false);assert.equal(emailReady(env),false);
const now=Date.now(),f=relay();let loseResponse=true;
const transport=async(url,init)=>{assert.equal(url,env.GMAIL_RELAY_URL);const result=f.post(JSON.parse(init.body));if(loseResponse){loseResponse=false;throw Error('response lost after send');}return Response.json(result);};
sql.prepare("INSERT INTO email_outbox(id,kind,recipient,provider,body,created) VALUES('test-1','test',?,'gmail',?,?)").run(owner,message,now);
await drainSaleEmails(env,transport,now,'test-1');assert.equal(f.sent.length,1);assert.equal(sql.prepare("SELECT status FROM email_outbox WHERE id='test-1'").get().status,'pending');
await drainSaleEmails(env,transport,now+120000,'test-1');assert.equal(f.sent.length,1);assert.equal(sql.prepare("SELECT status FROM email_outbox WHERE id='test-1'").get().status,'accepted');
assert.equal(sql.prepare('SELECT COUNT(*) n FROM sales').get().n,0);assert.equal(sql.prepare('SELECT enabled FROM email_settings').get().enabled,0);
sql.prepare("INSERT INTO email_outbox(id,kind,recipient,provider,body,created) VALUES('test-quota','test',?,'gmail',?,?)").run(owner,message,now);
f.flags.quota=0;await drainSaleEmails(env,transport,now,'test-quota');const q=sql.prepare("SELECT * FROM email_outbox WHERE id='test-quota'").get();assert.equal(q.status,'pending');assert.equal(q.first_attempt,null);assert.ok(q.next_attempt>=now+86400000);
sql.exec("UPDATE email_settings SET enabled=1,provider='gmail',recipient='owner@example.com',sender='owner@example.com'");
sql.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change) VALUES(?,?,?,?,?,?,?,?,?,?)').run('gmail-sale',now,'u','Cashier','[]',100,0,100,'cash',0);
sql.exec("UPDATE email_settings SET provider='resend'");assert.equal(sql.prepare("SELECT provider FROM email_outbox WHERE sale_id='gmail-sale'").get().provider,'gmail');
console.log('PASS Gmail HMAC authentication, fixed recipient, replay/conflict protection, quota-before-send, uncertain send never duplicated, invalid config, lost response recovery, provider snapshot, test while sale alerts disabled, quota reschedule');
