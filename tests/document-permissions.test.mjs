import test from 'node:test';
import assert from 'node:assert/strict';
import {canEditDocument,canEditShipping,shippingChangesAllowed} from '../lib/document-permissions.ts';
const sale={user_id:'a',shipping_address:'เดิม',tracking:'OLD',shipped_at:null};
const user=(permissions,userId='a')=>({role:'custom',userId,permissions});
test('selling and voiding do not grant document edits',()=>{assert.equal(canEditShipping(user(['sales.create','sales.void']),sale),false);assert.equal(canEditDocument(user(['sales.create','sales.void']),sale,'production'),false);});
test('own permission cannot edit another person document',()=>{assert.equal(canEditDocument(user(['production.own']),sale,'production'),true);assert.equal(canEditDocument(user(['production.own'],'b'),sale,'production'),false);assert.equal(canEditDocument(user(['production.all'],'b'),sale,'production'),true);});
test('tracking operator cannot change address or delivery status in forged request',()=>{const u=user(['shipping.tracking.all'],'b');assert.equal(shippingChangesAllowed(u,sale,{address:'เดิม',tracking:'NEW',shipped:false}),true);assert.equal(shippingChangesAllowed(u,sale,{address:'ปลอม',tracking:'NEW',shipped:false}),false);assert.equal(shippingChangesAllowed(u,sale,{address:'เดิม',tracking:'NEW',shipped:true}),false);});
test('slip replacement requires its own scoped permission',()=>{assert.equal(canEditDocument(user(['slips.all']),sale,'slips.replace'),false);assert.equal(canEditDocument(user(['slips.replace.own'],'b'),sale,'slips.replace'),false);assert.equal(canEditDocument(user(['slips.replace.all'],'b'),sale,'slips.replace'),true);assert.equal(canEditDocument({role:'owner',userId:'owner'},sale,'slips.replace'),true);});
