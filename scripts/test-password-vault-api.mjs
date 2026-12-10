// Disposable localhost fixtures only; never use production credentials here.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const base='http://127.0.0.1:5173',cookies={},ownerPw='LocalTest8!',staffPw='FixtureStaff9!',nextPw='FixtureChanged8!';
async function api(route,body,who='owner',expected=200){const r=await fetch(base+route,{headers:{Origin:base,Cookie:cookies[who]||'','Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});const d=await r.json();assert.equal(r.status,expected,d.error||'Unexpected status');if(r.headers.get('set-cookie'))cookies[who]=r.headers.get('set-cookie').split(';')[0];return {d,r};}
function sql(command){return execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','dist/server/wrangler.json','--persist-to',path.resolve('.wrangler/state'),'--command',command],{encoding:'utf8',stdio:['ignore','pipe','pipe']});}
sql("DELETE FROM auth_attempts WHERE key LIKE 'reveal:%' OR key LIKE 'reveal-ip:%'");
await api('/api/auth',{action:'login',username:'owner',password:ownerPw});
const username='vault'+Date.now();await api('/api/auth',{action:'staff-password',name:'Vault test',username,role:'cashier',password:staffPw});
const team=(await api('/api/pos?view=team')).d.team,id=team.find(m=>m.username===username).id,ownerId=team.find(m=>m.role==='owner').id;
assert.ok(!JSON.stringify(team).includes('password_cipher'));
const reveal=(password=ownerPw)=>({action:'reveal-password',memberId:id,ownerPassword:password});
await api('/api/auth',reveal(),'anonymous',401);
await api('/api/auth',{action:'login',username,password:staffPw},'staff');
await api('/api/auth',reveal(),'staff',403);
await api('/api/auth',reveal('IncorrectPassword!'),'owner',401);
let result=await api('/api/auth',reveal());assert.equal(result.d.password,staffPw);assert.equal(result.r.headers.get('cache-control'),'no-store');
await api('/api/auth',{...reveal(),memberId:ownerId},'owner',403);
await api('/api/auth',{action:'change-password',oldPassword:staffPw,password:nextPw},'staff');
assert.equal((await api('/api/auth',reveal())).d.password,nextPw);
sql("UPDATE auth_accounts SET password_cipher=NULL WHERE member_id='"+id+"'");
await api('/api/auth',reveal(),'owner',409);
await api('/api/auth',{action:'login',username,password:'WrongPassword!'},'staff',401);
await api('/api/auth',reveal(),'owner',409);
await api('/api/auth',{action:'login',username,password:nextPw},'staff');
assert.equal((await api('/api/auth',reveal())).d.password,nextPw);
await api('/api/auth',reveal());await api('/api/auth',reveal(),'owner',429);
const audit=sql("SELECT action,detail FROM audit WHERE action LIKE '%รหัสผ่าน%' ORDER BY created DESC LIMIT 20");assert.ok(audit.includes('เปิดดูรหัสผ่านพนักงาน'));assert.ok(!audit.includes(staffPw));assert.ok(!audit.includes(nextPw));assert.ok(!audit.includes(ownerPw));
console.log('PASS: owner reauthentication, staff/anonymous denied, no-store, changed password, legacy capture only after correct login, rate limit, safe audit, no cipher in team response');
