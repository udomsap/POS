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
 'orders.edit.own':'ขออนุมัติแก้ไขรายการสินค้า / ชื่อผู้รับ · บิลตนเอง',
 'orders.edit.all':'ขออนุมัติแก้ไขรายการสินค้า / ชื่อผู้รับ · ทุกบิล',
 'orders.approve':'อนุมัติคำขอแก้ไขและยกเลิกบิล',
 'sales.void':'ขอยกเลิกบิล (ผู้อนุมัติ / Owner ยกเลิกได้ทันที)',
 'slips.own':'แนบสลิปบิลตนเอง',
 'slips.all':'ดูและแนบสลิปทุกบิล',
 'reports.view':'ดูรายงานยอดขาย',
 'moves.view':'ดูความเคลื่อนไหวสต็อก',
 'audit.view':'ดูบันทึกการใช้งาน',
} as const;
export type Permission=keyof typeof PERMISSIONS;
const common:Permission[]=['products.view','sales.view','reports.view','moves.view'];
export const DEFAULT_ROLES=[
 {id:'owner',name:'Owner · เจ้าของร้าน',description:'จัดการทุกส่วน รวมบัญชีผู้ใช้ Role ต้นทุน และการตั้งค่าระบบ',permissions:Object.keys(PERMISSIONS) as Permission[],builtin:true},
 {id:'manager',name:'Manager · ผู้จัดการ',description:'จัดการสินค้า สต็อก โปรโมชั่น การขาย และอนุมัติคำขอแก้บิล',permissions:Object.keys(PERMISSIONS).filter(p=>p!=='promotions.delete'&&p!=='mcp.read'&&!p.startsWith('costs.')) as Permission[],builtin:true},
 {id:'cashier',name:'Cashier · พนักงานขายหน้าร้าน',description:'ขายสินค้าหน้าร้าน ใช้โปรโมชั่น สมัครสมาชิก และแนบสลิปบิลตนเอง',permissions:['products.view','sales.view','customers.view','customers.manage','promotions.use','sales.create','slips.own','slips.replace.own','shipping.address.own','orders.edit.own'] as Permission[],builtin:true},
 {id:'online_admin',name:'Online Admin · แอดมินออนไลน์',description:'รับออเดอร์ออนไลน์ แนบสลิป กรอกที่อยู่ลูกค้า และส่งคำขอแก้/ยกเลิกบิล',permissions:['products.view','sales.view','customers.view','customers.manage','crm.view','promotions.use','sales.create','slips.all','slips.replace.own','shipping.address.all','orders.edit.own','sales.void'] as Permission[],builtin:true},
 {id:'production_packing',name:'Production & Packing · ฝ่ายผลิตและแพ็กส่ง',description:'พิมพ์ใบผลิต โหลดแบบ Custom บันทึก Tracking และสถานะจัดส่ง',permissions:['products.view','sales.view','production.all','shipping.tracking.all','shipping.status.all','moves.view'] as Permission[],builtin:true},
 {id:'viewer',name:'Accountant / Viewer · บัญชีและตรวจสอบ',description:'ดูสินค้า ประวัติการขาย สลิป ต้นทุน รายงาน และ Audit (อ่านอย่างเดียว)',permissions:[...common,'slips.all','costs.view','audit.view','customers.view','crm.view'] as Permission[],builtin:true},
];
export function isAdministrator(user:{role:string;roleName?:string}|null|undefined){return !!user&&user.role==='owner';}
export function can(user:{role:string;roleName?:string;permissions?:string[]}|null|undefined,p:Permission){return !!user&&(isAdministrator(user)||!!user.permissions?.includes(p));}
export function canApproveOrders(user:{role:string;roleName?:string;permissions?:string[]}|null|undefined){return can(user,'orders.approve');}
