import test from 'node:test';
import assert from 'node:assert/strict';
import {redemptionHistory} from '../lib/redemption-history.ts';
test('new records preserve exact redemption value independently of basket discounts',()=>{
 const row=redemptionHistory({points_spent:9,redemption_kind:'discount',redemption_name:'ใช้ 9 แต้ม',redemption_discount:900,discount:10900,items:'[]'});
 assert.equal(row.redemption_discount,900);assert.equal(row.discount,10900);assert.equal(row.items,undefined);
});
test('legacy gifts remain identifiable after the offer has been removed',()=>{
 const row=redemptionHistory({points_spent:100,items:JSON.stringify([{name:'หมอน',qty:1,price:0,reward:true}])});
 assert.equal(row.redemption_kind,'reward');assert.equal(row.redemption_name,'หมอน × 1');assert.deepEqual(row.reward_items,[{name:'หมอน',qty:1}]);
});
test('legacy discount values are unknown rather than misreported as total bill discounts',()=>{
 const row=redemptionHistory({points_spent:10,discount:5000,items:'[]'});assert.equal(row.redemption_kind,'discount');assert.equal(row.redemption_discount,null);
 assert.equal(redemptionHistory({points_spent:0,items:'[]'}).redemption_kind,'');
});

test('purchase and gift details retain subtype and size from the original bill without costs',()=>{
 const row=redemptionHistory({items:JSON.stringify([{name:'ผ้าพันคอ Bun-M04',subcategory:'Seasonal',size:'M',qty:1,cost:200},{name:'หมอน',subcategory:'Normal',size:'20*20 In',qty:2,reward:true,cost:100}])});
 assert.deepEqual(row.purchased_items,[{name:'ผ้าพันคอ Bun-M04',subcategory:'Seasonal',size:'M',qty:1}]);assert.deepEqual(row.reward_items,[{name:'หมอน',subcategory:'Normal',size:'20*20 In',qty:2}]);
});
