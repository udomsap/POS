import {current,allow,AppError} from '@/lib/server';
import MaintenanceClient from './maintenance-client';
export const dynamic='force-dynamic';
export default async function MaintenancePage(){
 try{const user=await current();allow(user,['owner']);return <MaintenanceClient/>;}
 catch(e){return <div className="welcome"><h1>เริ่มข้อมูลขายและสต็อกใหม่</h1><p>{e instanceof AppError?e.message:'สำหรับเจ้าของร้านเท่านั้น กรุณาเข้าสู่ระบบ'}</p><a className="button primary" href="/">กลับไป Login / หน้าร้าน</a></div>;}
}
