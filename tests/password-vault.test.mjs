import test from 'node:test';
import assert from 'node:assert/strict';
import {sealPassword,openPassword} from '../lib/password-vault.ts';
const secret='ab'.repeat(32),pw='Local-only ทดสอบ 123!';
test('vault uses randomized encryption and preserves password exactly',async()=>{const a=await sealPassword(pw,secret,'staff','hash'),b=await sealPassword(pw,secret,'staff','hash');assert.notEqual(a,b);assert.ok(!a.includes(pw));assert.equal(await openPassword(a,secret,'staff','hash'),pw);});
test('vault rejects wrong key, moved account, changed password hash, and tampered ciphertext',async()=>{const a=await sealPassword(pw,secret,'staff','hash');for(const args of [[a,'cd'.repeat(32),'staff','hash'],[a,secret,'other','hash'],[a,secret,'staff','new-hash'],[a.slice(0,-2)+(a.endsWith('ff')?'00':'ff'),secret,'staff','hash']])await assert.rejects(()=>openPassword(...args));});
test('vault refuses missing/malformed keys and data',async()=>{await assert.rejects(()=>sealPassword(pw,'','staff','hash'));await assert.rejects(()=>openPassword('v0:abcd',secret,'staff','hash'));});
