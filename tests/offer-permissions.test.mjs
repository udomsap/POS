import test from 'node:test';
import assert from 'node:assert/strict';
import {can,DEFAULT_ROLES} from '../lib/permissions.ts';
import {promotionDiscount} from '../lib/rewards.ts';
test('new delete permission is owner-only by default and can be explicitly granted',()=>{
 assert.equal(can({role:'owner'},'promotions.delete'),true);
 const manager=DEFAULT_ROLES.find(r=>r.id==='manager');assert.equal(can({role:'manager',permissions:manager.permissions},'promotions.delete'),false);
 assert.equal(can({role:'custom',permissions:['promotions.delete','promotions.manage']},'promotions.delete'),true);
});
test('deleted offers cannot discount a basket even with stale cached data',()=>{
 const p={id:'d',name:'d',kind:'fixed',value:1000,points_cost:0,minimum:0,starts:null,ends:null,active:1,version:0,product_id:null,deleted:1};
 assert.equal(promotionDiscount(p,[],10000),null);
});
