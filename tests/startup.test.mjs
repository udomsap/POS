import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
function fixture(fetcher){const module={exports:{}},window={},timers=new Map();let next=0;const context=vm.createContext({module,exports:module.exports,window,fetch:fetcher,AbortController,Error,setTimeout:fn=>{timers.set(++next,fn);return next;},clearTimeout:id=>timers.delete(id)});vm.runInContext(ts.transpileModule(readFileSync(new URL('../lib/startup.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);return {api:module.exports,window,timers,start:()=>vm.runInContext(module.exports.startupScript,context)};}
test('early startup and client share exactly one pending request and consume it once',async()=>{
 let resolve,calls=0;const f=fixture((url,options)=>{calls++;assert.equal(url,'/api/pos?view=sell');assert.equal(options.cache,'no-store');assert.equal(options.credentials,'same-origin');return new Promise(r=>resolve=r);});
 f.start();f.start();assert.equal(calls,1);const pending=f.api.takeStartup();assert.equal(f.api.takeStartup(),undefined);resolve({ok:true,json:async()=>({user:{userId:'one'},products:[{id:'p1'}]})});assert.equal((await pending).products[0].id,'p1');assert.equal(f.timers.size,0);assert.equal(f.window.__wannabunStartup,undefined);
});
test('expired sessions stay unauthorized and startup failures remain retryable',async()=>{
 const f=fixture(async()=>({ok:false,status:401,json:async()=>({error:'Login required'})}));f.start();const pending=f.api.takeStartup();await assert.rejects(pending,e=>e.status===401);assert.equal(f.api.takeStartup(),undefined);assert.equal(f.timers.size,0);
});
test('a stalled startup request times out without retaining a rejected promise',async()=>{
 const f=fixture((url,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('Aborted'),{name:'AbortError'})))));f.start();const pending=f.api.takeStartup();for(const timeout of f.timers.values())timeout();await assert.rejects(pending,e=>e.message.includes('การเชื่อมต่อใช้เวลานาน'));assert.equal(f.api.takeStartup(),undefined);assert.equal(f.timers.size,0);
});
