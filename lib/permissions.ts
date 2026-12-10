export const PERMISSIONS={
 'mcp.read':'ให้ AI อ่านข้อมูลผ่าน MCP (ยังตรวจสิทธิ์รายส่วน)',
 'customers.view':'ค้นหาและดูลูกค้า / แต้ม',
 'customers.manage':'เพิ่มและแก้ไขลูกค้า',
 'crm.view':'ดูยอดซื้อและประวัติลูกค้า',
 'promotions.use':'ใช้โปรโมชั่นและแลกแต้ม',
 'promotions.manage':'ตั้งโปรโมชั่นและกติกาแต้ม',
 'promotions.delete':'ลบและกู้คืนโปรโมชั่น / ของรางวัล',
 'products.view':'ดูสินค้าและคงเหลือ',
 'products.manage':'เพิ่ม / แก้ไข / ซ่อนสินค้าและรูป',
 'costs.view':'ดูราคาต้นทุนสินค้าและต้นทุนในบิล / ไฟล์ส่งออก',
 'costs.edit':'แก้ไขราคาต้นทุน (ต้องมีสิทธิ์ดูต้นทุนและแก้ไขสินค้า)',
 'stock.manage':'ปรับสต็อกสินค้า',
 'sales.create':'ขายสินค้า',
 'sales.discount':'ให้ส่วนลด',
 'sales.view':'ดูประวัติการขายและใบเสร็จ',
 'shipping.address.own':'บันทึกที่อยู่ / ขอแก้ไข · บิลตนเอง',
 'shipping.address.all':'บันทึกที่อยู่ / ขอแก้ไข · ทุกบิล',
 'shipping.tracking.own':'บันทึก Tracking / ขอแก้ไข · บิลตนเอง',
 'shipping.tracking.all':'บันทึก Tracking / ขอแก้ไข · ทุกบิล',
 'shipping.status.own':'บันทึกสถานะจัดส่ง / ขอแก้ไข · บิลตนเอง',
 'shipping.status.all':'บันทึกสถานะจัดส่ง / ขอแก้ไข · ทุกบิล',
 'production.own':'บันทึกสถานะใบผลิต · บิลตนเอง',
 'production.all':'บันทึกสถานะใบผลิต · ทุกบิล',
 'slips.replace.own':'ขออนุมัติเปลี่ยนสลิปเดิม · บิลตนเอง',
 'slips.replace.all':'ขออนุมัติเปลี่ยนสลิปเดิม · ทุกบิล',
 'sales.void':'ขอยกเลิกบิล (Admin / Owner ยกเลิกได้ทันที)',
 'slips.own':'แนบสลิปบิลตนเอง',
 'slips.all':'ดูและแนบสลิปทุกบิล',
 'reports.view':'ดูรายงานยอดขาย',
 'moves.view':'ดูความเคลื่อนไหวสต็อก',
 'audit.view':'ดูบันทึกการใช้งาน',
} as const;
export type Permission=keyof typeof PERMISSIONS;
const common:Permission[]=['products.view','sales.view','reports.view','moves.view'];
export const DEFAULT_ROLES=[
 {id:'owner',name:'Owner · เจ้าของร้าน',description:'จัดการทุกส่วน รวมบัญชีผู้ใช้และ Role',permissions:Object.keys(PERMISSIONS) as Permission[],builtin:true},
 {id:'manager',name:'Manager · ผู้จัดการ',description:'จัดการสินค้า สต็อก การขายและบิล',permissions:Object.keys(PERMISSIONS).filter(p=>p!=='promotions.delete'&&p!=='mcp.read'&&!p.startsWith('costs.')) as Permission[],builtin:true},
 {id:'cashier',name:'Cashier · พนักงานขาย',description:'ขายสินค้าและแนบสลิปบิลตนเอง',permissions:[...common,'customers.view','customers.manage','promotions.use','sales.create','sales.discount','slips.own','shipping.address.own','shipping.tracking.own','shipping.status.own','production.own','slips.replace.own'] as Permission[],builtin:true},
 {id:'viewer',name:'Viewer · ดูข้อมูล',description:'ดูสินค้า ประวัติและรายงาน',permissions:common,builtin:true},
];
export function isAdministrator(user:{role:string;roleName?:string}|null|undefined){return !!user&&(user.role==='owner'||user.role==='admin'||user.roleName?.trim().toLowerCase()==='admin');}
export function can(user:{role:string;roleName?:string;permissions?:string[]}|null|undefined,p:Permission){return !!user&&(isAdministrator(user)||!!user.permissions?.includes(p));}
