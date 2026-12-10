import test from 'node:test';
import assert from 'node:assert/strict';
import {ViewSnapshots} from '../lib/view-snapshots.ts';
const user={userId:'one',role:'manager',roleName:'Manager',permissions:['reports.view','costs.view']};
test('report previews expire, stay within one identity and clear when permissions change',()=>{
 const cache=new ViewSnapshots();cache.put('reports|a',{revenue:50},user,1000);
 assert.equal(cache.get('reports|a',user,1001).revenue,50);
 assert.equal(cache.get('reports|b',user,1001),null);
 assert.equal(cache.get('reports|a',{...user,userId:'two'},1001),null);
 cache.put('reports|a',{revenue:50},user,1000);
 assert.equal(cache.get('reports|a',{...user,permissions:['reports.view']},1001),null);
 cache.put('reports|a',{revenue:50},user,1000);assert.equal(cache.get('reports|a',user,31001),null);
 cache.put('reports|a',{revenue:50},user,1000);cache.clear();assert.equal(cache.get('reports|a',user,1001),null);
});
test('previews are bounded and never retain account management or selling state',()=>{
 const cache=new ViewSnapshots();for(let i=0;i<12;i++)cache.put('reports|'+i,{i},user,1000);
 assert.equal(cache.get('reports|0',user,1001),null);assert.equal(cache.get('reports|11',user,1001).i,11);
 for(const key of ['sell|a','team|a','stock|a']){cache.put(key,{secret:'x'},user,1000);assert.equal(cache.get(key,user,1001),null);}
});
