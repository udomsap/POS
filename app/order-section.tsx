'use client';
import {useEffect,useState} from 'react';
import {can,canApproveOrders} from '@/lib/permissions';
import {canEditDocument} from '@/lib/document-permissions';
import OrderHistory from './order-history';
import OrderItemsEditor from './order-items-editor';
import ShippingForm from './shipping-form';
import OrderBalance from './order-balance';
export type OrderSectionName='items'|'recipient'|'address'|'tracking'|'slip'|'production';
const labels:Record<OrderSectionName,string>={items:'สินค้า',recipient:'ผู้รับ',address:'ที่อยู่จัดส่ง',tracking:'Tracking',slip:'สลิป',production:'ใบผลิต'};
const money=(n:number)=>new Intl.NumberFormat('th-TH',{style:'currency',currency:'THB'}).format(n/100);
export default function OrderSection({section,sale,user,products,busy,refreshKey,onSave,onUpload,onBack}:{section:OrderSectionName;sale:any;user:any;products:any[];busy:boolean;refreshKey?:number;onSave:(body:any)=>void;onUpload:(file:File,reason:string)=>void;onBack:()=>void}){
 const [mode,setMode]=useState<'current'|'edit'|'history'>('current'),[reason,setReason]=useState('');const admin=canApproveOrders(user),slipAllowed=can(user,'slips.all')||(sale.user_id===user.userId&&can(user,'slips.own'));
 useEffect(()=>{setMode('current');setReason('');},[section,refreshKey]);
 const recorded=section==='tracking'?!!sale.tracking||!!sale.shipped_at||!!(sale.document_locks&6):section==='production'?!!sale.production_printed_at||!!(sale.document_locks&8):section==='slip'?!!sale.slip||!!(sale.document_locks&16):section==='address'?!!sale.shipping_address||!!(sale.document_locks&1):true;
 const actionLabel=recorded?'แก้ไข':section==='tracking'?'บันทึก Tracking':section==='production'?'บันทึกใบผลิต':section==='slip'?'แนบสลิป':'บันทึกที่อยู่จัดส่ง';
 const editable=!sale.voided&&!sale.archived&&(section==='address'?canEditDocument(user,sale,'shipping.address'):section==='tracking'?canEditDocument(user,sale,'shipping.tracking'):section==='slip'?(recorded?canEditDocument(user,sale,'slips.replace'):slipAllowed):section==='production'?canEditDocument(user,sale,'production'):(canEditDocument(user,sale,'orders.edit')||admin));
 return <div className="order-section"><header className="order-section-header"><div><span className="eyebrow">ข้อมูลออเดอร์</span><h2>{labels[section]}</h2><p className="ref-text">{sale.bill_no||sale.id}</p></div>{mode==='current'&&editable&&<button type="button" className="primary" onClick={()=>setMode('edit')}>{actionLabel}</button>}</header>
 <nav className="order-section-tabs" aria-label={'มุมมอง'+labels[section]}><button type="button" aria-pressed={mode==='current'} onClick={()=>setMode('current')} disabled={busy}>ข้อมูลปัจจุบัน</button><button type="button" aria-pressed={mode==='history'} onClick={()=>setMode('history')} disabled={busy}>ประวัติ</button>{mode==='edit'&&<button type="button" disabled={busy} onClick={()=>setMode('current')}>{recorded?'ยกเลิกการแก้ไข':'ยกเลิก'}</button>}</nav>
 {mode==='current'&&<section className="order-section-content">
 {section==='items'&&<><div className="table-wrap"><table><thead><tr><th>สินค้า</th><th>จำนวน</th><th>ราคา / ชิ้น</th><th>รวม</th></tr></thead><tbody>{sale.items.map((i:any,index:number)=><tr key={index}><td>{i.name}{i.reward&&<small>ของรางวัล</small>}</td><td>{i.qty}</td><td>{i.price_known===false?'ไม่ระบุ':money(i.price||0)}</td><td>{i.price_known===false?'ไม่ระบุ':money(i.line_total??i.qty*i.price)}</td></tr>)}</tbody></table></div><p>ส่วนลด {money(sale.discount||0)} · ยอดสุทธิ <strong>{sale.amount_unknown?'ไม่ระบุ':money(sale.total)}</strong></p><OrderBalance sale={sale}/></>}
 {section==='recipient'&&<dl className="section-detail"><dt>ชื่อผู้รับ / ลูกค้าในบิล</dt><dd>{sale.customer_name||'ลูกค้าทั่วไป'}</dd>{sale.customer_phone&&<><dt>เบอร์โทรสมาชิก</dt><dd>{sale.customer_phone}</dd></>}</dl>}
 {section==='address'&&<p className="order-section-address">{sale.shipping_address||sale.customer_address||'ยังไม่มีที่อยู่จัดส่ง'}</p>}
 {section==='tracking'&&<dl className="section-detail">
   <dt>ชื่อลูกค้า / ผู้รับ</dt>
   <dd>{sale.customer_name||'ลูกค้าทั่วไป'}</dd>
   <dt>ที่อยู่จัดส่ง</dt>
   <dd className="order-section-address">{sale.shipping_address||sale.customer_address||'ยังไม่มีที่อยู่จัดส่ง'}</dd>
   <dt>เลข Tracking</dt><dd className="mono">{sale.tracking||'ยังไม่มีเลข Tracking'}</dd><dt>สถานะจัดส่ง</dt><dd>{sale.shipped_at?'ส่งแล้ว':'รอจัดส่ง'}</dd>{sale.shipped_at&&<><dt>วันที่บันทึกจัดส่ง</dt><dd>{new Date(sale.shipped_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})}</dd></>}</dl>}
 {section==='slip'&&(sale.slip?<><p>แนบสลิปแล้ว</p>{slipAllowed&&<a className="button" href={'/api/file?key='+encodeURIComponent(sale.slip)} target="_blank" rel="noreferrer">ดูภาพสลิป</a>}</>:<p>ยังไม่มีสลิป</p>)}
 {section==='production'&&<><p>สถานะใบผลิต: <strong>{sale.production_printed_at?'ผลิตแล้ว':'รอส่งใบผลิต'}</strong></p>{sale.production_printed_at&&<p>{new Date(sale.production_printed_at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})} · {sale.production_printed_by}</p>}</>}
 </section>}
 {mode==='history'&&<OrderHistory sale={sale} part={section} embedded/>}
 {mode==='edit'&&<section className="order-section-editor">{!admin&&recorded&&<p className="password-note">การแก้ข้อมูลเดิมต้องได้รับอนุมัติจาก Admin / Owner ก่อน</p>}
 {section==='items'&&<OrderItemsEditor backLabel="ยกเลิก" sale={sale} user={user} products={products} busy={busy} onSave={onSave} onBack={()=>setMode('current')}/>}
 {(section==='address'||section==='tracking')&&<ShippingForm backLabel="ยกเลิก" part={section} sale={sale} user={user} busy={busy} onSave={onSave} onBack={()=>setMode('current')}/>}
 {section==='recipient'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);onSave({action:'order-details',id:sale.id,customerName:f.get('name'),expectedName:sale.customer_name,reason:f.get('reason')});}}><label>ชื่อผู้รับ<input name="name" required maxLength={160} defaultValue={sale.customer_name}/></label><label>เหตุผลที่แก้ไข<textarea name="reason" required maxLength={300}/></label><button className="primary" disabled={busy}>{admin?'บันทึก':'ส่งขออนุมัติ'}</button></form>}
 {section==='slip'&&<><p>{sale.slip?'เลือกสลิปใหม่เพื่อแทนสลิปเดิม':'แนบหลักฐานการชำระเงิน'}</p>{sale.slip&&<label>เหตุผลที่เปลี่ยนสลิป<input required maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>}<label className="upload-box">เลือกภาพสลิป<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||!!sale.slip&&!reason.trim()} onChange={e=>{const file=e.target.files?.[0];if(file)onUpload(file,reason);}}/></label></>}
 {section==='production'&&<form onSubmit={e=>{e.preventDefault();onSave({action:sale.production_printed_at?'production-reset':'production-printed',id:sale.id,reason});}}><p>{sale.production_printed_at?'เปลี่ยนสถานะกลับเป็นรอผลิต':'บันทึกว่าส่งใบผลิตให้ฝ่ายผลิตแล้ว'}</p><label>{recorded?'เหตุผลที่แก้ไข':'หมายเหตุ (ถ้ามี)'}<textarea maxLength={300} required={!!sale.production_printed_at||!!(sale.document_locks&8)} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="primary" disabled={busy}>{!recorded?'บันทึกใบผลิต':admin?'บันทึกการแก้ไข':'ส่งขออนุมัติ'}</button></form>}
 </section>}
 <div className="modal-actions"><button type="button" disabled={busy} onClick={onBack}>กลับดูบิล</button></div></div>;
}
