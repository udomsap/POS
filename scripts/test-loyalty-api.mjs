// Only the isolated local fixture database. Never run against production.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:5173';let cookie='',settings;
const signin=await fetch(base+'/signin-with-chatgpt',{redirect:'manual'}),identity=signin.headers.get('set-cookie')?.split(';')[0]||'';cookie=identity;
async function api(path,b,status=200){const r=await fetch(base+path,{headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},...(b?{method:'POST',body:JSON.stringify(b)}:{})});const d=await r.json();assert.equal(r.status,status,JSON.stringify(d));if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]+'; '+identity;return d;}
await api('/api/auth',{action:'owner-password',username:'owner',password:'LocalTest8!'});
async function configure(patch){settings=(await api('/api/crm?mode=offers&manage=1')).loyalty;await api('/api/crm',{action:'loyalty',...settings,...patch});settings=(await api('/api/crm?mode=offers&manage=1')).loyalty;}
await configure({enabled:true,spend:10000,points:1,redemption_enabled:true,discount_enabled:true,reward_enabled:true,same_sale_enabled:true,discount_value:100});
const customer=(await api('/api/crm',{action:'customer',name:'Loyalty fixture '+Date.now(),phone:'',notes:'Local only'})).customer;
const createProduct=(name,price)=>api('/api/pos',{action:'product',product:{name,barcode:'LP-'+crypto.randomUUID(),category:'Local loyalty',price,cost:0,stock:30,min:0}});
const product=await createProduct('Loyalty purchase',100000),giftProduct=await createProduct('Loyalty gift',5000);
const gift=await api('/api/crm',{action:'promotion',kind:'reward',name:'10-point gift',product_id:giftProduct.id,reward_qty:1,points_cost:10,value:0,minimum:0,starts:null,ends:null,active:true});
const body=(extra={})=>({action:'sale',id:'LOYAL-'+crypto.randomUUID(),items:[{id:product.id,price:100000,qty:1}],customerId:customer.id,discount:0,method:'transfer',received:100000,manualDiscount:0,loyaltyVersion:settings.version,...extra});
const balance=async()=> (await api('/api/crm?mode=customer&id='+customer.id)).customer.points;
const discounted=body({pointsToUse:9,discount:900,pointsEarned:9});await api('/api/pos',discounted);await api('/api/pos',discounted);assert.equal(await balance(),0);
let history=(await api('/api/pos?view=history')).sales,record=history.find(x=>x.id===discounted.id);assert.equal(record.total,99100);assert.equal(record.points_earned,9);assert.equal(record.points_spent,9);
await api('/api/pos',body({pointsToUse:10,discount:1000}),400);await api('/api/pos',body({pointsToUse:9,discount:900,customerId:null}),400);await api('/api/pos',body({pointsToUse:1.5,discount:150}),400);
const rewarded=body({redemptionId:gift.id,pointsEarned:10});await api('/api/pos',rewarded);assert.equal(await balance(),0);record=(await api('/api/pos?view=history')).sales.find(x=>x.id===rewarded.id);assert.equal(record.total,100000);assert.equal(record.items.find(x=>x.reward).qty,1);
await api('/api/pos',{action:'void',id:rewarded.id,reason:'Local gift return'});await api('/api/pos',{action:'void',id:discounted.id,reason:'Local point return'});assert.equal(await balance(),0);
const stock=await api('/api/pos?view=sell');assert.equal(stock.products.find(x=>x.id===product.id).stock,30);assert.equal(stock.products.find(x=>x.id===giftProduct.id).stock,30);
await configure({same_sale_enabled:false});await api('/api/pos',body({pointsToUse:9,discount:900}),400);await api('/api/pos',body({redemptionId:gift.id}),400);
await configure({same_sale_enabled:true,discount_enabled:false});await api('/api/pos',body({pointsToUse:9,discount:900}),400);
await configure({discount_enabled:true,reward_enabled:false});await api('/api/pos',body({redemptionId:gift.id}),400);
await configure({reward_enabled:true,redemption_enabled:false});await api('/api/pos',body({pointsToUse:9,discount:900}),400);await api('/api/pos',body({redemptionId:gift.id}),400);
await api('/api/pos',body({pointsEarned:10}));assert.equal(await balance(),10);
await configure({enabled:false,redemption_enabled:true,discount_value:50});await api('/api/pos',body({pointsToUse:1,discount:50,pointsEarned:0}));assert.equal(await balance(),9);
const stale=body();await configure({enabled:true});await api('/api/pos',stale,409);
await api('/api/crm',{action:'loyalty',...settings,discount_value:0},400);
await api('/api/pos',body({redemptionId:gift.id,pointsToUse:1,discount:50}),400);
await configure({enabled:true,discount_value:100});
for(const p of (await api('/api/crm?mode=offers&manage=1')).promotions.filter(p=>p.kind!=='reward'))await api('/api/crm',{action:'promotion',...p,active:false});
await api('/api/crm',{action:'customer',name:'Zero points QA '+Date.now(),phone:'',notes:'Local UI fixture'});
console.log('PASS local API: same-bill flexible discount, gift, retries, void restores stock and points, all switches, custom rate, stale settings and forged requests');
