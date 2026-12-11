import { env } from 'cloudflare:workers';
import { cookies } from 'next/headers';
import { digest } from './passwords';
import { DEFAULT_ROLES, PERMISSIONS, isAdministrator, can, type Permission } from './permissions';
export function db(){ if(!env.DB) throw new Error('Database unavailable'); return env.DB; }
export function bucket(){ if(!env.BUCKET) throw new Error('Storage unavailable'); return env.BUCKET; }
export class AppError extends Error { constructor(message:string,public status=400){super(message);} }
export const fail=(message:string,status=400):never=>{throw new AppError(message,status);};
export const uuid=()=>crypto.randomUUID();
export async function current(options:{catalog?:boolean;sessionToken?:string}={}){
  const token=options.sessionToken??(await cookies()).get('wannabun_session')?.value;
  if(!token||!/^[a-f0-9]{64}$/.test(token))fail('กรุณาเข้าสู่ระบบ Wannabun',401);
  const m=await db().prepare("SELECT m.id,m.name,m.role,m.active,COALESCE(a.username,CASE WHEN m.role='owner' THEN 'owner' ELSE '' END) AS username,r.id AS custom_role_id,r.name AS custom_role_name,r.permissions AS custom_role_permissions,r.active AS custom_role_active"+(options.catalog?",(SELECT revision FROM catalog_revision WHERE id=1) AS catalog_revision":"")+" FROM auth_sessions s JOIN members m ON m.id=s.member_id JOIN auth_accounts a ON a.member_id=m.id LEFT JOIN role_settings r ON r.id=m.role WHERE s.hash=? AND s.expires>?").bind(await digest(token!),Date.now()).first<{id:string,username:string,name:string,role:string,active:number,catalog_revision?:number;custom_role_id:string|null;custom_role_name:string|null;custom_role_permissions:string|null;custom_role_active:number|null}>();
  if(!m?.active)fail('กรุณาเข้าสู่ระบบใหม่ หรือบัญชีถูกระงับ',401);
  const role=m!.role==='owner'?DEFAULT_ROLES[0]:m!.custom_role_id?(m!.custom_role_active?{name:m!.custom_role_name!,permissions:isAdministrator({role:m!.role,roleName:m!.custom_role_name!})?Object.keys(PERMISSIONS):JSON.parse(m!.custom_role_permissions!)}:null):DEFAULT_ROLES.find(r=>r.id===m!.role);
  if(!role)fail('Role ของบัญชีนี้ไม่พร้อมใช้งาน กรุณาติดต่อ Owner',403);
  return {catalogRevision:m!.catalog_revision,userId:m!.id,username:m!.username,displayName:m!.name,fullName:m!.name,role:m!.role,roleName:role!.name,permissions:role!.permissions,active:m!.active};
}
export async function getRole(id:string){if(id==='owner')return DEFAULT_ROLES[0];const custom=await db().prepare('SELECT id,name,description,permissions,active FROM role_settings WHERE id=?').bind(id).first<any>();if(custom)return custom.active?{...custom,permissions:isAdministrator({role:id,roleName:custom.name})?Object.keys(PERMISSIONS):JSON.parse(custom.permissions),builtin:DEFAULT_ROLES.some(r=>r.id===id)}:null;return DEFAULT_ROLES.find(r=>r.id===id)||null;}
export async function allRoles(){const rows=await db().prepare('SELECT id,name,description,permissions FROM role_settings WHERE active=1 ORDER BY name').all<any>();const map=new Map(DEFAULT_ROLES.map(r=>[r.id,{...r}]));for(const r of rows.results){if(r.id!=='owner')map.set(r.id,{...r,permissions:isAdministrator({role:r.id,roleName:r.name})?Object.keys(PERMISSIONS):JSON.parse(r.permissions),builtin:DEFAULT_ROLES.some(d=>d.id===r.id)});}return [...map.values()];}
export function requirePermission(user:{role:string;permissions?:string[]},p:Permission){if(!can(user,p))fail('คุณไม่มีสิทธิ์ดำเนินการนี้',403);}
export function allow(user:{role:string;roleName?:string},roles:string[]){if(!roles.includes(user.role)&&!(roles.includes('owner')&&isAdministrator(user)))fail('คุณไม่มีสิทธิ์ดำเนินการนี้',403);}
export function str(value:unknown,max=160){if(typeof value!=='string'||!value.trim()||value.length>max)fail('ข้อมูลข้อความไม่ถูกต้อง');return (value as string).trim();}
export function int(value:unknown,min=0,max=100000000){if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)fail('จำนวนหรือยอดเงินไม่ถูกต้อง');return value as number;}
export function log(actor:string,action:string,detail:string){return db().prepare('INSERT INTO audit (id,created,actor,action,detail) VALUES (?,?,?,?,?)').bind(uuid(),Date.now(),actor,action,detail);}
export function json(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
export function errorResponse(e:unknown){if(e instanceof AppError)return json({error:e.message},e.status);if(e instanceof SyntaxError)return json({error:'รูปแบบข้อมูล JSON ไม่ถูกต้อง'},400);const msg=String(e);if(msg.includes('SQLITE_CONSTRAINT')||msg.includes('UNIQUE constraint')||msg.includes('CHECK constraint'))return json({error:'บันทึกไม่สำเร็จ ข้อมูลอาจเปลี่ยนจากเครื่องอื่น กรุณารีเฟรชและลองอีกครั้ง'},409);console.error(e);return json({error:'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง'},500);}
export function checkOrigin(req:Request){const origin=req.headers.get('origin');if(!origin||new URL(origin).host!==new URL(req.url).host)fail('Invalid origin',403);}
