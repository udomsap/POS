import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';
import * as passwords from '../lib/passwords.ts';
import * as documentPermissions from '../lib/document-permissions.ts';
import * as permissions from '../lib/permissions.ts';
import * as edits from '../lib/product-edit.ts';
import * as stats from '../lib/pos-stats.ts';
import * as rewards from '../lib/rewards.ts';
import * as vault from '../lib/password-vault.ts';
import * as loyalty from '../lib/loyalty.ts';
import * as redemptionHistory from '../lib/redemption-history.ts';
import * as customPdf from '../lib/custom-pdf.ts';
import * as salesDetails from '../lib/sales-details.ts';

const root=new URL('../',import.meta.url);
const salt='test-only-salt',hash=await passwords.passwordHash('test-password',salt);
const token='a'.repeat(64),sessionHash=await passwords.digest(token);

function compile(file,modules){
  const module={exports:{}};
  const code=ts.transpileModule(readFileSync(new URL(file,root),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,File,require:id=>{if(!(id in modules))throw new Error('Unexpected dependency '+id);return modules[id];},crypto,fetch,Response,Request,URL,Date,console,TextEncoder,TextDecoder,Uint8Array},{filename:file});
  return module.exports;
}

function fixture(emailServices=false){
  const sqlite=new DatabaseSync(':memory:');
  const migrationDir=new URL('drizzle/',root);
  for(const name of readdirSync(migrationDir).filter(n=>n.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL(name,migrationDir),'utf8'));
  sqlite.prepare('INSERT INTO members(id,email,name,role,active) VALUES(?,?,?,?,1)').run('u1','test@example.test','Test user','owner');
  sqlite.prepare('INSERT INTO auth_accounts(member_id,email,username,salt,hash,created) VALUES(?,?,?,?,?,?)').run('u1','test@example.test','testuser',salt,hash,Date.now());
  sqlite.prepare('INSERT INTO auth_sessions(hash,member_id,expires,created) VALUES(?,?,?,?)').run(sessionHash,'u1',Date.now()+3600000,Date.now());
  sqlite.exec("INSERT INTO products(id,barcode,name,category,price,stock) VALUES('p1','PL-01','Pillow','Pillows',19900,10);INSERT INTO promotions(id,name,kind,value) VALUES('offer1','Sale','fixed',100)");
  const calls=[];
  function statement(sql,args=[]){return {sql,args,bind(...values){return statement(sql,values);},async first(){calls.push(sql);return sqlite.prepare(sql).get(...args)??null;},async all(){calls.push(sql);return {results:sqlite.prepare(sql).all(...args)};},async run(){calls.push(sql);const r=sqlite.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};}};}
  const database={prepare:statement,async batch(statements){calls.push('BATCH');sqlite.exec('BEGIN');try{const results=statements.map(s=>({results:sqlite.prepare(s.sql).all(...s.args),meta:{changes:sqlite.prepare('SELECT changes() n').get().n}}));sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
  const env={DB:database};
  const server=compile('lib/server.ts',{'cloudflare:workers':{env},'next/headers':{cookies:async()=>({get:()=>({value:token})})},'./passwords':passwords,'./permissions':permissions});
  const itemEdits=compile('lib/order-item-edit.ts',{'./server':server,'./rewards':rewards,'./passwords':passwords});
 const approvalService=compile('lib/order-approvals.ts',{'./order-item-edit':itemEdits,'./server':server,'./permissions':permissions,'./document-permissions':documentPermissions});
  const approvals=compile('app/api/order-approvals/route.ts',{'@/lib/server':server,'@/lib/permissions':permissions,'@/lib/order-approvals':approvalService});
 const pos=compile('app/api/pos/route.ts',{'@/lib/order-item-edit':itemEdits,'@/lib/order-approvals':approvalService,'@/lib/document-permissions':documentPermissions,'@/lib/custom-pdf':customPdf,'@/lib/sales-details':salesDetails,'@/lib/loyalty':loyalty,'@/lib/pos-stats':stats,'@/lib/product-edit':edits,'@/lib/rewards':rewards,'@/lib/file-lifecycle':{},'@/lib/permissions':permissions,'@/lib/server':server,'@/lib/catalog.json':[],'@/lib/passwords':passwords});
  const auth=compile('app/api/auth/route.ts',{'cloudflare:workers':{env},'@/app/chatgpt-auth':{getChatGPTUser:async()=>null},'@/app/api/pos/route':pos,'@/lib/server':server,'@/lib/passwords':passwords,'@/lib/password-vault':vault});
  const roles=compile('app/api/roles/route.ts',{'@/lib/server':server,'@/lib/permissions':permissions});
  const mcp=compile('lib/mcp-server.ts',{'cloudflare:workers':{env},'./server':server,'./permissions':permissions});
  const summary=compile('app/api/summary/route.ts',{'@/lib/server':server,'@/lib/permissions':permissions});
  const mailCalls=[];
  const notifications=compile('app/api/notifications/route.ts',{'cloudflare:workers':{env},'@/lib/server':server,'@/lib/sale-email':{emailReady:(_,provider='resend')=>emailServices&&provider==='gmail',drainSaleEmails:async(...args)=>{mailCalls.push(args);}}});
  const maintenance=compile('app/api/maintenance/route.ts',{'@/lib/server':server});
  const importOrders=compile('app/api/import-orders/route.ts',{'@/lib/server':server,'@/lib/passwords':passwords});
  const crm=compile('app/api/crm/route.ts',{'@/lib/server':server,'@/lib/permissions':permissions,'@/lib/redemption-history':redemptionHistory});
  return {sqlite,calls,server,auth,pos,approvals,approvalService,roles,mcp,env,summary,notifications,maintenance,importOrders,crm,mailCalls,close:()=>sqlite.close()};
}
function login(password='test-password'){return new Request('https://test.local/api/auth',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json','cf-connecting-ip':'127.0.0.1'},body:JSON.stringify({action:'login',username:'testuser',password})});}

test('session and catalog revision are read in one database round trip',async()=>{
  const f=fixture();try{const user=await f.server.current({catalog:true});assert.equal(user.userId,'u1');assert.equal(user.catalogRevision,f.sqlite.prepare('SELECT revision FROM catalog_revision WHERE id=1').get().revision);assert.equal(f.calls.length,1);}finally{f.close();}
});
test('sale bootstrap includes current offers and catalog in two round trips',async()=>{
  const f=fixture();try{const response=await f.pos.GET(new Request('https://test.local/api/pos?view=sell'));assert.equal(response.status,200);const data=await response.json();assert.equal(data.products.length,1);assert.equal(data.offers.promotions[0].id,'offer1');assert.ok(data.offers.loyalty);assert.equal(f.calls.length,2);}finally{f.close();}
});
test('quantity view does not fetch the unused bill list',async()=>{
  const f=fixture();try{const response=await f.pos.GET(new Request('https://test.local/api/pos?view=history&summary=1'));assert.equal(response.status,200);const data=await response.json();assert.deepEqual(data.sales,[]);assert.deepEqual(data.productSales,[]);assert.equal(f.calls.length,2);}finally{f.close();}
});
test('successful login retains audit, rate limiting and secure session with three round trips',async()=>{
  const f=fixture();try{const response=await f.auth.POST(login());assert.equal(response.status,200);assert.match(response.headers.get('Set-Cookie'),/HttpOnly/);assert.match(response.headers.get('Set-Cookie'),/Secure/);assert.equal(f.calls.length,3);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit WHERE action='เข้าสู่ระบบ'").get().n,1);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM auth_attempts WHERE key LIKE 'username:%'").get().n,0);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_sessions').get().n,2);}finally{f.close();}
});
test('incorrect passwords still fail without creating a session',async()=>{
  const f=fixture();try{const response=await f.auth.POST(login('wrong-password'));assert.equal(response.status,401);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_sessions').get().n,1);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_attempts WHERE count=1').get().n,2);}finally{f.close();}
});
test('username rate limit still blocks before password lookup',async()=>{
  const f=fixture();try{const key='username:'+await passwords.digest('testuser');f.sqlite.prepare('INSERT INTO auth_attempts(key,count,reset) VALUES(?,8,?)').run(key,Date.now()+60000);const response=await f.auth.POST(login());assert.equal(response.status,429);assert.equal(f.calls.length,1);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_sessions').get().n,1);}finally{f.close();}
});
test('inactive and expired sessions remain blocked',async()=>{
  const f=fixture();try{f.sqlite.exec('UPDATE members SET active=0');await assert.rejects(f.server.current({catalog:true}),e=>e.status===401);f.sqlite.exec('UPDATE members SET active=1;UPDATE auth_sessions SET expires=0');await assert.rejects(f.server.current({catalog:true}),e=>e.status===401);}finally{f.close();}
});

test('every view supplies safe report totals before the reports tab is opened',async()=>{
  const f=fixture();try{for(const view of ['sell','stock','history','moves','reports','team']){
    const response=await f.pos.GET(new Request('https://test.local/api/pos?view='+view));
    assert.equal(response.status,200,view);
    const data=await response.json();assert.equal(typeof data.stats.revenue,'number',view);assert.equal(typeof data.stats.bills,'number',view);assert.equal(typeof data.stats.historical,'number',view);
  }}finally{f.close();}
});

test('report payment channels include known historical sales and reconcile to revenue',async()=>{
  const f=fixture();try{
    const now=Date.now(),insert=f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,amount_unknown,voided,archived) VALUES(?,?,'u1','Test','[]',?,0,?,?,0,?,?,0)");
    for(const [id,total,method,unknown,voided] of [['historical-known',10000,'historical',0,0],['historical-unknown',9999,'historical',1,0],['cash',2000,'cash',0,0],['transfer',3000,'transfer',0,0],['card',4000,'card',0,0],['historical-void',5000,'historical',0,1]])insert.run(id,now,total,total,method,unknown,voided);
    const response=await f.pos.GET(new Request('https://test.local/api/pos?view=reports'));assert.equal(response.status,200);const {stats}=await response.json();
    assert.equal(stats.bills,5);assert.equal(stats.unknownBills,1);assert.equal(stats.revenue,19000);assert.equal(stats.historical,10000);assert.equal(stats.cash,2000);assert.equal(stats.transfer,3000);assert.equal(stats.card,4000);
    assert.equal(stats.cash+stats.transfer+stats.card+stats.historical,stats.revenue);
  }finally{f.close();}
});

test('notification settings and status are fetched together without sending mail',async()=>{
  const f=fixture();try{const response=await f.notifications.GET();assert.equal(response.status,200);const data=await response.json();assert.ok(data.settings);assert.deepEqual(data.rows,[]);assert.equal(f.calls.length,2);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM email_outbox').get().n,0);}finally{f.close();}
});

test('owner can save a reply-to mailbox separately from the notification recipient',async()=>{
  const f=fixture();try{
    const request=new Request('https://test.local/api/notifications',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'save',recipient:'owner@example.com',replyTo:'replies@example.com',sender:'orders@example.com',enabled:false})});
    const saved=await f.notifications.POST(request);assert.equal(saved.status,200);
    const response=await f.notifications.GET(),data=await response.json();assert.equal(data.settings.recipient,'owner@example.com');assert.equal(data.settings.reply_to,'replies@example.com');
  }finally{f.close();}
});

