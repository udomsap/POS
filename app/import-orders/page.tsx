import {current,allow,AppError} from '@/lib/server';
import ImportOrdersClient from './import-orders-client';
export const dynamic='force-dynamic';
export default async function ImportOrdersPage(){
 try{const user=await current();allow(user,['owner']);return <ImportOrdersClient/>;}
 catch(e){return <div className="welcome"><h1>นำเข้าประวัติจาก Sheet Order</h1><p>{e instanceof AppError?e.message:'สำหรับเจ้าของร้านเท่านั้น กรุณาเข้าสู่ระบบ'}</p><a className="button primary" href="/">กลับไป Login / หน้าร้าน</a></div>;}
}
