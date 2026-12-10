// Isolated local fixtures only; no production transactions or outgoing mail.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:5173';let cookie='';
async function request(path,body){const r=await fetch(base+path,{headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});const data=await r.json();if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return {status:r.status,data};}
async function api(path,body,status=200){const r=await request(path,body);assert.equal(r.status,status,JSON.stringify(r.data));return r.data;}
await api('/api/auth',{action:'login',username:'owner',password:'LocalTest8!'});
for(const p of (await api('/api/crm?mode=offers&manage=1')).promotions)await api('/api/crm',{action:'promotion',...p,active:false});
const makeProduct=async(stock=5)=>(await api('/api/pos',{action:'product',product:{name:'Checkout audit '+crypto.randomUUID(),barcode:'AUD-'+crypto.randomUUID(),category:'Local audit',price:10000,cost:2000,stock,min:0}})).product;
const sale=(p,extra={})=>({action:'sale',id:'AUD-'+crypto.randomUUID(),items:[{id:p.id,qty:1,price:p.price}],discount:0,method:'transfer',received:p.price,...extra});
const getProduct=async p=>(await api('/api/pos?productId='+p.id)).product;
const receipt=async id=>(await api('/api/pos?receiptId='+id)).sale;
const p=await makeProduct(1),a=sale(p),b=sale(p);
const race=await Promise.all([request('/api/pos',a),request('/api/pos',b)]);assert.equal(race.filter(r=>r.status===200).length,1);assert.equal((await getProduct(p)).stock,0);
const winner=race[0].status===200?a:b,loser=winner===a?b:a;
assert.equal((await api('/api/pos?saleId='+loser.id)).sale,null);await api('/api/pos',winner);assert.equal((await getProduct(p)).stock,0);
const voids=await Promise.all([request('/api/pos',{action:'void',id:winner.id,reason:'Local audit'}),request('/api/pos',{action:'void',id:winner.id,reason:'Local audit duplicate'})]);assert.equal(voids.filter(r=>r.status===200).length,1);assert.equal((await getProduct(p)).stock,1);assert.equal((await receipt(winner.id)).voided,1);
console.log('PASS concurrent checkout prevents overselling; retries deduct once; concurrent void restores once; rejected bill absent');
const payment=await makeProduct(10);
await api('/api/pos',sale(payment,{method:'cash',received:9999}),400);await api('/api/pos',sale(payment,{method:'invalid'}),400);
await api('/api/pos',sale(payment,{items:[{id:payment.id,qty:1,price:9999}]}),409);await api('/api/pos',sale(payment,{discount:10001}),400);await api('/api/pos',sale(payment,{items:[{id:payment.id,qty:0,price:10000}]}),400);
assert.equal((await getProduct(payment)).stock,10);
for(const method of ['cash','card','transfer']){const bill=sale(payment,{method,discount:900,received:20000});await api('/api/pos',bill);const saved=await receipt(bill.id);assert.equal(saved.total,9100);assert.equal(saved.received,method==='cash'?20000:9100);assert.equal(saved.change,method==='cash'?10900:0);}
console.log('PASS cash/card/transfer, manual discounts, exact receipt totals/change; invalid inputs roll back without stock loss');
const q=await makeProduct(5),duplicate=sale(q);const duplicates=await Promise.all([request('/api/pos',duplicate),request('/api/pos',duplicate)]);assert.ok(duplicates.some(r=>r.status===200));await api('/api/pos',duplicate);assert.equal((await getProduct(q)).stock,4);
console.log('PASS simultaneous identical sale and network-style retry preserve one bill and one stock deduction');