test('Gmail setup can be saved disabled and cannot be enabled before relay configuration',async()=>{
  const f=fixture();try{
    const save=enabled=>f.notifications.POST(new Request('https://test.local/api/notifications',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'save',provider:'gmail',recipient:'owner@example.com',replyTo:'owner@example.com',enabled})}));
    assert.equal((await save(false)).status,200);assert.equal((await save(true)).status,400);
    const row=f.sqlite.prepare('SELECT * FROM email_settings').get();assert.equal(row.provider,'gmail');assert.equal(row.enabled,0);assert.equal(row.sender,'owner@example.com');
  }finally{f.close();}
});

test('owner can test Gmail while sale alerts stay disabled without creating a sale',async()=>{
  const f=fixture(true);try{
    f.sqlite.exec("UPDATE email_settings SET provider='gmail',recipient='owner@example.com',sender='owner@example.com'");
    const response=await f.notifications.POST(new Request('https://test.local/api/notifications',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'test',id:'test-api-gmail'})}));
    assert.equal(response.status,200);const row=f.sqlite.prepare('SELECT * FROM email_outbox').get();assert.equal(row.provider,'gmail');assert.equal(row.kind,'test');assert.equal(f.mailCalls[0][3],'test-api-gmail');
    assert.equal(f.sqlite.prepare('SELECT enabled FROM email_settings').get().enabled,0);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM sales').get().n,0);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);
  }finally{f.close();}
});

test('history status filters combine with channel and quantity while excluding cancelled bills from active states',async()=>{
 const f=fixture();try{
  const rows=[['storePending','store',null,null,0],['onlinePending','online',null,null,0],['onlineSent','online','proof',123,0],['voidSent','online','proof',123,1]];
  for(const [id,channel,slip,shipped,voided] of rows)f.sqlite.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,channel,slip,shipped_at,voided) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,Date.now(),'u1','Test',JSON.stringify([{id:'p1',name:'Pillow',price:100,qty:2}]),200,0,200,'transfer',0,channel,slip,shipped,voided);
  const get=async query=>{const r=await f.pos.GET(new Request('https://test.local/api/pos?view=history&'+query));assert.equal(r.status,200);return r.json();};
  for(const [status,expected] of [['pending_slip',['onlinePending','storePending']],['has_slip',['onlineSent']],['pending_shipping',['onlinePending']],['shipped',['onlineSent']],['voided',['voidSent']]])assert.deepEqual((await get('status='+status)).sales.map(s=>s.id).sort(),expected.sort());
  assert.equal((await get('')).sales.length,4);
  assert.deepEqual((await get('status=pending_slip&channel=store')).sales.map(s=>s.id),['storePending']);
  assert.deepEqual((await get('status=shipped&channel=store')).sales,[]);
  assert.equal((await get('status=shipped&channel=online&summary=1')).productSales[0].quantity,2);
  assert.deepEqual((await get('status=voided&summary=1')).productSales,[]);
  assert.equal((await f.pos.GET(new Request('https://test.local/api/pos?view=history&status=invalid'))).status,400);
 }finally{f.close();}
});


test('owner reset archives history, zeros stock, preserves catalog and points, supports guarded restoration and idempotency',async()=>{
 const f=fixture();try{
  f.sqlite.exec("UPDATE products SET image='/catalog/A1.jpg',cost=5000;INSERT INTO customers(id,name,points,created,updated) VALUES('c1','Member',123,1,1)");
  f.sqlite.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change) VALUES(?,?,?,?,?,?,?,?,?,?)').run('sale1',Date.now(),'u1','Owner','[]',100,0,100,'transfer',0);
  const before=f.sqlite.prepare("SELECT * FROM products WHERE id='p1'").get();
  const post=body=>f.maintenance.POST(new Request('https://test.local/api/maintenance',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify(body)}));
  assert.equal((await post({action:'reset',id:'reset1',confirm:'wrong'})).status,400);
  const reset={action:'reset',id:'reset1',confirm:'ล้างประวัติและตั้งสต็อกเป็น 0'};
  assert.equal((await post(reset)).status,200);assert.equal((await post(reset)).status,200);
  let current=f.sqlite.prepare("SELECT * FROM products WHERE id='p1'").get();assert.equal(current.stock,0);for(const key of Object.keys(before).filter(k=>!['stock','version'].includes(k)))assert.equal(current[key],before[key],key);
  assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='c1'").get().points,123);
  assert.equal((await(await f.pos.GET(new Request('https://test.local/api/pos?view=history'))).json()).sales.length,0);
  assert.equal(f.sqlite.prepare('SELECT archived FROM sales').get().archived,1);
  assert.equal((await post({action:'restore',id:'reset1'})).status,200);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,before.stock);assert.equal(f.sqlite.prepare('SELECT archived FROM sales').get().archived,0);
  assert.equal((await post({...reset,id:'reset2'})).status,200);f.sqlite.exec("UPDATE products SET stock=2,version=version+1 WHERE id='p1'");
  assert.equal((await post({action:'restore',id:'reset2'})).status,409);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,2);
  assert.equal(f.sqlite.prepare("SELECT state FROM maintenance_resets WHERE id='reset2'").get().state,1);
  f.sqlite.exec("UPDATE members SET role='cashier'");assert.equal((await post({...reset,id:'denied'})).status,403);
 }finally{f.close();}
});


test('historical import preserves dates, missing values and quantities without stock, points or email side effects',async()=>{
 const f=fixture();try{
  f.sqlite.exec("UPDATE email_settings SET enabled=1,recipient='owner@example.test';UPDATE products SET stock=0;INSERT INTO customers(id,name,phone,address,points,created,updated) VALUES('member','Known','','Raw contact',777,1,1)");
  const call=orders=>f.importOrders.POST(new Request('https://test.local/api/import-orders',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({source:'Fixture / Order',fileHash:'a'.repeat(64),orders})}));
  const first={id:'IMP-'+ '1'.repeat(32),date:'2026-05-29',customerName:'Known',shippingAddress:'Raw contact',sourceContact:'Raw contact',tracking:'ED248271524TH',originalTracking:'ED248271524TH',rows:[4],items:[{name:'Pillow',productId:'p1',qty:3,lineTotal:19900,sourceRow:4}]};
  const second={...first,id:'IMP-'+'2'.repeat(32),date:'2026-06-04',customerName:'ไม่ระบุ',shippingAddress:'ไม่ระบุ',sourceContact:'TikTok order 123',tracking:'',originalTracking:'ส่งแล้ว',rows:[22,23],items:[{name:'Pillow',productId:'p1',qty:1,lineTotal:34912,sourceRow:22},{name:'Unlisted cover',productId:null,qty:1,lineTotal:null,sourceRow:23}]};
  let r=await call([first,second]);assert.equal(r.status,200,await r.clone().text());assert.equal((await call([first,second])).status,200);
  const sale=f.sqlite.prepare('SELECT * FROM sales WHERE id=?').get(first.id);assert.equal(sale.created,Date.parse('2026-05-29T00:00:00+07:00'));assert.equal(sale.stock_applied,0);assert.equal(sale.customer_id,'member');assert.equal(JSON.parse(sale.items)[0].line_total,19900);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products').get().stock,0);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='member'").get().points,777);
  for(const table of ['moves','points_ledger','email_outbox'])assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM '+table).get().n,0,table);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n,2);assert.equal(f.sqlite.prepare('SELECT amount_unknown FROM sales WHERE id=?').get(second.id).amount_unknown,1);
  const summary=await(await f.importOrders.GET(new Request('https://test.local/api/import-orders?source=Fixture%20%2F%20Order'))).json();assert.equal(summary.bills,2);assert.equal(summary.lines,3);assert.equal(summary.quantity,5);assert.equal(summary.knownTotal,19900);assert.equal(summary.unknownBills,1);
  assert.equal((await call([{...first,date:'2026-02-30',id:'IMP-'+'3'.repeat(32)}])).status,400);
  assert.equal((await call([{...first,tracking:'DIFFERENT'}])).status,409);
  r=await f.pos.POST(new Request('https://test.local/api/pos',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'void',id:first.id,reason:'Fixture'})}));assert.equal(r.status,200);assert.equal(f.sqlite.prepare('SELECT stock FROM products').get().stock,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM email_outbox').get().n,0);
  const archive=await f.importOrders.POST(new Request('https://test.local/api/import-orders',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'archive-import',source:'Fixture / Order',fileHash:'a'.repeat(64)})}));assert.equal(archive.status,200);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM sales WHERE archived=0').get().n,0);assert.equal(f.sqlite.prepare("SELECT active FROM customers WHERE id='member'").get().active,1);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='member'").get().points,777);
  const corrected={...second,id:'IMP-'+'4'.repeat(32),lineName:'Unknown account'};assert.equal((await call([corrected])).status,200);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM sales WHERE archived=0').get().n,1);assert.equal(f.sqlite.prepare('SELECT stock FROM products').get().stock,0);
  f.sqlite.exec("UPDATE members SET role='cashier'");assert.equal((await call([first])).status,403);
 }finally{f.close();}
});

