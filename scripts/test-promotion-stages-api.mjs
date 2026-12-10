// Isolated local fixture database only.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:5173';let cookie='';
const signin=await fetch(base+'/signin-with-chatgpt',{redirect:'manual'});const identityCookie=signin.headers.get('set-cookie')?.split(';')[0]||'';cookie=identityCookie;
async function api(path,b,status=200){const r=await fetch(base+path,{headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json','oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'seedy@sites.test'},...(b?{method:'POST',body:JSON.stringify(b)}:{})});const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return d;}
await api('/api/auth',{action:'owner-password',username:'owner',password:'LocalTest8!'});cookie+='; '+identityCookie;
const products=[];for(const [i,price] of [[0,30000],[1,30000],[2,40000]])products.push((await api('/api/pos',{action:'product',product:{name:'Stage test '+i,barcode:'STAGE-'+Date.now()+'-'+i,category:'Local test',price,cost:0,stock:20,min:0}})).id);
const rule=(i,qty=1,gift_qty=0)=>({product_id:products[i],kind:'percent',value:10,qty,gift_qty});
const create=(kind,value,rules=[],minimum=0)=>api('/api/crm',{action:'promotion',name:'Stage '+kind,kind,value,rules,minimum,points_cost:0,starts:null,ends:null,active:true});
const set=await create('bundle',50000,[rule(0),rule(1)]),item=await create('items',0,[rule(2)]),tail=await create('fixed',10000,[],80000);
const cart=products.map((id,i)=>({id,price:i===2?40000:30000,qty:1}));
const sale={action:'sale',id:'STAGE-'+crypto.randomUUID(),items:cart,discount:24000,method:'transfer',received:76000,autoPromotion:true,promotionId:set.id,promotionIds:[set.id,item.id,tail.id]};
await api('/api/pos',sale);await api('/api/pos',sale);
const history=await api('/api/pos?view=history');const saved=history.sales.find(x=>x.id===sale.id);assert.equal(saved.total,76000);assert.equal(saved.discount,24000);assert.match(saved.promotion_name,/Stage bundle.*Stage items.*Stage fixed/);
await api('/api/pos',{...sale,id:'STAGE-'+crypto.randomUUID(),discount:25000},400);
await api('/api/pos',{...sale,id:'STAGE-'+crypto.randomUUID(),promotionIds:[tail.id,set.id,item.id]},409);
const gift=await create('buy_get',0,[rule(0,2,1)]);const offers=await api('/api/crm?mode=offers&manage=1');assert.equal(JSON.parse(offers.promotions.find(x=>x.id===gift.id).rules)[0].gift_qty,1);
await create('buy_get',0,[rule(0,0,0)]).then(()=>assert.fail('invalid gift accepted'),e=>assert.match(e.message,/400|จำนวน/));
console.log('PASS local API: three stages, stored total, retry, tamper rejection, gift rule persistence and validation');
