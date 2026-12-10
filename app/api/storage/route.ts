import {current,allow,db,bucket,json,errorResponse} from '@/lib/server';
import {collectOrphans} from '@/lib/file-lifecycle';
export const dynamic='force-dynamic';
export async function GET(){try{
 const user=await current();allow(user,['owner']);
 const [d1,r2]=await Promise.all([(async()=>{try{const r=await db().prepare('SELECT 1').run();const bytes=r.meta.size_after;if(!Number.isFinite(bytes)||bytes<=0)throw new Error();const limitBytes=10_000_000_000;return {ok:true,bytes,limitBytes,remainingBytes:Math.max(0,limitBytes-bytes)};}catch{return {ok:false,error:'ตรวจสอบขนาด D1 ไม่สำเร็จ'};}})(),(async()=>{try{let bytes=0,count=0,cursor:string|undefined;for(let page=0;page<500;page++){const r=await bucket().list({limit:1000,cursor});for(const o of r.objects){bytes+=o.size;count++;}if(!r.truncated)return {ok:true,bytes,count};if(!r.cursor||r.cursor===cursor)throw new Error();cursor=r.cursor;}throw new Error();}catch{return {ok:false,error:'ตรวจสอบ R2 ไม่สำเร็จหรือรายการมากเกินขอบเขตการตรวจครั้งนี้'};}})()]);
 return json({d1,r2,checkedAt:Date.now()});
 }catch(e){return errorResponse(e);}}
// Cleanup is an explicit same-origin write, never a side effect of a measurement GET.
export async function POST(req:Request){try{const {checkOrigin}=await import('@/lib/server');checkOrigin(req);allow(await current(),['owner']);return json({removed:await collectOrphans()});}catch(e){return errorResponse(e);}}