function customerRequest(body){return new Request('https://test.local/api/crm',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'customer',...body})});}
test('structured customer address round trips through create, list, edit and sale lookup',async()=>{
 const f=fixture();try{
  const parts={line:'88/213 หมู่บ้าน Centro',road:'อ่อนนุช',subdistrict:'บางแก้ว',district:'บางพลี',province:'สมุทรปราการ',postalCode:'10540'};
  const r=await f.crm.POST(customerRequest({name:'Address test',address_parts:parts}));assert.equal(r.status,200);const {customer:c}=await r.json();assert.deepEqual(JSON.parse(c.address_parts),parts);assert.match(c.address,/10540$/);
  for(const query of ['?search=Address','?mode=customer&id='+c.id]){const data=await (await f.crm.GET(new Request('https://test.local/api/crm'+query))).json();assert.deepEqual(JSON.parse((data.customer||data.customers[0]).address_parts),parts);}
  const bad=await f.crm.POST(customerRequest({id:c.id,version:c.version,name:c.name,address_parts:{...parts,postalCode:'abcde'}}));assert.equal(bad.status,400);
  const changed=await f.crm.POST(customerRequest({id:c.id,version:c.version,name:c.name,address_parts:{...parts,province:'กรุงเทพมหานคร'}}));assert.equal(changed.status,200);
  const stale=await f.crm.POST(customerRequest({id:c.id,version:c.version,name:c.name,address_parts:parts}));assert.equal(stale.status,409);
  assert.equal(f.sqlite.prepare('SELECT stock FROM products WHERE id=?').get('p1').stock,10);
 }finally{f.close();}
});
test('legacy imported address remains intact until explicitly edited',async()=>{
 const f=fixture();try{
  const original='ชื่อผู้รับ 0801234567\n88/213 หมู่บ้าน ถนน ซอย\nสมุทรปราการ 10540';
  f.sqlite.prepare('INSERT INTO customers(id,name,address,created,updated,points) VALUES(?,?,?,?,?,?)').run('legacy-test','Legacy',original,1,1,99);
  const r=await f.crm.POST(customerRequest({id:'legacy-test',version:0,name:'Legacy renamed'}));assert.equal(r.status,200);const c=(await r.json()).customer;assert.equal(c.address,original);assert.equal(c.points,99);
  const saved=await f.crm.POST(customerRequest({id:c.id,version:c.version,name:c.name,address_parts:{line:original}}));assert.equal(saved.status,200);const updated=(await saved.json()).customer;assert.equal(updated.address,original);assert.equal(JSON.parse(updated.address_parts).line,original);assert.equal(updated.points,99);
 }finally{f.close();}
});

test('Excel export returns all filtered sales across cursor pages, with tied dates and no duplicates',async()=>{
 const f=fixture();try{
  const insert=f.sqlite.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,channel,voided,archived) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for(let i=0;i<505;i++)insert.run('export-'+String(i).padStart(4,'0'),1000,'u1','Test',JSON.stringify([{id:'p1',name:'Pillow',category:'Pillows',qty:2}]),200,0,200,'transfer',0,'online',0,0);
  insert.run('excluded',1000,'u1','Test','[]',200,0,200,'cash',0,'store',0,0);
  insert.run('archived',1000,'u1','Test','[]',200,0,200,'cash',0,'online',0,1);
  const base='https://test.local/api/pos?view=history&export=1&channel=online&category=Pillows&snapshot=2000';
  const first=await (await f.pos.GET(new Request(base))).json();assert.equal(first.sales.length,100);assert.ok(first.nextCursor);assert.equal(first.sales[0].items[0].id,'p1');assert.equal(first.sales[0].items[0].current_cost,0);assert.equal(Object.hasOwn(first.sales[0].items[0],'cost'),false);assert.equal(first.sales[0].slip,undefined);
  const exported=[...first.sales],pageSizes=[first.sales.length];let cursor=first.nextCursor;
  while(cursor){const next=await (await f.pos.GET(new Request(base+'&cursorTime='+cursor.created+'&cursorId='+cursor.id))).json();exported.push(...next.sales);pageSizes.push(next.sales.length);cursor=next.nextCursor;}
  assert.deepEqual(pageSizes,[100,100,100,100,100,5]);assert.equal(new Set(exported.map(s=>s.id)).size,505);
  const summary=await (await f.pos.GET(new Request(base+'&summary=1'))).json();assert.equal(summary.productSales[0].quantity,1010);assert.equal(summary.productSales[0].bills,505);
 }finally{f.close();}
});

function writePOS(f,body){return f.pos.POST(new Request('https://test.local/api/pos',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify(body)}));}
test('simultaneous checkouts cannot oversell; retries and void restore stock exactly once',async()=>{
 const f=fixture();try{
  f.sqlite.exec("UPDATE products SET stock=1 WHERE id='p1'");
  const bill=id=>({action:'sale',id,items:[{id:'p1',qty:1,price:19900}],discount:0,method:'cash',received:20000});
  const responses=await Promise.all(['race-a','race-b'].map(id=>writePOS(f,bill(id))));
  assert.equal(responses.filter(r=>r.status===200).length,1);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n,1);
  assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,0);
  const winner=f.sqlite.prepare('SELECT id,total,change FROM sales').get();assert.equal(winner.total,19900);assert.equal(winner.change,100);
  assert.equal((await writePOS(f,bill(winner.id))).status,200);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM moves WHERE type='sale'").get().n,1);
  assert.equal((await writePOS(f,{action:'void',id:winner.id,reason:'Local QA'})).status,200);
  assert.notEqual((await writePOS(f,{action:'void',id:winner.id,reason:'Repeated QA'})).status,200);
  assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM moves WHERE type='void'").get().n,1);
 }finally{f.close();}
});
test('cashier cannot read costs or void a bill, and failed checkout leaves no partial writes',async()=>{
 const f=fixture();try{
  const response=await writePOS(f,{action:'sale',id:'bad-price',items:[{id:'p1',qty:1,price:1}],discount:0,method:'cash',received:20000});assert.equal(response.status,409);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM moves').get().n,0);
  assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);
  f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");
  const read=await f.pos.GET(new Request('https://test.local/api/pos?view=sell'));const data=await read.json();assert.equal(Object.hasOwn(data.products[0],'cost'),false);
  assert.equal((await writePOS(f,{action:'void',id:'bad-price',reason:'Denied'})).status,403);
 }finally{f.close();}
});

test('explicit cost permissions govern reads, writes, export and immediate revocation',async()=>{
 const f=fixture();try{
  f.sqlite.exec("UPDATE products SET cost=7000 WHERE id='p1'");
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('cost-test','Cost reviewer','Test only',JSON.stringify(['products.view','products.manage','sales.view']));
  f.sqlite.exec("UPDATE members SET role='cost-test' WHERE id='u1'");
  const setPermissions=extra=>f.sqlite.prepare("UPDATE role_settings SET permissions=? WHERE id='cost-test'").run(JSON.stringify(['products.view','products.manage','sales.view',...extra]));
  const read=async()=>{const r=await f.pos.GET(new Request('https://test.local/api/pos?productId=p1'));assert.equal(r.status,200);return (await r.json()).product;};
  const edit=cost=>{const product=f.sqlite.prepare("SELECT * FROM products WHERE id='p1'").get();return writePOS(f,{action:'product',product:{...product,...(cost===undefined?{cost:undefined}:{cost})}});};
  assert.equal(Object.hasOwn(await read(),'cost'),false,'a regular custom role must not expose costs');
  assert.equal((await edit(9999)).status,403);
  setPermissions(['costs.view']);assert.equal((await read()).cost,7000);assert.equal((await edit(9999)).status,403);assert.equal((await edit(undefined)).status,200);
  setPermissions(['costs.edit']);assert.equal(Object.hasOwn(await read(),'cost'),false);assert.equal((await edit(9999)).status,403);
  setPermissions(['costs.view','costs.edit']);assert.equal((await edit(9900)).status,200);assert.equal((await read()).cost,9900);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit WHERE action='แก้ไขต้นทุน'").get().n,1);
  f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change) VALUES(?,?,'u1','Test',?,19900,0,19900,'cash',0)").run('cost-export',Date.now(),JSON.stringify([{id:'p1',qty:1,price:19900,cost:7000}]));
  const exportData=async()=>{const r=await f.pos.GET(new Request('https://test.local/api/pos?view=history&export=1'));assert.equal(r.status,200);return r.json();};
  assert.equal((await exportData()).sales[0].items[0].current_cost,9900);
  const shown=await f.pos.GET(new Request('https://test.local/api/pos?view=stock'));const tag=(await shown.json()).productsTag;
  setPermissions([]);const hidden=await f.pos.GET(new Request('https://test.local/api/pos?view=stock&productsTag='+tag));const next=await hidden.json();assert.notEqual(next.productsTag,tag);assert.equal(Object.hasOwn(next.products[0],'cost'),false);
  const exported=await exportData();assert.equal(Object.hasOwn(exported.sales[0],'cost_total'),false);assert.equal(Object.hasOwn(exported.sales[0].items[0],'current_cost'),false);
  assert.equal(f.sqlite.prepare("SELECT cost FROM products WHERE id='p1'").get().cost,9900);
 }finally{f.close();}
});

