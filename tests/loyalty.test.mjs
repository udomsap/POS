import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {maxDiscountPoints,spendablePoints,pointRedemption,loyaltyCheckout,discountForPoints} from '../lib/loyalty.ts';
const settings={enabled:1,spend:10000,points:1,version:1,redemption_enabled:1,discount_enabled:1,reward_enabled:1,same_sale_enabled:1,discount_value:100};
const cart=[{id:'p',qty:1,price:100000}];
const gift={id:'gift',name:'gift',kind:'reward',value:0,points_cost:100,minimum:0,active:1,starts:null,ends:null,product_id:'p',reward_qty:1,version:0};
test('ratio supports partial points without requiring a full exchange block',()=>{
 const ratio={...settings,discount_points:100,discount_value:100};
 assert.equal(discountForPoints(9,ratio),9);assert.equal(pointRedemption(9,ratio).points_cost,9);
 const q=loyaltyCheckout(null,pointRedemption(9,ratio),cart,100000,0,ratio,0);assert.equal(q.payable,99991);assert.equal(q.valid,true);
 assert.equal(maxDiscountPoints(100,1,{...settings,enabled:0,discount_points:3,discount_value:2}),2);
 assert.equal(discountForPoints(2,{...settings,discount_points:3,discount_value:2}),1);
 assert.equal(maxDiscountPoints(5,0,ratio),0);
 assert.equal(maxDiscountPoints(9,100, {...settings,enabled:0,discount_points:1000,discount_value:1}),0);
});
test('ratio maximum matches exhaustive feasible whole-point redemptions',()=>{
 for(const unit of [2,3,100])for(const value of [1,7,100])for(const balance of [0,4,9])for(const net of [1,2,99,100,999,10000]){
  const s={...settings,spend:100,discount_points:unit,discount_value:value};let expected=0;
  for(let p=1;p<=balance+Math.floor(net/100);p++){const d=Math.floor(p*value/unit);if(d>0&&d<=net&&p<=balance+Math.floor((net-d)/100))expected=p;}
  assert.equal(maxDiscountPoints(balance,net,s),expected,JSON.stringify({unit,value,balance,net}));
 }
});
test('zero starting balance can redeem 9 points on a 1000 baht bill',()=>{
 assert.equal(maxDiscountPoints(0,100000,settings),9);
 const q=loyaltyCheckout(null,pointRedemption(9,settings),cart,100000,0,settings,0);
 assert.deepEqual([q.payable,q.earned,q.spent,q.balance,q.valid],[99100,9,9,0,true]);
 assert.equal(loyaltyCheckout(null,pointRedemption(10,settings),cart,100000,0,settings,0).valid,false);
 assert.equal(maxDiscountPoints(1,100000,settings),10);
});
test('gift uses existing plus same-bill points and does not create extra earnings',()=>{
 const q=loyaltyCheckout(null,gift,cart,100000,0,settings,90);
 assert.deepEqual([q.payable,q.earned,q.spent,q.balance,q.valid],[100000,10,100,0,true]);
 assert.equal(loyaltyCheckout(null,gift,cart,100000,0,{...settings,same_sale_enabled:0},90).valid,false);
 assert.equal(spendablePoints(90,100000,settings),100);
});
test('earning and spending switches are independent, each redemption type can close',()=>{
 assert.equal(maxDiscountPoints(0,100000,{...settings,enabled:0}),0);
 assert.equal(maxDiscountPoints(9,100000,{...settings,enabled:0}),9);
 for(const key of ['redemption_enabled','discount_enabled'])assert.equal(maxDiscountPoints(100,100000,{...settings,[key]:0}),0);
 assert.equal(loyaltyCheckout(null,gift,cart,100000,0,{...settings,reward_enabled:0},100).valid,false);
 assert.equal(loyaltyCheckout(null,gift,cart,100000,0,{...settings,discount_enabled:0},100).valid,true);
 assert.equal(loyaltyCheckout(null,pointRedemption(1,settings),cart,100000,0,{...settings,discount_enabled:0},100).valid,false);
});
test('maximum search matches exhaustive results across earning cliffs and custom rates',()=>{
 for(const spend of [100,999,10000])for(const rate of [1,25,100,150])for(const points of [1,3])for(const balance of [0,1,8])for(const total of [0,99,100,999,1000,9999,10000]){
  const s={...settings,spend,points,discount_value:rate};let expected=0;
  for(let p=1;p<=Math.floor(total/rate);p++)if(p<=balance+Math.floor((total-p*rate)/spend)*points)expected=p;
  assert.equal(maxDiscountPoints(balance,total,s),expected,JSON.stringify({spend,rate,points,balance,total}));
 }
});
test('discounts earn on final payment, and manual or automatic discounts precede points',()=>{
 const p={...gift,id:'promo',kind:'fixed',value:20000,points_cost:0};
 const q=loyaltyCheckout(p,pointRedemption(7,settings),cart,100000,0,settings,0);
 assert.deepEqual([q.base,q.extra,q.payable,q.earned,q.balance],[20000,700,79300,7,0]);
 assert.equal(loyaltyCheckout(null,pointRedemption(7,settings),cart,100000,20000,settings,0).payable,q.payable);
});
test('database guard accepts same-sale points and rejects double spending or stale settings',()=>{
 const db=new DatabaseSync(':memory:');for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(x=>x.endsWith('.sql')).sort())db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 db.exec("UPDATE loyalty_settings SET enabled=1,spend=10000,points=1,version=1;INSERT INTO customers(id,name,points,created,updated) VALUES('c','Test',0,0,0)");
 const insert=db.prepare("INSERT INTO sales(id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,customer_id,points_earned,points_spent,loyalty_version) VALUES(?,0,'u','U','[]',100000,900,99100,'cash',99100,0,'c',9,?,?)");
 insert.run('first',9,1);assert.throws(()=>insert.run('bad',10,1),/POINTS_INSUFFICIENT/);
 db.exec('UPDATE loyalty_settings SET same_sale_enabled=0');assert.throws(()=>insert.run('no-same',9,1),/POINTS_INSUFFICIENT/);
 db.exec('UPDATE customers SET points=9;UPDATE loyalty_settings SET same_sale_enabled=1');
 db.exec('BEGIN');insert.run('old-balance',18,1);db.exec("UPDATE customers SET points=points+9-18 WHERE id='c';COMMIT");
 assert.throws(()=>insert.run('double',18,1),/POINTS_INSUFFICIENT/);
 db.exec('UPDATE loyalty_settings SET version=2');assert.throws(()=>insert.run('stale',1,1),/LOYALTY_CHANGED/);
 db.close();
});
