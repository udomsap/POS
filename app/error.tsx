'use client';
export default function ErrorPage({reset}:{reset:()=>void}){return <div className="welcome" role="alert"><h1>โหลดหน้าไม่สำเร็จ</h1><p>ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง</p><button onClick={()=>window.location.reload()}>โหลดเวอร์ชันล่าสุด</button><button onClick={reset}>ลองอีกครั้ง</button></div>;}