test('Admin role has Owner-level app access without becoming the hosting owner; revocation is immediate',async()=>{
 const f=fixture();try{
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('role_admin','Admin','Test admin','[]');
  f.sqlite.exec("UPDATE members SET role='role_admin' WHERE id='u1'");
  const user=await f.server.current();assert.equal(user.role,'role_admin');assert.equal(user.roleName,'Admin');assert.equal(user.permissions.length,Object.keys(permissions.PERMISSIONS).length);
  assert.equal(permissions.can(user,'costs.edit'),true);assert.doesNotThrow(()=>f.server.allow(user,['owner']));
  const team=await f.pos.GET(new Request('https://test.local/api/pos?view=team'));const data=await team.json();assert.equal(team.status,200);assert.ok(data.team.some(m=>m.id==='u1'));assert.ok(data.roles.find(r=>r.id==='role_admin').permissions.includes('costs.view'));
  assert.equal((await f.roles.GET()).status,200);assert.equal((await f.notifications.GET()).status,200);assert.equal((await f.maintenance.GET()).status,200);assert.equal((await f.importOrders.GET(new Request('https://test.local/api/import-orders'))).status,200);
  const request=body=>new Request('https://test.local/api/auth',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify(body)});
  const staff=await f.auth.POST(request({action:'staff-password',username:'adminstaff',name:'Test staff',role:'cashier',password:'LocalTest8!'}));assert.equal(staff.status,200);
  const roleSave=await f.roles.POST(new Request('https://test.local/api/roles',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'save',id:'role_test',name:'Test role',permissions:['products.view']})}));assert.equal(roleSave.status,200);
  assert.equal((await f.auth.POST(request({action:'owner-password',password:'LocalTest8!'}))).status,403,'hosting-owner recovery still requires actual hosting identity');
  f.sqlite.exec("UPDATE role_settings SET name='Limited' WHERE id='role_admin'");assert.equal((await f.roles.GET()).status,403);assert.equal((await f.notifications.GET()).status,403);assert.equal(permissions.can(await f.server.current(),'costs.view'),false);
  f.sqlite.exec("UPDATE members SET name='Admin' WHERE id='u1'");assert.equal((await f.roles.GET()).status,403,'staff display name never grants admin');
  f.sqlite.exec("UPDATE role_settings SET active=0 WHERE id='role_admin'");await assert.rejects(f.server.current(),e=>e.status===403);
 }finally{f.close();}
});

test('history summary respects every filter, all pages, cancellations, missing prices, item quantities and own-bill access',async()=>{
 const f=fixture();try{
  const now=Date.parse('2026-11-03T12:00:00+07:00'),items=JSON.stringify([{id:'p1',category:'Pillows',subcategory:'Normal',size:'M',qty:2,price:1000},{id:'p2',category:'Other',qty:3,price:2000}]);
  f.sqlite.prepare('INSERT INTO members(id,email,name,role,active) VALUES(?,?,?,?,1)').run('u2','other@example.test','Other','cashier');
  const insert=f.sqlite.prepare('INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,voided,amount_unknown,channel,archived) VALUES(?,?,?,?,?,10000,?,?,?,0,?,?,?,?)');
  const add=(id,patch={})=>insert.run(id,patch.created??now,patch.user??'u1','Test',patch.items??items,patch.discount??1000,patch.total??9000,'cash',patch.voided??0,patch.unknown??0,patch.channel??'store',patch.archived??0);
  for(let i=0;i<55;i++)add('summary-'+i);
  add('cancelled',{voided:1});add('missing',{unknown:1,total:777,discount:20,items:JSON.stringify([{id:'p1',category:'Pillows',subcategory:'Normal',size:'M',qty:4},{id:'p1',category:'Pillows',subcategory:'Normal',size:'M',qty:1,reward:true}])});
  add('other-user',{user:'u2'});add('online',{channel:'online'});add('archived',{archived:1});add('outside-date',{created:1});
  const query='view=history&from=2026-11-03&to=2026-11-03&channel=store&product=p1&category=Pillows&subcategory=Normal&size=M';
  const get=async(extra='')=>{const params=new URLSearchParams(query);for(const [key,value] of new URLSearchParams(extra.replace(/^&/,'')))params.set(key,value);const r=await f.pos.GET(new Request('https://test.local/api/pos?'+params));assert.equal(r.status,200);return r.json();};
  const first=await get();assert.equal(first.sales.length,50);assert.equal(first.historyTotal,58);
  const summary=first.historySummary;assert.equal(summary.total,58);assert.equal(summary.bills,57);assert.equal(summary.voided,1);assert.equal(summary.revenue,504000);assert.equal(summary.discounts,56020);assert.equal(summary.quantity,116);assert.equal(summary.rewardQuantity,1);assert.equal(summary.unknownBills,1);
  assert.deepEqual((await get('&page=1')).historySummary,summary);assert.deepEqual((await get('&summary=1')).historySummary,summary);
  const voids=(await get('&status=voided')).historySummary;assert.equal(voids.total,1);assert.equal(voids.revenue,0);assert.equal(voids.quantity,0);
  assert.equal((await get('&status=pending_slip')).historySummary.total,57);
  assert.equal((await get('&product=does-not-exist&category=Unknown')).historySummary.total,0);
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('own-only','Own slips','Test','["slips.own"]');f.sqlite.exec("UPDATE members SET role='own-only' WHERE id='u1'");
  const own=(await get()).historySummary;assert.equal(own.total,57);assert.equal(own.revenue,495000);assert.equal(own.quantity,114);
 }finally{f.close();}
});

function mcpRequest(body,identity=true){return new Request('https://test.local/mcp',{method:'POST',headers:{'Content-Type':'application/json',...(identity?{'oai-authenticated-user-id':'u1','oai-authenticated-user-email':'test@example.test'}:{})},body:JSON.stringify(body)});}
async function mcpCall(f,name,args={},identity=true){const r=await f.mcp.handleMcp(mcpRequest({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},identity));return r.json();}
test('MCP discovery has four bounded read-only tools and never requires or returns shop records',async()=>{
 const f=fixture();try{
  for(const method of ['server/discover','initialize','tools/list','ping']){const r=await f.mcp.handleMcp(mcpRequest({jsonrpc:'2.0',id:'metadata',method},false));assert.equal(r.status,200);const d=await r.json();assert.equal(d.id,'metadata');if(method==='tools/list'){assert.equal(d.result.tools.length,4);assert.ok(d.result.tools.every(t=>t.annotations.readOnlyHint&&!t.annotations.destructiveHint));}}
  assert.equal(f.calls.length,0);const unknown=await f.mcp.handleMcp(mcpRequest({jsonrpc:'2.0',id:1,method:'delete/everything'}));assert.equal((await unknown.json()).error.code,-32601);
  const huge=await f.mcp.handleMcp(mcpRequest({jsonrpc:'2.0',id:1,method:'ping',payload:'x'.repeat(33000)}));assert.equal(huge.status,413);
 }finally{f.close();}
});
test('MCP verifies caller mapping, permission, cost access and immediate revocation without accepting a browser session',async()=>{
 const f=fixture();try{
  assert.equal((await mcpCall(f,'low_stock',{},false)).result.isError,true);
  const cookieOnly=new Request('https://test.local/mcp',{method:'POST',headers:{'Content-Type':'application/json',Cookie:'wannabun_session='+token},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'low_stock',arguments:{}}})});assert.equal((await (await f.mcp.handleMcp(cookieOnly)).json()).result.isError,true);
  assert.equal((await mcpCall(f,'low_stock',{role:'owner'})).result.isError,true);
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('mcp-limited','AI read','Test','["mcp.read","products.view"]');f.sqlite.exec("UPDATE members SET role='mcp-limited' WHERE id='u1';UPDATE products SET cost=4567,min=12 WHERE id='p1'");
  const lookup=await mcpCall(f,'product_lookup',{search:'Pillow'});assert.equal(lookup.result.isError,false);assert.equal(Object.hasOwn(lookup.result.structuredContent.items[0],'cost_satang'),false);
  assert.equal((await mcpCall(f,'product_lookup',{search:'Pillow',include_costs:true})).result.isError,true);assert.equal((await mcpCall(f,'sales_summary')).result.isError,true);
  const low=await mcpCall(f,'low_stock',{limit:1});assert.equal(low.result.structuredContent.items[0].shortfall_to_threshold,2);
  f.sqlite.prepare("UPDATE role_settings SET permissions=? WHERE id='mcp-limited'").run('["mcp.read","products.view","costs.view"]');assert.equal((await mcpCall(f,'product_lookup',{search:'Pillow',include_costs:true})).result.structuredContent.items[0].cost_satang,4567);
  f.sqlite.prepare("UPDATE role_settings SET permissions=? WHERE id='mcp-limited'").run('["products.view"]');assert.equal((await mcpCall(f,'low_stock')).result.isError,true);
  f.sqlite.exec("UPDATE members SET active=0 WHERE id='u1'");assert.equal((await mcpCall(f,'low_stock')).result.isError,true);
 }finally{f.close();}
});
test('MCP summary and pending orders are accurate, limited, private and cannot mutate business data',async()=>{
 const f=fixture();try{
  const created=Date.parse('2026-11-03T12:00:00+07:00'),items=JSON.stringify([{id:'p1',qty:1,category:'Pillows',cost:5000}]);
  const insert=f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,voided,amount_unknown,channel,customer_name,shipping_address) VALUES(?,?,'u1','Test',?,10000,1000,9000,'transfer',0,?,?,'online','SECRET CUSTOMER','SECRET ADDRESS')");
  insert.run('mcp-ok',created,items,0,0);insert.run('mcp-void',created,items,1,0);insert.run('mcp-unknown',created,items,0,1);
  const result=(await mcpCall(f,'sales_summary',{from:'2026-11-03',to:'2026-11-03',category:'Pillows',channel:'online'})).result;
  assert.equal(result.isError,false);assert.equal(result.structuredContent.totals.net_sales_satang,9000);assert.equal(result.structuredContent.totals.matched_bills,3);assert.equal(result.structuredContent.totals.cancelled_bills,1);assert.equal(result.structuredContent.totals.incomplete_price_bills,1);assert.equal(result.structuredContent.totals.discount_satang,2000);
  const pending=(await mcpCall(f,'pending_orders',{from:'2026-11-03',to:'2026-11-03',status:'pending_shipping',limit:1})).result;assert.equal(pending.structuredContent.items.length,1);assert.equal(pending.structuredContent.has_more,true);assert.ok(!JSON.stringify(pending).includes('SECRET'));
  for(const a of [{from:'2024-01-01',to:'2026-11-03'},{from:'2026-02-30',to:'2026-11-03'},{from:'2026-11-04',to:'2026-11-03'}])assert.equal((await mcpCall(f,'sales_summary',a)).result.isError,true);
  assert.equal((await mcpCall(f,'pending_orders',{limit:101})).result.isError,true);assert.equal((await mcpCall(f,'product_lookup',{search:'%'})).result.isError,true);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n,3);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);assert.ok(f.sqlite.prepare("SELECT COUNT(*) n FROM audit WHERE action='MCP อ่านข้อมูล'").get().n>0);
 }finally{f.close();}
});

