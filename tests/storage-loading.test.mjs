import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';

test('storage totals become usable while daily cleanup is still running',async()=>{
  const effects=[],updates=[],requests=[],values=new Map();let index=0,finishCleanup;
  const pendingCleanup=new Promise(resolve=>{finishCleanup=resolve;});
  const payload={checkedAt:Date.now(),d1:{ok:true,bytes:1024},r2:{ok:true,bytes:2048,count:1}};
  const hooks={useRef:value=>({current:value}),useEffect:fn=>effects.push(fn),useState:value=>{const slot=index++;return [value,next=>updates.push({slot,value:next})];}};
  const module={exports:{}};
  const source=readFileSync(new URL('../app/storage-panel.tsx',import.meta.url),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(code,{module,exports:module.exports,require:id=>id==='react'?hooks:jsxRuntime,Date,localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)},fetch:async(url,options)=>{const method=options?.method??'GET';requests.push(method);return method==='POST'?pendingCleanup:{ok:true,json:async()=>payload};}});
  module.exports.default();effects[0]();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,['GET','POST']);
  assert.equal(updates.find(update=>update.slot===0)?.value,payload);
  assert.equal(updates.filter(update=>update.slot===1).at(-1).value,false);
  assert.equal(values.has('wannabun-orphan-check'),false,'cleanup is still pending');
  finishCleanup({ok:true});await new Promise(resolve=>setImmediate(resolve));
  assert.ok(Number(values.get('wannabun-orphan-check'))>0);
});
