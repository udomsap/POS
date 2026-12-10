import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {areaMatches,changeArea,selectArea} from '../lib/thai-address.ts';
import {redemptionHistory} from '../lib/redemption-history.ts';
const rows=JSON.parse(readFileSync(new URL('../public/data/th-address.json',import.meta.url),'utf8'));
test('postal lookup infers only shared areas and preserves address line',()=>{
 const a=changeArea(rows,{line:'88 บ้านเดิม',province:'กรุงเทพมหานคร',district:'เก่า',subdistrict:'เก่า'},'postalCode','11000');const matches=areaMatches(rows,a);assert.ok(matches.length>1);assert.equal(a.line,'88 บ้านเดิม');assert.equal(a.province,'นนทบุรี');assert.equal(a.subdistrict,'');assert.ok(matches.every(r=>r[3]==='11000'));
 const chosen=selectArea(a,matches[0]);assert.equal(chosen.subdistrict,matches[0][0]);assert.equal(chosen.district,matches[0][1]);assert.equal(chosen.postalCode,'11000');
});
test('district or subdistrict finds province; province change restricts dependent choices',()=>{
 const a=changeArea(rows,{},'district','เมืองนนทบุรี');assert.equal(a.province,'นนทบุรี');
 const b=changeArea(rows,{},'subdistrict','บางกระสอ');assert.equal(b.province,'นนทบุรี');assert.equal(b.district,'เมืองนนทบุรี');assert.equal(b.postalCode,'11000');
 const c=changeArea(rows,b,'province','เชียงใหม่');assert.equal(c.district,'');assert.equal(c.subdistrict,'');assert.equal(c.postalCode,'');assert.ok(areaMatches(rows,c).every(r=>r[2]==='เชียงใหม่'));
});
test('ambiguous names and unknown codes do not invent a province',()=>{
 const a=changeArea(rows,{},'subdistrict','ในเมือง');assert.ok(areaMatches(rows,a).length>1);assert.equal(a.province,undefined);
 const b=changeArea(rows,{},'postalCode','99999');assert.equal(areaMatches(rows,b).length,0);assert.equal(b.province,'');
});
test('customer history exposes names and quantities from original purchase and gift snapshots only',()=>{
 const r=redemptionHistory({items:JSON.stringify([{name:'สินค้าเดิม',qty:2,cost:123},{name:'ของรางวัล',qty:1,reward:true,cost:99}])});assert.deepEqual(r.purchased_items,[{name:'สินค้าเดิม',qty:2}]);assert.deepEqual(r.reward_items,[{name:'ของรางวัล',qty:1}]);assert.equal(r.items,undefined);
});