test('MCP permits a verified hosting owner with a different site-scoped ID only when the configured owner and shop owner match',async()=>{
 const f=fixture();try{
  f.sqlite.exec("INSERT INTO shop(id,owner,name) VALUES(1,'u1','Test shop')");
  const request=(email='test@example.test')=>new Request('https://test.local/mcp',{method:'POST',headers:{'Content-Type':'application/json','oai-authenticated-user-id':'new-site-scoped-id','oai-authenticated-user-email':email},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'low_stock',arguments:{}}})});
  assert.equal((await (await f.mcp.handleMcp(request())).json()).result.isError,true);
  f.env.OWNER_EMAIL='test@example.test';assert.equal((await (await f.mcp.handleMcp(request())).json()).result.isError,false);
  assert.equal((await (await f.mcp.handleMcp(request('outsider@example.test'))).json()).result.isError,true);
  f.sqlite.exec("UPDATE members SET active=0 WHERE id='u1'");assert.equal((await (await f.mcp.handleMcp(request())).json()).result.isError,true);
 }finally{f.close();}
});

test('in-app automatic summary calculates current/previous periods and ranks products without exposing customer data or costs',async()=>{
 const f=fixture();try{
  const now=Date.parse('2026-11-03T12:00:00+07:00'),before=now-86400000,items=JSON.stringify([{id:'p1',name:'Pillow',qty:2,cost:4321},{id:'gift',name:'Gift',qty:5,reward:true,cost:123}]);
  const add=f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,voided,amount_unknown,channel,customer_name,shipping_address) VALUES(?,?,'u1','Test',?,10000,1000,?,'transfer',0,?,?,'online','PRIVATE CUSTOMER','PRIVATE ADDRESS')");
  add.run('sum-now',now,items,9000,0,0);add.run('sum-unknown',now,items,777,0,1);add.run('sum-cancelled',now,items,9000,1,0);add.run('sum-before',before,items,4500,0,0);
  f.sqlite.exec("UPDATE products SET stock=1,min=3,cost=4321 WHERE id='p1'");
  const response=await f.summary.GET(new Request('https://test.local/api/summary?from=2026-11-03&to=2026-11-03&channel=online'));assert.equal(response.status,200);const d=await response.json();assert.equal(d.totals.revenue,9000);assert.equal(d.totals.known_bills,1);assert.equal(d.totals.average,9000);assert.equal(d.totals.bills,2);assert.equal(d.totals.cancelled,1);assert.equal(d.totals.unknown_bills,1);assert.equal(d.totals.quantity,4);assert.equal(d.previous.revenue,4500);assert.equal(d.changePercent,100);assert.equal(d.topProducts.length,1);assert.equal(d.topProducts[0].quantity,4);assert.equal(d.stock.low_stock,1);assert.equal(d.pending.pending_shipping,2);assert.equal(d.range.previousFrom,'2026-11-02');assert.equal(d.mode,'automatic');assert.ok(!JSON.stringify(d).includes('PRIVATE'));assert.ok(!JSON.stringify(d).includes('cost'));assert.equal(f.calls.filter(x=>x==='BATCH').length,1);
  const store=await f.summary.GET(new Request('https://test.local/api/summary?from=2026-11-03&to=2026-11-03&channel=store'));const empty=await store.json();assert.equal(empty.totals.revenue,0);assert.equal(empty.totals.average,null);assert.equal(empty.changePercent,null);assert.equal(empty.pending.pending_shipping,0);assert.equal(empty.stock.low_stock,1);
  const invalid=await f.summary.GET(new Request('https://test.local/api/summary?from=2026-02-30&to=2026-11-03'));assert.equal(invalid.status,400);
  const long=await f.summary.GET(new Request('https://test.local/api/summary?from=2024-01-01&to=2026-11-03'));assert.equal(long.status,400);
 }finally{f.close();}
});
test('automatic summary respects reports, stock and order permissions and has no side effects',async()=>{
 const f=fixture();try{
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('summary-reader','Summary reader','Test','["reports.view"]');f.sqlite.exec("UPDATE members SET role='summary-reader' WHERE id='u1'");
  const r=await f.summary.GET(new Request('https://test.local/api/summary'));assert.equal(r.status,200);const d=await r.json();assert.equal(d.stock,null);assert.equal(d.pending,null);assert.deepEqual(d.lowStock,[]);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM sales').get().n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM audit').get().n,0);
  f.sqlite.exec("UPDATE role_settings SET permissions='[]' WHERE id='summary-reader'");assert.equal((await f.summary.GET(new Request('https://test.local/api/summary'))).status,403);
 }finally{f.close();}
});

test('staff sessions resolve custom roles and revocation in a single database read',async()=>{
 const f=fixture();try{
  for(const role of ['cashier','manager','viewer']){f.sqlite.prepare("UPDATE members SET role=? WHERE id='u1'").run(role);f.calls.length=0;assert.equal((await f.server.current()).role,role);assert.equal(f.calls.length,1);}
  f.sqlite.prepare('INSERT INTO role_settings(id,name,description,permissions,active) VALUES(?,?,?,?,1)').run('fast-role','Fast role','Test','["products.view"]');f.sqlite.exec("UPDATE members SET role='fast-role' WHERE id='u1'");f.calls.length=0;assert.equal(permissions.can(await f.server.current(),'products.view'),true);assert.equal(f.calls.length,1);
  f.sqlite.exec("UPDATE role_settings SET permissions='[]' WHERE id='fast-role'");assert.equal(permissions.can(await f.server.current(),'products.view'),false);
  f.sqlite.exec("UPDATE role_settings SET active=0 WHERE id='fast-role'");f.calls.length=0;await assert.rejects(f.server.current(),e=>e.status===403);assert.equal(f.calls.length,1);
 }finally{f.close();}
});
test('non-catalog views avoid catalog reads and return fresh catalog when a product view is opened',async()=>{
 const f=fixture();try{
  for(const view of ['summary','crm','team','notifications','storage']){f.calls.length=0;const r=await f.pos.GET(new Request('https://test.local/api/pos?view='+view));assert.equal(r.status,200);const d=await r.json();assert.equal(d.products,undefined,view);assert.ok(!f.calls.some(sql=>sql.startsWith('SELECT * FROM products')||sql.startsWith('SELECT name FROM categories')),view);}
  f.calls.length=0;const summary=await f.pos.GET(new Request('https://test.local/api/pos?view=summary'));await summary.json();assert.equal(f.calls.length,1);
  const sell=await f.pos.GET(new Request('https://test.local/api/pos?view=sell'));assert.equal((await sell.json()).products.length,1);
 }finally{f.close();}
});
test('compact history preserves table amounts and cost permissions while full receipts and exports retain their details',async()=>{
 const f=fixture();try{
  const items=JSON.stringify([{id:'p1',name:'Original pillow',barcode:'PL-01',qty:2,price:19900,cost:1234,reward:false}]);
  f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,shipping_address,import_data) VALUES(?,?,'u1','Test',?,39800,0,39800,'cash',0,?,?)").run('compact-test',Date.now(),items,'Original shipping address',JSON.stringify({largeOriginal:'x'.repeat(10000)}));
  const read=async query=>{const r=await f.pos.GET(new Request('https://test.local/api/pos?'+query));assert.equal(r.status,200);return r.json();};
  const full=await read('view=history'),compact=await read('view=history&compact=1');assert.equal(compact.sales[0].total,full.sales[0].total);assert.equal(compact.sales[0].items[0].cost,1234);assert.equal(compact.sales[0].items[0].qty,2);assert.deepEqual(compact.historySummary,full.historySummary);assert.equal(Object.hasOwn(compact.sales[0],'import_data'),false);assert.equal(Object.hasOwn(compact.sales[0],'shipping_address'),false);
  const receipt=await read('receiptId=compact-test');assert.equal(receipt.sale.shipping_address,'Original shipping address');assert.equal(receipt.sale.items[0].name,'Original pillow');assert.ok(receipt.sale.import_data.includes('largeOriginal'));
  const exported=await read('view=history&compact=1&export=1');assert.equal(exported.sales[0].items[0].name,'Original pillow');
  f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");const hidden=await read('view=history&compact=1');assert.equal(Object.hasOwn(hidden.sales[0].items[0],'cost'),false);
 }finally{f.close();}
});

