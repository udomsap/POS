// Local fixtures only. Never point this test at production.
import assert from 'node:assert/strict';
const base='http://127.0.0.1:8787',stamp=Date.now();
const oldPassword=crypto.randomUUID(),newPassword=crypto.randomUUID();
let ownerCookie='';
async function auth(body,cookie=ownerCookie,expected=200,bootstrap=false){
 const r=await fetch(base+'/api/auth',{method:'POST',headers:{Origin:base,'Content-Type':'application/json',Cookie:cookie,...(bootstrap?{'oai-authenticated-user-id':'local_seedy','oai-authenticated-user-email':'seedy@sites.test'}:{})},body:JSON.stringify(body)});
 const d=await r.json();assert.equal(r.status,expected,JSON.stringify(d));return {data:d,cookie:r.headers.get('set-cookie')?.split(';')[0]||cookie};
}
async function pos(cookie,status=200){const r=await fetch(base+'/api/pos?view=sell',{headers:{Cookie:cookie}});assert.equal(r.status,status);return r.json();}
ownerCookie=(await auth({action:'owner-password',username:'owner',password:oldPassword},'',200,true)).cookie;
const before=await pos(ownerCookie),second=(await auth({action:'login',username:'owner',password:oldPassword})).cookie;
const staffUsername='profile_staff_'+stamp;
await auth({action:'staff-password',username:staffUsername,name:'Local profile fixture',role:'viewer',password:oldPassword});
const staff=(await auth({action:'login',username:staffUsername,password:oldPassword})).cookie;
await auth({action:'change-own-account',username:'owner_other',oldPassword,password:newPassword},staff,403);
await auth({action:'change-own-account',username:'owner_other',oldPassword:'incorrect8',password:''},ownerCookie,401);
await auth({action:'change-own-account',username:staffUsername,oldPassword,password:''},ownerCookie,400);
await auth({action:'change-own-account',username:'bad name',oldPassword,password:''},ownerCookie,400);
await auth({action:'change-own-account',username:'owner_other',oldPassword,password:'short7!'},ownerCookie,400);
console.log('PASS staff denied; wrong old password, duplicate/invalid username and short password rejected');
const nextUsername='owner_self_'+stamp;
const renamed=await auth({action:'change-own-account',username:nextUsername.toUpperCase(),oldPassword,password:''});ownerCookie=renamed.cookie;
assert.equal(renamed.data.username,nextUsername);
const after=await pos(ownerCookie);assert.equal(after.user.userId,before.user.userId);assert.equal(after.user.role,'owner');assert.equal(after.user.username,nextUsername);assert.deepEqual(after.products,before.products);
await pos(second,401);await pos(staff);
await auth({action:'login',username:'owner',password:oldPassword},'',401);
await auth({action:'login',username:nextUsername,password:oldPassword},'');
console.log('PASS username-only update preserves password, identity and data; old username denied; other owner sessions revoked; staff stays signed in');
const finalUsername='owner_final_'+stamp;
ownerCookie=(await auth({action:'change-own-account',username:finalUsername,oldPassword,password:newPassword})).cookie;
await auth({action:'login',username:finalUsername,password:oldPassword},'',401);
const loggedIn=await auth({action:'login',username:finalUsername,password:newPassword},'');assert.equal((await pos(loggedIn.cookie)).user.username,finalUsername);
console.log('PASS username and password updated together; new credentials sign in; old password denied');
// Restore a known local fixture for visual QA; production credentials are untouched.
await auth({action:'owner-password',username:'owner',password:'LocalTest8!'},'',200,true);
