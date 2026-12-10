import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
const relayCode=ts.transpileModule(fs.readFileSync('lib/gmail-relay.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const relayUrl='data:text/javascript;base64,'+Buffer.from(relayCode).toString('base64');
const code=ts.transpileModule(fs.readFileSync('lib/sale-email.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/(['"])\.\/gmail-relay\1/,JSON.stringify(relayUrl));
const {drainSaleEmails,saleMessage}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const sql=new DatabaseSync(':memory:');
const journal=JSON.parse(fs.readFileSync('drizzle/meta/_journal.json','utf8'));
for(const entry of journal.entries)sql.exec(fs.readFileSync(`drizzle/${entry.tag}.sql`,'utf8'));
const DB={prepare(query){let values=[];return {bind(...args){values=args;return this;},async first(){return sql.prepare(query).get(...values)||null;},async all(){return {results:sql.prepare(query).all(...values)};},async run(){return {meta:sql.prepare(query).run(...values)};}};}};
const env={DB,RESEND_API_KEY:'test-only-placeholder'};
const tsNow=Date.now();
sql.exec("INSERT INTO products(id,barcode,name,category,price,stock) VALUES('p','p','สินค้า','หมวด',10000,10)");
const sale=id=>{sql.exec('BEGIN');try{sql.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,voided) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)').run(id,tsNow,'cashier-id','พนักงาน A',JSON.stringify([{id:'p',name:'สินค้า',price:10000,qty:1}]),10000,0,10000,'transfer',10000,0);sql.exec("UPDATE products SET stock=stock-1 WHERE id='p'");sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}};
const count=()=>sql.prepare('SELECT COUNT(*) n FROM email_outbox').get().n;
sale('disabled');assert.equal(count(),0);
sql.exec("UPDATE email_settings SET recipient='owner@example.com',reply_to='replies@example.com',sender='orders@example.com',enabled=1");
sale('bill1');assert.equal(count(),1);assert.throws(()=>sale('bill1'));assert.equal(count(),1);assert.equal(sql.prepare("SELECT stock FROM products WHERE id='p'").get().stock,8);
// An aborted sale also rolls back its notification.
sql.exec('BEGIN');sql.prepare('INSERT INTO sales SELECT ?,created,user_id,cashier,items,subtotal,discount,total,method,received,change,slip,voided,void_reason,void_by,customer_id,customer_name,promotion_id,promotion_name,points_earned,points_spent FROM sales WHERE id=?').run('rollback','bill1');sql.exec('ROLLBACK');assert.equal(count(),1);
sql.exec("UPDATE sales SET voided=1,void_by='ผู้จัดการ B',void_reason='คืนสินค้า' WHERE id='bill1'");assert.equal(count(),2);sql.exec("UPDATE sales SET voided=1 WHERE id='bill1'");assert.equal(count(),2);
const payload=JSON.parse(sql.prepare("SELECT payload FROM email_outbox WHERE kind='void'").get().payload);assert.equal(payload.replyTo,'replies@example.com');const msg=saleMessage(payload.sale,'void');assert.ok(msg.text.includes('ผู้จัดการ B'));assert.ok(msg.text.includes('คืนสินค้า'));assert.ok(msg.text.includes('ยังไม่ใช่การยืนยันเงินเข้าบัญชี'));
let calls=[];
const failing=async(url,init)=>{calls.push({key:init.headers['Idempotency-Key'],body:init.body});throw new Error('network timeout');};
await drainSaleEmails(env,failing,tsNow+1000);assert.equal(calls.length,2);assert.equal(sql.prepare("SELECT status FROM email_outbox WHERE kind='sale'").get().status,'pending');assert.equal(sql.prepare('SELECT COUNT(*) n FROM sales').get().n,2);assert.equal(sql.prepare("SELECT stock FROM products WHERE id='p'").get().stock,8);
// Settings changes must not mutate the recipient/body of an uncertain send.
sql.exec("UPDATE email_settings SET recipient='changed@example.com'");
const sent=async(url,init)=>{calls.push({key:init.headers['Idempotency-Key'],body:init.body});return Response.json({id:'provider-'+calls.length});};
await Promise.all([drainSaleEmails(env,sent,tsNow+120000),drainSaleEmails(env,sent,tsNow+120000)]);assert.equal(calls.length,4);for(let i=0;i<2;i++){const original=JSON.parse(calls[i].body),again=calls.slice(2).find(c=>c.key===calls[i].key);assert.equal(again.body,calls[i].body);assert.equal(original.to[0],'owner@example.com');assert.equal(original.reply_to,'replies@example.com');}
await drainSaleEmails(env,sent,tsNow+180000);assert.equal(calls.length,4);
sale('bill2');await drainSaleEmails(env,failing,tsNow+200000);const before=calls.length;await drainSaleEmails(env,sent,tsNow+25*3600000);assert.equal(calls.length,before);assert.equal(sql.prepare("SELECT status FROM email_outbox WHERE sale_id='bill2'").get().status,'review');
sql.exec('UPDATE email_settings SET enabled=0');sale('disabled2');assert.equal(sql.prepare("SELECT COUNT(*) n FROM email_outbox WHERE sale_id='disabled2'").get().n,0);
assert.equal(sql.prepare('SELECT enabled FROM email_settings').get().enabled,0);
console.log('PASS migrations, disabled-by-default, atomic enqueue/rollback, duplicate bill, void once + actor/reason, email failure preserves sale/stock, concurrent delivery lease, stable retry payload/key, no resend after acceptance, expired uncertainty stops for review');