test('report covering index preserves date, cancellation, unknown prices and product filters',async()=>{
 const f=fixture();try{
  const created=Date.parse('2026-11-03T12:00:00+07:00'),items=JSON.stringify([{id:'p1',category:'Pillows',qty:1}]);
  const insert=f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,voided,amount_unknown,archived) VALUES(?,?,'u1','Test',?,10000,1000,9000,?,0,?,?,?)");
  insert.run('report-cash',created,items,'cash',0,0,0);insert.run('report-transfer',created,items,'transfer',0,0,0);insert.run('report-unknown',created,items,'card',0,1,0);insert.run('report-cancelled',created,items,'cash',1,0,0);insert.run('report-archived',created,items,'cash',0,0,1);insert.run('report-other-day',created-86400000,items,'cash',0,0,0);
  let reportSql;const prepare=f.env.DB.prepare;f.env.DB.prepare=sql=>{if(sql.startsWith('SELECT COUNT(*) bills'))reportSql=sql;return prepare(sql);};
  f.calls.length=0;const r=await f.pos.GET(new Request('https://test.local/api/pos?view=reports&from=2026-11-03&to=2026-11-03'));assert.equal(r.status,200);const d=await r.json();assert.equal(d.stats.bills,3);assert.equal(d.stats.revenue,18000);assert.equal(d.stats.discounts,3000);assert.equal(d.stats.unknownBills,1);assert.equal(d.stats.cash,9000);assert.equal(d.stats.transfer,9000);assert.equal(d.stats.card,0);
  const sql=reportSql;const plan=f.sqlite.prepare('EXPLAIN QUERY PLAN '+sql).all(created-43200000,created+43200000).map(row=>row.detail).join(' ');assert.match(plan,/sales_report_cover/);
  const filtered=await (await f.pos.GET(new Request('https://test.local/api/pos?view=reports&from=2026-11-03&to=2026-11-03&category=Other'))).json();assert.equal(filtered.stats.revenue,0);
 }finally{f.close();}
});

function bootstrapLogin(pw='test-password'){return new Request('https://test.local/api/auth',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({action:'login',username:'testuser',password:pw,bootstrap:true})});}
test('login can return the fresh shop in its existing response without exposing costs or credentials to cashier',async()=>{
 const f=fixture();try{
  f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1';UPDATE products SET cost=4321");
  const r=await f.auth.POST(bootstrapLogin());assert.equal(r.status,200);assert.match(r.headers.get('Set-Cookie'),/HttpOnly/);assert.match(r.headers.get('Cache-Control'),/no-store/);
  const d=await r.json();assert.equal(d.ok,true);assert.equal(d.bootstrap.user.userId,'u1');assert.equal(d.bootstrap.user.role,'cashier');assert.equal(d.bootstrap.products.length,1);assert.equal(d.bootstrap.products[0].cost,undefined);assert.ok(d.bootstrap.offers.loyalty);
  for(const key of ['hash','salt','password_cipher','sessionToken'])assert.equal(Object.hasOwn(d.bootstrap.user,key),false);
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_sessions').get().n,2);
  const wrong=await f.auth.POST(bootstrapLogin('wrong-password'));assert.equal(wrong.status,401);assert.equal((await wrong.json()).bootstrap,undefined);
 }finally{f.close();}
});
test('HTTP query and headers cannot inject the internal fresh-session bootstrap credential',async()=>{
 const f=fixture();try{
  const r=await f.auth.POST(bootstrapLogin()),fresh=r.headers.get('Set-Cookie').match(/wannabun_session=([a-f0-9]+)/)[1];
  f.sqlite.prepare('UPDATE auth_sessions SET expires=0 WHERE hash=?').run(sessionHash);
  const forged=await f.pos.GET(new Request('https://test.local/api/pos?view=sell&sessionToken='+fresh,{headers:{cookie:'wannabun_session='+fresh,'x-session-token':fresh}}));assert.equal(forged.status,401);
  assert.equal((await f.pos.readPos(new Request('https://test.local/api/pos?view=sell'),{sessionToken:fresh})).status,200);
  f.sqlite.exec("UPDATE members SET active=0 WHERE id='u1'");assert.equal((await f.pos.readPos(new Request('https://test.local/api/pos?view=sell'),{sessionToken:fresh})).status,401);
 }finally{f.close();}
});
test('a shop bootstrap failure still issues a valid login session for the normal retry path',async()=>{
 const f=fixture();try{
  f.pos.readPos=async()=>{throw Error('temporary read failure');};const r=await f.auth.POST(bootstrapLogin());assert.equal(r.status,200);assert.match(r.headers.get('Set-Cookie'),/wannabun_session=/);const d=await r.json();assert.equal(d.ok,true);assert.equal(d.bootstrap,undefined);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM auth_sessions').get().n,2);
 }finally{f.close();}
});

test('Custom checkout requires a PDF before recording the sale or deducting stock',async()=>{
 const f=fixture();
 try{
  f.sqlite.exec("UPDATE products SET subcategory=' Custom ',image='/catalog/PL-01.jpg' WHERE id='p1'");
  const bill={action:'sale',id:'custom-pdf-test',items:[{id:'p1',qty:1,price:19900}],discount:0,method:'cash',received:20000};
  const uploaded=new Map();
  f.env.BUCKET={async put(key,body){uploaded.set(key,Buffer.from(body));},async delete(key){uploaded.delete(key);}};
  const submit=file=>{
   const form=new FormData();
   form.set('payload',JSON.stringify(bill));
   form.set('customPdf',file);
   return f.pos.POST(new Request('https://test.local/api/pos',{method:'POST',headers:{Origin:'https://test.local'},body:form}));
  };
  assert.equal((await writePOS(f,bill)).status,400);
  assert.equal((await submit(new File(['not a PDF'],'design.pdf'))).status,400);
  assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS count FROM sales').get().count,0);
  const pdf=new File(['%PDF-1.7\n%%EOF\n'],'design.pdf',{type:'application/pdf'});
  assert.equal((await submit(pdf)).status,200);
  assert.equal((await submit(pdf)).status,200);
  assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,9);
  const receipt=await (await f.pos.GET(new Request('https://test.local/api/pos?receiptId='+bill.id))).json();
  assert.equal(receipt.sale.items[0].image,'/catalog/PL-01.jpg');
  assert.equal(uploaded.size,1);
  assert.equal(uploaded.get(receipt.sale.items[0].custom_pdf).toString(),await pdf.text());
 }finally{f.close();}
});

test('history search applies to sales, summary, quantities and export',async()=>{
 const f=fixture();
 try{
  f.sqlite.exec(`INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,customer_name,tracking) VALUES('search-a',1000,'u1','Test','[{"id":"p1","name":"Pillow","qty":2,"price":100}]',200,0,200,'cash',200,0,'Test Customer','TRACK-ONE'),('search-b',2000,'u1','Test','[{"id":"p1","name":"Pillow","qty":1,"price":100}]',100,0,100,'cash',100,0,'Other','TRACK-TWO');`);
  async function get(q){const r=await f.pos.GET(new Request('https://test.local/api/pos?view=history&'+q));assert.equal(r.status,200);return r.json()}
  const sales=await get('q=track-one');assert.equal(sales.sales.length,1);assert.equal(sales.historySummary.total,1);assert.equal(sales.historySummary.quantity,2);
  const quantity=await get('summary=1&q=Test%20Customer');assert.equal(quantity.productSales[0].quantity,2);
  const exportResult=await get('export=1&q=track-one');assert.equal(exportResult.sales.length,1);
  const bill=f.sqlite.prepare("SELECT bill_no FROM sales WHERE id='search-a'").get().bill_no;
  assert.equal((await get('q='+encodeURIComponent(bill))).historySummary.total,1);
 }finally{f.close();}
});

test('document API enforces scoped field permissions and immediate revocation',async()=>{
 const f=fixture();try{
 f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,channel,shipping_address,tracking) VALUES('doc-test',1,'other','Test','[]',0,0,0,'cash',0,'online','Original','')").run();
 const set=ps=>{f.sqlite.prepare("INSERT INTO role_settings(id,name,description,permissions,active) VALUES('role_docs','Documents','',?,1) ON CONFLICT(id) DO UPDATE SET permissions=excluded.permissions").run(JSON.stringify(ps));f.sqlite.prepare("UPDATE members SET role='role_docs' WHERE id='u1'").run();};
 const post=b=>f.pos.POST(new Request('https://test.local/api/pos',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify({id:'doc-test',...b})}));
 set(['sales.view','shipping.tracking.all']);
 assert.equal((await post({action:'shipping',version:0,shippingAddress:'Original',tracking:'NEW',shipped:false})).status,200);
 assert.equal((await post({action:'shipping',version:1,shippingAddress:'Forged',tracking:'NEW',shipped:false})).status,403);
 assert.equal(f.sqlite.prepare("SELECT shipping_address FROM sales WHERE id='doc-test'").get().shipping_address,'Original');
 assert.equal((await post({action:'production-printed'})).status,403);
 set(['sales.view','production.own']);assert.equal((await post({action:'production-printed'})).status,403);
 set(['sales.view','production.all']);assert.equal((await post({action:'production-printed'})).status,200);
 set(['sales.view','sales.create','sales.void']);assert.equal((await post({action:'shipping',version:1,shippingAddress:'Original',tracking:'DENIED',shipped:false})).status,403);
 }finally{f.close();}
});

