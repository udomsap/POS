import {env} from 'cloudflare:workers';
import {current,allow,checkOrigin,fail,json,errorResponse,str} from '@/lib/server';
import {sendLineOrderTest} from '@/lib/line-orders';

export const dynamic='force-dynamic';

export async function POST(request:Request){
 try{
  checkOrigin(request);
  const user=await current();
  allow(user,['owner']);
  if(!request.headers.get('content-type')?.includes('application/json'))fail('JSON required');
  const raw=await request.text();
  if(raw.length>1000)fail('ข้อมูลมากเกินไป');
  const body=JSON.parse(raw);
  if(body.action!=='test')fail('คำสั่งไม่ถูกต้อง');
  const id=str(body.id,80);
  if(!/^line-test-[a-f0-9-]{36}$/i.test(id))fail('รหัสทดสอบไม่ถูกต้อง');
  const result=await sendLineOrderTest(env,id);
  if(result.status==='unavailable')fail('ยังไม่ได้เชื่อม LINE สำหรับส่งข้อความ');
  if(result.status==='not-linked')fail('ยังไม่ได้เชื่อมกลุ่ม LINE กับ Wannabun POS');
  if(result.status==='rate-limited')fail('เพิ่งส่งข้อความทดสอบไป กรุณารอ 1 นาทีก่อนทดสอบอีกครั้ง',429);
  if(result.status==='failed')fail('LINE ปฏิเสธข้อความทดสอบ กรุณาตรวจการเชื่อมต่อ');
  return json({ok:result.status==='accepted',status:result.status});
 }catch(error){return errorResponse(error);}
}
