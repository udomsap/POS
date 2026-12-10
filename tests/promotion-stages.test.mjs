import test from 'node:test';
import assert from 'node:assert/strict';
import {promotionPlan,promotionDiscount,checkoutDiscount} from '../lib/rewards.ts';
const promo=(id,kind,value=0,rules=[],minimum=0)=>({id,name:id,kind,value,rules,minimum,points_cost:0,starts:null,ends:null,active:1,version:1,product_id:null});
const rule=(id,qty=1,kind='fixed',value=0,gift_qty=0)=>({product_id:id,qty,kind,value,gift_qty});
const line=(id,price,qty=1)=>({id,price,qty});
const plan=(offers,cart)=>promotionPlan(offers,cart,cart.reduce((n,x)=>n+x.price*x.qty,0),1);
test('set then item then basket produces 760 baht and correct bases',()=>{
 const offers=[promo('set','bundle',50000,[rule('a'),rule('b')]),promo('item','items',0,[rule('c',1,'percent',10)]),promo('tail','fixed',10000,[],80000)];
 const cart=[line('a',30000),line('b',30000),line('c',40000)],p=plan(offers,cart);
 assert.equal(p.discount,24000);assert.deepEqual(p.steps.map(x=>[x.promotion.id,x.basis,x.discount]),[['set',100000,10000],['item',90000,4000],['tail',86000,10000]]);
 assert.equal(checkoutDiscount(p.promotion,null,cart,100000,0,1).total,24000);
 assert.deepEqual(offers.map(p=>p.kind),['bundle','items','fixed']);assert.equal(cart[0].qty,1);
});
test('basket fails if net falls below threshold despite qualifying gross',()=>{
 const p=plan([promo('item','items',0,[rule('a',1,'percent',25)]),promo('tail','fixed',10000,[],80000)],[line('a',100000)]);
 assert.equal(p.discount,25000);assert.deepEqual(p.steps.map(x=>x.promotion.id),['item']);
});
test('only leftover units receive item discount, repeated sets and disjoint sets work',()=>{
 const p=plan([promo('set','bundle',15000,[rule('a',2)]),promo('other','bundle',5000,[rule('b')]),promo('item','items',0,[rule('a',1,'percent',10),rule('b',1,'percent',90)])],[line('a',10000,5),line('b',10000)]);
 assert.equal(p.discount,16000);assert.equal(p.steps.find(x=>x.promotion.id==='item').discount,1000);
});
test('same-SKU buy 2 get 1 requires 3 in cart and repeats without reuse',()=>{
 const gift=promo('gift','buy_get',0,[rule('a',2,'fixed',0,1)]);
 assert.equal(promotionDiscount(gift,[line('a',10000,2)],20000,1),null);
 const p=plan([gift,promo('item','items',0,[rule('a',1,'percent',10)])],[line('a',10000,7)]);
 assert.equal(p.discount,21000);assert.equal(p.steps[0].discount,20000);assert.equal(p.steps[1].discount,1000);
});
test('cross-SKU free item requires purchased and gift quantities',()=>{
 const gift=promo('gift','buy_get',0,[rule('a',2),rule('b',0,'fixed',0,1)]);
 assert.equal(plan([gift],[line('a',10000,2)]).discount,0);
 assert.equal(plan([gift],[line('a',10000,4),line('b',5000,2)]).discount,10000);
});
test('best per item, one best basket, order independent and percent uses net',()=>{
 const offers=[promo('i1','items',0,[rule('a',1,'percent',10),rule('b',1,'percent',20)]),promo('i2','items',0,[rule('a',1,'fixed',1500)]),promo('tail1','fixed',500),promo('tail2','percent',10)];
 const cart=[line('a',10000),line('b',10000)];const p=plan(offers,cart);
 assert.equal(p.discount,5150);assert.equal(p.steps.at(-1).basis,16500);assert.equal(p.steps.at(-1).discount,1650);
 assert.deepEqual(plan(offers.toReversed(),cart),p);
});
test('expired or point-cost offers excluded, discounts capped at subtotal',()=>{
 const expired={...promo('old','fixed',999999),ends:1},paid={...promo('paid','fixed',999999),points_cost:1};
 assert.equal(plan([expired,paid],[line('a',10000)]).discount,0);
 assert.equal(plan([promo('tail','fixed',999999)],[line('a',10000)]).discount,10000);
});
test('overlapping bundles cannot reuse units; legacy tail aliases use net',()=>{
 const offers=[promo('b1','bundle',5000,[rule('a')]),promo('b2','bundle',6000,[rule('a')]),promo('tail','stack_percent',10,[],6000)];
 const p=plan(offers,[line('a',10000)]);assert.equal(p.discount,5000);assert.deepEqual(p.steps.map(x=>x.promotion.id),['b1']);
});