function approvalPost(f,body){return f.approvals.POST(new Request('https://test.local/api/order-approvals',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify(body)}));}
function docPost(f,body){return f.pos.POST(new Request('https://test.local/api/pos',{method:'POST',headers:{Origin:'https://test.local','Content-Type':'application/json'},body:JSON.stringify(body)}));}
function addApprovalSale(f,id='approval-sale'){f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,change,channel,shipping_address) VALUES(?,1,'u1','Staff','[]',0,0,0,'cash',0,'online','Original')").run(id);}
test('first save is immediate; correction waits for Admin and cannot be self-approved',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");
 let r=await docPost(f,{action:'shipping',id:'approval-sale',version:0,shippingAddress:'Original',tracking:'FIRST',shipped:false});assert.equal(r.status,200);
 r=await docPost(f,{action:'shipping',id:'approval-sale',version:1,shippingAddress:'Original',tracking:'CORRECTED',shipped:false,reason:'เลขผิด'});assert.equal(r.status,200);const pending=await r.json();assert.equal(pending.pendingApproval,true);assert.equal(f.sqlite.prepare("SELECT tracking FROM sales WHERE id='approval-sale'").get().tracking,'FIRST');
 assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,403);
 assert.equal((await f.approvals.GET()).status,403);let list=await (await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=approval-sale'))).json();assert.equal(list.pending,1);assert.equal(Object.hasOwn(list.requests[0].before,'items'),false);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,200);assert.equal(f.sqlite.prepare("SELECT tracking FROM sales WHERE id='approval-sale'").get().tracking,'CORRECTED');
 assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,409);
}finally{f.close();}});
test('rejected edits and stale approvals never change current data; request visibility is private',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");let r=await docPost(f,{action:'order-details',id:'approval-sale',customerName:'Requested',reason:'แก้ชื่อ'});const p=await r.json();
 const user=await f.server.current();const sale=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();await f.approvalService.queueOrderChange({...user,userId:'other',displayName:'Other'},sale,'shipping',{address:'Other',tracking:'',shipped:false},'other request');assert.equal((await f.approvals.GET()).status,403);const own=await (await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=approval-sale'))).json();assert.equal(own.requests.length,2);f.sqlite.exec("INSERT INTO role_settings(id,name,description,permissions,active) VALUES('admin','Admin','Test admin','[]',1); UPDATE members SET role='admin' WHERE id='u1'");assert.equal((await f.approvals.GET()).status,200);f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await f.approvals.GET()).status,200);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'; UPDATE sales SET customer_name='New current' WHERE id='approval-sale'");assert.equal((await approvalPost(f,{action:'approve',id:p.requestId})).status,409);assert.equal(f.sqlite.prepare("SELECT customer_name FROM sales WHERE id='approval-sale'").get().customer_name,'New current');assert.equal((await approvalPost(f,{action:'reject',id:p.requestId,note:'ข้อมูลเปลี่ยนแล้ว'})).status,200);assert.equal(f.sqlite.prepare("SELECT status FROM order_change_requests WHERE id=?").get(p.requestId).status,'rejected');
}finally{f.close();}});
test('concurrent decisions apply once and legacy edit permissions still require approval',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE members SET role='manager' WHERE id='u1'");const r=await docPost(f,{action:'shipping',id:'approval-sale',version:0,shippingAddress:'Changed',tracking:'',shipped:false,reason:'ที่อยู่ผิด'});const p=await r.json();assert.equal(p.pendingApproval,true);f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");const results=await Promise.all([approvalPost(f,{action:'approve',id:p.requestId}),approvalPost(f,{action:'approve',id:p.requestId})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.sqlite.prepare("SELECT shipping_version FROM sales WHERE id='approval-sale'").get().shipping_version,1);
}finally{f.close();}});
test('void approval restores stock once; initial-save locks survive clearing existing data',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.prepare("UPDATE sales SET items=?,stock_applied=1,tracking='OLD' WHERE id='approval-sale'").run(JSON.stringify([{id:'p1',qty:2}]));
 assert.equal((await docPost(f,{action:'shipping',id:'approval-sale',version:0,shippingAddress:'Original',tracking:'',shipped:false})).status,200);
 f.sqlite.exec("UPDATE members SET role='manager' WHERE id='u1'");const refill=await (await docPost(f,{action:'shipping',id:'approval-sale',version:1,shippingAddress:'Original',tracking:'REFILL',shipped:false,reason:'เติมหลังล้าง'})).json();assert.equal(refill.pendingApproval,true);
 const pending=await (await docPost(f,{action:'void',id:'approval-sale',reason:'ยกเลิกโดยขออนุมัติ'})).json();assert.equal(pending.pendingApproval,true);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,200);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,12);assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,409);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,12);
}finally{f.close();}});

test('address approval stays valid when tracking is saved independently',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");
 const pending=await(await docPost(f,{action:'shipping',part:'address',id:'approval-sale',expected:'Original',shippingAddress:'New address',reason:'แก้ที่อยู่'})).json();assert.equal(pending.pendingApproval,true);
 assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'',tracking:'FIRST-TRACKING',shippingAddress:'INJECTED'})).status,200);
 let sale=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.equal(sale.shipping_address,'Original');assert.equal(sale.tracking,'FIRST-TRACKING');
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:pending.requestId})).status,200);sale=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.equal(sale.shipping_address,'New address');assert.equal(sale.tracking,'FIRST-TRACKING');
}finally{f.close();}});
test('address and tracking corrections create separate independently approvable requests',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE sales SET tracking='OLD' WHERE id='approval-sale';UPDATE members SET role='cashier' WHERE id='u1'");
 const address=await(await docPost(f,{action:'shipping',part:'address',id:'approval-sale',expected:'Original',shippingAddress:'New address',reason:'แก้ที่อยู่'})).json();
 const tracking=await(await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'OLD',tracking:'NEW',reason:'แก้เลข'})).json();assert.equal(address.pendingApproval,true);assert.equal(tracking.pendingApproval,true);assert.notEqual(address.requestId,tracking.requestId);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:address.requestId})).status,200);assert.equal((await approvalPost(f,{action:'approve',id:tracking.requestId})).status,200);
 const s=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.equal(s.shipping_address,'New address');assert.equal(s.tracking,'NEW');
}finally{f.close();}});
test('tracking permissions and stale checks stay scoped and shipped bills cannot lose tracking',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.prepare("INSERT INTO role_settings(id,name,description,permissions,active) VALUES('role_tracking','Tracking','',?,1)").run(JSON.stringify(['sales.view','shipping.tracking.all']));f.sqlite.exec("UPDATE members SET role='role_tracking' WHERE id='u1'");
 assert.equal((await docPost(f,{action:'shipping',part:'address',id:'approval-sale',expected:'Original',shippingAddress:'Forbidden'})).status,403);
 assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'stale',tracking:'NEW'})).status,409);
 assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'',tracking:'NEW'})).status,200);
 f.sqlite.exec("UPDATE sales SET shipped_at=1 WHERE id='approval-sale'");assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'NEW',tracking:'',reason:'clear'})).status,400);
}finally{f.close();}});

test('saving tracking marks shipped without separate status permission and keeps original shipped time',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.prepare("INSERT INTO role_settings(id,name,description,permissions,active) VALUES('role_trackonly','Track only','',?,1)").run(JSON.stringify(['sales.view','shipping.tracking.all']));f.sqlite.exec("UPDATE members SET role='role_trackonly' WHERE id='u1'");
 let r=await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'',tracking:'AUTO-1'});assert.equal(r.status,200);let s=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.ok(s.shipped_at>0);assert.equal(s.document_locks&6,6);assert.equal(s.shipping_address,'Original');const firstTime=s.shipped_at;
 r=await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'AUTO-1',tracking:'AUTO-1'});assert.equal(r.status,200);assert.equal(f.sqlite.prepare("SELECT shipped_at FROM sales WHERE id='approval-sale'").get().shipped_at,firstTime);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'AUTO-1',tracking:'AUTO-2'})).status,200);assert.equal(f.sqlite.prepare("SELECT shipped_at FROM sales WHERE id='approval-sale'").get().shipped_at,firstTime);
}finally{f.close();}});
test('tracking correction only becomes shipped after approval',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE sales SET tracking='OLD' WHERE id='approval-sale';UPDATE members SET role='cashier' WHERE id='u1'");
 const p=await(await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'OLD',tracking:'CORRECTED',reason:'เลขผิด'})).json();assert.equal(p.pendingApproval,true);let s=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.equal(s.tracking,'OLD');assert.equal(s.shipped_at,null);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:p.requestId})).status,200);s=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get();assert.equal(s.tracking,'CORRECTED');assert.ok(s.shipped_at>0);
}finally{f.close();}});
test('legacy unshipped tracking can be saved to ship; an admin status reset still requires approval',async()=>{const f=fixture();try{
 addApprovalSale(f);f.sqlite.exec("UPDATE sales SET tracking='LEGACY' WHERE id='approval-sale';UPDATE members SET role='cashier' WHERE id='u1'");assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'LEGACY',tracking:'LEGACY'})).status,200);assert.ok(f.sqlite.prepare("SELECT shipped_at FROM sales WHERE id='approval-sale'").get().shipped_at);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await docPost(f,{action:'shipping',part:'status',id:'approval-sale',expected:true,shipped:false})).status,200);f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");const p=await(await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'LEGACY',tracking:'LEGACY',reason:'ขอจัดส่งใหม่'})).json();assert.equal(p.pendingApproval,true);assert.equal(f.sqlite.prepare("SELECT shipped_at FROM sales WHERE id='approval-sale'").get().shipped_at,null);
}finally{f.close();}});

