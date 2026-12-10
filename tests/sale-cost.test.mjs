import test from 'node:test';
import assert from 'node:assert/strict';
import {saleCostTotal,saleItemsForExport,saleCatalogCostTotal} from '../lib/sales-details.ts';

test('bill cost totals snapshot unit costs for all purchased and reward items',()=>{
 assert.equal(saleCostTotal(JSON.stringify([{cost:3250,qty:2},{cost:500,qty:1,reward:true}])),7000);
});

test('missing or invalid historical cost snapshots are unknown, not zero',()=>{
 assert.equal(saleCostTotal([{cost:null,qty:1}]),null);
 assert.equal(saleCostTotal([{cost:10,qty:1},{cost:undefined,qty:2}]),null);
 assert.equal(saleCostTotal('{broken'),null);
 assert.equal(saleCostTotal([]),null);
});

test('sales export reads current catalog cost and omits snapshot cost',()=>{
 const exported=saleItemsForExport([{id:'p1',name:'Pillow',price:15000,qty:2,cost:1234}],new Map([['p1',5000]]),true);
 assert.deepEqual(exported[0],{id:'p1',name:'Pillow',barcode:'',category:'',subcategory:'',size:'',qty:2,price:15000,line_total:null,price_known:true,reward:false,historical:false,current_cost:5000});
 assert.equal(Object.hasOwn(exported[0],'cost'),false);
 assert.equal(saleCatalogCostTotal(exported),10000);
});

test('sales export marks unmatched catalog costs unknown and hides them from other roles',()=>{
 const items=[{id:'legacy-1',name:'Unknown product',price:3000,qty:1,cost:2500}];
 const visible=saleItemsForExport(items,new Map(),true);
 assert.equal(visible[0].current_cost,null);
 assert.equal(saleCatalogCostTotal(visible),null);
 const hidden=saleItemsForExport(items,new Map([['legacy-1',5000]]),false);
 assert.equal(Object.hasOwn(hidden[0],'current_cost'),false);
 assert.equal(Object.hasOwn(hidden[0],'cost'),false);
});
