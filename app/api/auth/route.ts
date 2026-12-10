import {readPos} from '@/app/api/pos/route';
import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '@/app/chatgpt-auth';
import {current,db,allow,fail,str,uuid,log,json,errorResponse,checkOrigin,getRole} from '@/lib/server';
import {sealPassword,openPassword} from '@/lib/password-vault';
import {randomToken,digest,passwordHash,equal} from '@/lib/passwords';
export const dynamic='force-dynamic';
function username(value:unknown){const u=str(value,32).toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(u))fail('Username ต้องมี 3–32 ตัวอักษร ใช้ a–z, 0–9, จุด, ขีด หรือขีดล่าง');return u;}
function password(value:unknown){if(typeof value!=='string'||value.length<8||value.length>128)fail('รหัสผ่านต้องยาว 8–128 ตัวอักษร');return value as string;}
function cookie(req:Request,value:string,maxAge=8*3600){const local=['127.0.0.1','localhost'].includes(new URL(req.url).hostname);return `wannabun_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${local?'':'; Secure'}`;}
async function ownerIdentity(){const u=await getChatGPTUser();if(!u||!env.OWNER_EMAIL||u.email.toLowerCase()!==env.OWNER_EMAIL.toLowerCase())fail('เฉพาะเจ้าของเว็บไซต์เท่านั้นที่ตั้งค่าหรือกู้คืนบัญชี Owner ได้',403);return u!;}
async function session(req:Request,id:string,details:Record<string,unknown>={},before:D1PreparedStatement[]=[],loadShop=false){const token=randomToken(),now=Date.now();await db().batch([...before,db().prepare('DELETE FROM auth_sessions WHERE expires<?').bind(now),db().prepare('INSERT INTO auth_sessions (hash,member_id,expires,created) VALUES (?,?,?,?)').bind(await digest(token),id,now+8*3600000,now)]);let bootstrap;if(loadShop){try{const response=await readPos(new Request(new URL('/api/pos?view=sell',req.url)),{sessionToken:token});if(response.ok)bootstrap=await response.json();}catch{}}const r=json({ok:true,...details,...(bootstrap?{bootstrap}: {})});r.headers.set('Set-Cookie',cookie(req,token));return r;}
async function limitMany(entries:[string,number][]){const now=Date.now();const results=await db().batch(entries.map(([key])=>db().prepare('INSERT INTO auth_attempts (key,count,reset) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset<? THEN 1 ELSE count+1 END,reset=CASE WHEN reset<? THEN excluded.reset ELSE reset END RETURNING count').bind(key,now+15*60000,now,now)));for(let i=0;i<entries.length;i++){if(Number((results[i].results[0] as any)?.count||0)>entries[i][1])fail('ลองเข้าสู่ระบบมากเกินไป กรุณารอ 15 นาที',429);}}
async function limit(key:string,max:number){return limitMany([[key,max]]);}
export async function GET(){try{let user=null;try{user=await current();}catch{}const oai=await getChatGPTUser();const ownerVerified=!!oai&&!!env.OWNER_EMAIL&&oai.email.toLowerCase()===env.OWNER_EMAIL.toLowerCase();const account=ownerVerified?await db().prepare('SELECT a.username FROM auth_accounts a JOIN members m ON m.id=a.member_id WHERE m.role=\'owner\' LIMIT 1').first<{username:string|null}>():null;return json({user,ownerVerified,ownerUsername:ownerVerified?(account?.username||'owner'):undefined});}catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);if(!req.headers.get('content-type')?.includes('application/json'))fail('JSON required');const raw=await req.text();if(raw.length>8000)fail('ข้อมูลใหญ่เกินไป');const b=JSON.parse(raw);
 if(b.action==='logout'){const r=json({ok:true});const h=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('wannabun_session='))?.slice(17);if(h&&/^[a-f0-9]{64}$/.test(h))await db().prepare('DELETE FROM auth_sessions WHERE hash=?').bind(await digest(h)).run();r.headers.set('Set-Cookie',cookie(req,'',0));return r;}
 if(b.action==='login'){
  const e=username(b.username);const pw=password(b.password);const key='username:'+await digest(e);const ip=req.headers.get('cf-connecting-ip')||'local';await limitMany([[key,8],['ip:'+await digest(ip),80]]);
  const a=await db().prepare('SELECT a.*,m.active FROM auth_accounts a JOIN members m ON m.id=a.member_id WHERE a.username=? OR (?=\'owner\' AND m.role=\'owner\' AND a.username IS NULL)').bind(e,e).first<any>();
  const hash=await passwordHash(pw,a?.salt||'wannabun-dummy-password-salt');if(!a||!a.active||!equal(hash,a.hash))fail('Username หรือรหัสผ่านไม่ถูกต้อง',401);
  const vault=env.PASSWORD_VAULT_KEY?await sealPassword(pw,env.PASSWORD_VAULT_KEY,a.member_id,a.hash):null;
  const before=[...(vault?[db().prepare('UPDATE auth_accounts SET password_cipher=? WHERE member_id=? AND hash=?').bind(vault,a.member_id,a.hash)]:[]),db().prepare('DELETE FROM auth_attempts WHERE key=?').bind(key),log(e,'เข้าสู่ระบบ','บัญชี Wannabun')];if(!a.username)before.push(db().prepare('UPDATE auth_accounts SET username=? WHERE member_id=? AND username IS NULL').bind(e,a.member_id));return session(req,a.member_id,{},before,b.bootstrap===true);
 }
 if(b.action==='owner-password'){
  const owner=await ownerIdentity();const pw=password(b.password);const e=owner.email.toLowerCase();const u=username(b.username||'owner');const salt=randomToken(),hash=await passwordHash(pw,salt);const now=Date.now();
  const shop=await db().prepare('SELECT owner FROM shop WHERE id=1').first<{owner:string}>();let id=shop?.owner||owner.userId;
  if(shop){const m=await db().prepare('SELECT email,role FROM members WHERE id=?').bind(id).first<any>();if(m&&m.email.toLowerCase()!==e)fail('บัญชีเจ้าของร้านไม่ตรงกับเจ้าของเว็บไซต์',403);}
  const taken=await db().prepare('SELECT member_id FROM auth_accounts WHERE username=? AND member_id<>?').bind(u,id).first();if(taken)fail('Username นี้มีผู้ใช้งานแล้ว');
  await db().batch([db().prepare('INSERT OR IGNORE INTO shop (id,owner,name) VALUES (1,?,\'Wannabun\')').bind(id),db().prepare('INSERT INTO members (id,email,name,role,active) VALUES (?,?,?,\'owner\',1) ON CONFLICT(id) DO UPDATE SET email=excluded.email,role=\'owner\',active=1').bind(id,e,owner.displayName),db().prepare('INSERT INTO auth_accounts (member_id,email,username,salt,hash,created) VALUES (?,?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET email=excluded.email,username=excluded.username,salt=excluded.salt,hash=excluded.hash').bind(id,e,u,salt,hash,now),db().prepare('UPDATE auth_accounts SET password_cipher=? WHERE member_id=?').bind(env.PASSWORD_VAULT_KEY?await sealPassword(pw,env.PASSWORD_VAULT_KEY,id,hash):null,id),db().prepare('DELETE FROM auth_sessions WHERE member_id=?').bind(id),log(u,'ตั้งค่ารหัสผ่าน Owner','ยืนยันตัวตนเจ้าของเว็บไซต์แล้ว')]);return session(req,id);
 }
 const user=await current();
 if(b.action==='reveal-password'){
  allow(user,['owner']);const id=str(b.memberId),pw=password(b.ownerPassword);
  await limitMany([['reveal:'+user.userId,8],['reveal-ip:'+await digest(req.headers.get('cf-connecting-ip')||'local'),40]]);
  const owner=await db().prepare('SELECT salt,hash FROM auth_accounts WHERE member_id=?').bind(user.userId).first<any>();
  if(!owner||!equal(await passwordHash(pw,owner.salt),owner.hash)){await log(user.displayName,'เปิดดูรหัสผ่านไม่สำเร็จ','ยืนยันตัวตน Owner ไม่ผ่าน').run();fail('รหัสผ่าน Owner ไม่ถูกต้อง',401);}
  if(!env.PASSWORD_VAULT_KEY)fail('ระบบเปิดดูรหัสผ่านยังไม่พร้อมใช้งาน',503);
  const target=await db().prepare('SELECT a.member_id,a.hash,a.password_cipher,a.username,m.role FROM auth_accounts a JOIN members m ON m.id=a.member_id WHERE a.member_id=?').bind(id).first<any>();
  if(!target)fail('ไม่พบบัญชี',404);
  if(target.role==='owner')fail('ฟังก์ชันนี้ใช้สำหรับบัญชีพนักงานเท่านั้น',403);
  if(!target.password_cipher)fail('บัญชีนี้ยังไม่มีสำเนารหัสที่เปิดดูได้ ให้พนักงานเข้าสู่ระบบสำเร็จอีกครั้งหรือตั้งรหัสใหม่',409);
  let revealed:string;try{revealed=await openPassword(target.password_cipher,env.PASSWORD_VAULT_KEY!,id,target.hash);}catch{fail('ไม่สามารถเปิดดูรหัสนี้ได้ ให้พนักงานเข้าสู่ระบบสำเร็จอีกครั้งเพื่อบันทึกสำเนาใหม่',409);}
  const valid=await db().prepare("SELECT 1 FROM auth_accounts o JOIN members om ON om.id=o.member_id JOIN auth_accounts t ON t.member_id=? WHERE o.member_id=? AND o.hash=? AND (om.role='owner' OR EXISTS(SELECT 1 FROM role_settings r WHERE r.id=om.role AND r.active=1 AND lower(trim(r.name))='admin')) AND om.active=1 AND t.hash=? AND t.password_cipher=?").bind(id,user.userId,owner.hash,target.hash,target.password_cipher).first();
  if(!valid)fail('บัญชีมีการเปลี่ยนแปลง กรุณาเข้าสู่ระบบและยืนยันอีกครั้ง',409);
  await log(user.displayName,'เปิดดูรหัสผ่านพนักงาน','บัญชี: '+target.username+' · ID: '+id).run();
  return json({password:revealed!,expiresIn:30});
 }
 if(b.action==='staff-password'){
  allow(user,['owner']);const u=username(b.username),name=str(b.name),role=str(b.role),pw=password(b.password);if(role==='owner'||!await getRole(role))fail('Role ไม่ถูกต้อง');const m=b.memberId?await db().prepare('SELECT id,email,role FROM members WHERE id=?').bind(str(b.memberId)).first<any>():await db().prepare('SELECT m.id,m.email,m.role FROM members m JOIN auth_accounts a ON a.member_id=m.id WHERE a.username=?').bind(u).first<any>();if(b.memberId&&!m)fail('ไม่พบบัญชี',404);if(u==='owner'||m?.role==='owner')fail('บัญชี Owner ต้องเปลี่ยนรหัสผ่านของตนเอง');const id=m?.id||uuid();const e=m?.email||'internal:'+id;const taken=await db().prepare('SELECT member_id FROM auth_accounts WHERE username=? AND member_id<>?').bind(u,id).first();if(taken)fail('Username นี้มีผู้ใช้งานแล้ว');const salt=randomToken(),hash=await passwordHash(pw,salt);
  await db().batch([db().prepare('INSERT INTO members (id,email,name,role,active) VALUES (?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=excluded.role,active=1').bind(id,e,name,role),db().prepare('INSERT INTO auth_accounts (member_id,email,username,salt,hash,created) VALUES (?,?,?,?,?,?) ON CONFLICT(member_id) DO UPDATE SET username=excluded.username,salt=excluded.salt,hash=excluded.hash').bind(id,e,u,salt,hash,Date.now()),db().prepare('UPDATE auth_accounts SET password_cipher=? WHERE member_id=?').bind(env.PASSWORD_VAULT_KEY?await sealPassword(pw,env.PASSWORD_VAULT_KEY,id,hash):null,id),db().prepare('DELETE FROM auth_sessions WHERE member_id=?').bind(id),log(user.displayName,'ตั้งค่าบัญชีพนักงาน',u+' → '+role)]);return json({ok:true});
 }
 if(b.action==='change-own-account'){
  allow(user,['owner']);const u=username(b.username),old=password(b.oldPassword);const pw=b.password===undefined||b.password===''?null:password(b.password);
  await limit('change:'+user.userId,8);const a=await db().prepare('SELECT * FROM auth_accounts WHERE member_id=?').bind(user.userId).first<any>();
  if(!a||!equal(await passwordHash(old,a.salt),a.hash))fail('รหัสผ่านเดิมไม่ถูกต้อง',401);
  const taken=await db().prepare('SELECT member_id FROM auth_accounts WHERE username=? AND member_id<>?').bind(u,user.userId).first();if(taken)fail('Username นี้มีผู้ใช้งานแล้ว');
  const salt=pw?randomToken():a.salt,hash=pw?await passwordHash(pw,salt):a.hash;
  await db().batch([db().prepare('UPDATE auth_accounts SET username=?,salt=?,hash=? WHERE member_id=?').bind(u,salt,hash,user.userId),db().prepare('UPDATE auth_accounts SET password_cipher=? WHERE member_id=?').bind(env.PASSWORD_VAULT_KEY?await sealPassword(pw||old,env.PASSWORD_VAULT_KEY,user.userId,hash):null,user.userId),db().prepare('DELETE FROM auth_sessions WHERE member_id=?').bind(user.userId),db().prepare('DELETE FROM auth_attempts WHERE key=?').bind('change:'+user.userId),log(user.displayName,'เปลี่ยนบัญชี Owner','Username: '+u+(pw?' · เปลี่ยนรหัสผ่าน':''))]);return session(req,user.userId,{username:u});
 }
 if(b.action==='change-password'){
  const old=password(b.oldPassword),pw=password(b.password);const a=await db().prepare('SELECT * FROM auth_accounts WHERE member_id=?').bind(user.userId).first<any>();await limit('change:'+user.userId,8);if(!a||!equal(await passwordHash(old,a.salt),a.hash))fail('รหัสผ่านเดิมไม่ถูกต้อง',401);const salt=randomToken(),hash=await passwordHash(pw,salt);
  await db().batch([db().prepare('UPDATE auth_accounts SET salt=?,hash=? WHERE member_id=?').bind(salt,hash,user.userId),db().prepare('UPDATE auth_accounts SET password_cipher=? WHERE member_id=?').bind(env.PASSWORD_VAULT_KEY?await sealPassword(pw||old,env.PASSWORD_VAULT_KEY,user.userId,hash):null,user.userId),db().prepare('DELETE FROM auth_sessions WHERE member_id=?').bind(user.userId),db().prepare('DELETE FROM auth_attempts WHERE key=?').bind('change:'+user.userId),log(user.displayName,'เปลี่ยนรหัสผ่าน','บัญชีตนเอง')]);return session(req,user.userId);
 }
 fail('คำสั่งไม่ถูกต้อง');
 }catch(e){return errorResponse(e);}}