function itemFixture(){const f=fixture();const items=[{id:'p1',name:'Original pillow',barcode:'PL-01',category:'Pillows',subcategory:'Normal',size:'S',price:10000,cost:2000,qty:2}];f.sqlite.prepare("INSERT INTO customers(id,name,phone,points,created,updated) VALUES('edit-customer','Buyer','',11,1,1)").run();f.sqlite.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,customer_id,customer_name,points_earned,loyalty_snapshot,production_printed_at) VALUES('edit-sale',1,'u1','Test',?,20000,1000,19000,'cash',20000,1000,'edit-customer','Buyer',1,?,10)").run(JSON.stringify(items),JSON.stringify({enabled:1,spend:10000,points:1}));return f;}
const itemBody=(qty=3)=>({id:'edit-sale',expectedRevision:0,discount:1000,items:[{id:'p1',qty,price:10000,sourceIndex:0}],reason:'ปรับจำนวนตามตกลง'});
async function itemPreview(f,b){const r=await docPost(f,{action:'order-items-preview',...b});assert.equal(r.status,200,await r.clone().text());return (await r.json()).plan;}
test('item edits update inventory totals points receipts reports and payment difference once',async()=>{const f=itemFixture();try{
 const b=itemBody(),plan=await itemPreview(f,b);assert.equal(plan.total,29000);assert.equal(plan.pointsDelta,1);assert.equal(plan.amountDue,10000);assert.equal(plan.stock[0].stockAfter,9);assert.equal(Object.hasOwn(plan.items[0],'cost'),false);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);
 assert.equal((await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).status,200);const s=f.sqlite.prepare("SELECT * FROM sales WHERE id='edit-sale'").get();assert.equal(s.total,29000);assert.equal(s.order_revision,1);assert.equal(s.paid_amount,19000);assert.equal(s.points_earned,2);assert.equal(s.production_printed_at,null);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,9);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='edit-customer'").get().points,12);assert.equal(JSON.parse(s.items)[0].cost,2000);
 const receipt=await(await f.pos.GET(new Request('https://test.local/api/pos?receiptId=edit-sale'))).json();assert.equal(receipt.sale.items[0].qty,3);assert.equal(receipt.sale.total,29000);const history=await(await f.pos.GET(new Request('https://test.local/api/pos?view=history&compact=1&summary=0'))).json();assert.equal(history.historySummary.revenue,29000);assert.equal(history.sales[0].paid_amount,19000);
 assert.equal((await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).status,409);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,9);
 assert.equal((await docPost(f,{action:'void',id:'edit-sale',reason:'ยกเลิกหลังแก้'})).status,200);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,12);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='edit-customer'").get().points,10);
}finally{f.close();}});
test('staff item corrections wait for approval; history redacts costs and rejection is inert',async()=>{const f=itemFixture();try{
 f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");const b=itemBody(1),plan=await itemPreview(f,b);assert.equal(plan.refundDue,10000);const request=await(await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).json();assert.equal(request.pendingApproval,true);assert.equal(f.sqlite.prepare("SELECT total FROM sales WHERE id='edit-sale'").get().total,19000);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);assert.equal((await approvalPost(f,{action:'approve',id:request.requestId})).status,403);
 const history=await(await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=edit-sale'))).json();assert.equal(history.requests[0].kind,'order-items');assert.equal(Object.hasOwn(history.requests[0].before.items[0],'cost'),false);assert.equal(Object.hasOwn(history.requests[0].after.items[0],'cost'),false);assert.equal(Object.hasOwn(history.requests[0].after,'input'),false);
 f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'reject',id:request.requestId,note:'ไม่ผ่าน'})).status,200);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='edit-customer'").get().points,11);
}finally{f.close();}});
test('concurrent item approvals apply a single inventory and points delta',async()=>{const f=itemFixture();try{
 f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");const b=itemBody(),plan=await itemPreview(f,b),p=await(await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).json();f.sqlite.exec("UPDATE members SET role='owner' WHERE id='u1'");const results=await Promise.all([approvalPost(f,{action:'approve',id:p.requestId}),approvalPost(f,{action:'approve',id:p.requestId})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,9);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='edit-customer'").get().points,12);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM points_ledger WHERE kind LIKE 'order_edit:%'").get().n,1);
}finally{f.close();}});
test('approval fails atomically when stock or reclaimable points are no longer sufficient',async()=>{const f=itemFixture();try{
 f.sqlite.exec("UPDATE members SET role='cashier' WHERE id='u1'");const b=itemBody(20);assert.equal((await docPost(f,{action:'order-items-preview',...b})).status,409);const reduced=itemBody(1),plan=await itemPreview(f,reduced),p=await(await docPost(f,{action:'order-items',...reduced,quoteHash:plan.quoteHash})).json();f.sqlite.exec("UPDATE customers SET points=0,version=version+1 WHERE id='edit-customer';UPDATE members SET role='owner' WHERE id='u1'");assert.equal((await approvalPost(f,{action:'approve',id:p.requestId})).status,409);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);assert.equal(f.sqlite.prepare("SELECT total FROM sales WHERE id='edit-sale'").get().total,19000);assert.equal(f.sqlite.prepare("SELECT status FROM order_change_requests WHERE id=?").get(p.requestId).status,'pending');
}finally{f.close();}});
test('shipped item edits require physical-stock confirmation and preserve shipment history',async()=>{const f=itemFixture();try{
 f.sqlite.exec("UPDATE sales SET shipped_at=1234,tracking='TRACKED' WHERE id='edit-sale'");const b=itemBody(),plan=await itemPreview(f,b);assert.equal((await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).status,400);assert.equal((await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash,confirmShipped:true})).status,200);const s=f.sqlite.prepare("SELECT * FROM sales WHERE id='edit-sale'").get();assert.equal(s.shipped_at,1234);assert.equal(s.tracking,'TRACKED');assert.equal(s.production_printed_at,10);
}finally{f.close();}});
test('historical corrections never apply inventory or points and retain unknown payment status',async()=>{const f=itemFixture();try{
 f.sqlite.exec("UPDATE sales SET import_source='Old orders',stock_applied=0,points_earned=0,received=NULL WHERE id='edit-sale'");const b=itemBody(),plan=await itemPreview(f,b);assert.equal(plan.paidAmount,null);assert.equal(plan.stock.length,0);assert.equal(plan.pointsEarned,0);assert.equal((await docPost(f,{action:'order-items',...b,quoteHash:plan.quoteHash})).status,200);assert.equal(f.sqlite.prepare("SELECT stock FROM products WHERE id='p1'").get().stock,10);assert.equal(f.sqlite.prepare("SELECT points FROM customers WHERE id='edit-customer'").get().points,11);
}finally{f.close();}});
test('direct name address tracking edits have per-field before-after history',async()=>{const f=fixture();try{
 addApprovalSale(f);assert.equal((await docPost(f,{action:'order-details',id:'approval-sale',customerName:'Updated name',expectedName:'',reason:'แก้ชื่อ'})).status,200);assert.equal((await docPost(f,{action:'shipping',part:'address',id:'approval-sale',expected:'Original',shippingAddress:'New address',reason:'แก้ที่อยู่'})).status,200);assert.equal((await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'',tracking:'NEW',reason:'ส่งสินค้า'})).status,200);
 const history=await(await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=approval-sale'))).json();assert.equal(history.requests.length,3);assert.ok(history.requests.every(r=>r.status==='approved'&&r.decision_by));const address=history.requests.find(r=>r.kind==='shipping-address');assert.equal(address.before.shipping_address,'Original');assert.equal(address.after.address,'New address');
}finally{f.close();}});

test('per-section histories separate address tracking and recipient changes, including legacy combined requests',async()=>{const f=fixture();try{
 addApprovalSale(f);await docPost(f,{action:'order-details',id:'approval-sale',customerName:'Recipient',reason:'แก้ผู้รับ'});await docPost(f,{action:'shipping',part:'address',id:'approval-sale',expected:'Original',shippingAddress:'Address new',reason:'แก้ที่อยู่'});await docPost(f,{action:'shipping',part:'tracking',id:'approval-sale',expected:'',tracking:'TRACK',reason:'ส่งแล้ว'});
 const get=async part=>{const r=await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=approval-sale&part='+part));assert.equal(r.status,200);return r.json();};
 assert.deepEqual((await get('recipient')).requests.map(r=>r.kind),['order-details']);assert.deepEqual((await get('address')).requests.map(r=>r.kind),['shipping-address']);assert.deepEqual((await get('tracking')).requests.map(r=>r.kind),['shipping-tracking']);assert.equal((await get('items')).requests.length,0);
 const sale=f.sqlite.prepare("SELECT * FROM sales WHERE id='approval-sale'").get(),user=await f.server.current();await f.approvalService.queueOrderChange(user,sale,'shipping',{address:'Address legacy',tracking:'TRACK',shipped:true},'legacy address only');assert.equal((await get('address')).requests.length,2);assert.equal((await get('tracking')).requests.length,1);
 assert.equal((await f.approvals.GET(new Request('https://test.local/api/order-approvals?part=address'))).status,400);assert.equal((await f.approvals.GET(new Request('https://test.local/api/order-approvals?saleId=approval-sale&part=unknown'))).status,400);
}finally{f.close();}});
