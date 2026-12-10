'use client';
import {canEditDocument} from '@/lib/document-permissions';
import {isAdministrator} from '@/lib/permissions';
import {useEffect,useState} from 'react';
export default function ShippingForm({sale,user,busy,onSave,onBack,part,backLabel='กลับดูบิล'}:{backLabel?:string;part?:'address'|'tracking';user:any;sale:any;busy:boolean;onSave:(body:any)=>void;onBack:()=>void}){
 const [address,setAddress]=useState(sale.shipping_address||''),[tracking,setTracking]=useState(sale.tracking||''),[reasons,setReasons]=useState({address:'',tracking:'',status:''});const admin=isAdministrator(user);
 useEffect(()=>{setAddress(sale.shipping_address||'');setReasons(r=>({...r,address:''}));},[sale.shipping_address]);
 useEffect(()=>{setTracking(sale.tracking||'');setReasons(r=>({...r,tracking:''}));},[sale.tracking]);
 useEffect(()=>{setReasons(r=>({...r,status:''}));},[sale.shipped_at]);
 function form(part:'address'|'tracking'|'status',title:string,value:string|boolean,before:string|boolean,bit:number,input:React.ReactNode){
 const allowed=canEditDocument(user,sale,('shipping.'+part) as 'shipping.address'|'shipping.tracking'|'shipping.status'),changed=value!==before||(part==='tracking'&&!!value&&!sale.shipped_at),needsReason=changed&&(part==='tracking'?((value!==before&&(!!before||!!(sale.document_locks&2)))||(!sale.shipped_at&&!!(sale.document_locks&4))):(!!before||!!(sale.document_locks&bit))),approval=!admin&&needsReason;
 return <section className="shipping-part panel"><h3>{title}</h3><p>{part==='tracking'?'บันทึกเลข Tracking แล้วเปลี่ยนเป็นส่งแล้วอัตโนมัติ':part==='status'?'ใช้เมื่อจำเป็นต้องแก้กลับเป็นรอจัดส่ง':'บันทึกและขออนุมัติแยกจากส่วนอื่น'}</p><form onSubmit={e=>{e.preventDefault();onSave({action:'shipping',part,id:sale.id,expected:before,...(part==='address'?{shippingAddress:value}:part==='tracking'?{tracking:value}:{shipped:value}),reason:reasons[part]});}}>{input}{needsReason&&<>{approval&&<p className="alert">ต้องให้ Admin / Owner อนุมัติการแก้ไข{title}ก่อน {part==='tracking'?'เมื่ออนุมัติจะเปลี่ยนเป็นส่งแล้วอัตโนมัติ':'ข้อมูลส่วนอื่นไม่เปลี่ยน'}</p>}<label>เหตุผลที่ขอแก้ไข{title}<textarea required maxLength={300} value={reasons[part]} onChange={e=>setReasons({...reasons,[part]:e.target.value})}/></label></>}<button className="primary" disabled={busy||!allowed||!changed}>{approval?'ขออนุมัติแก้ไข'+title:part==='tracking'?'บันทึก Tracking และจัดส่ง':part==='status'?'แก้เป็นรอจัดส่ง':'บันทึก'+title}</button></form></section>;
 }
 return <><h2>ข้อมูลจัดส่ง</h2><p className="ref-text">{sale.bill_no||sale.id}</p><p>บันทึกที่อยู่แยกจากเลข Tracking · บันทึก Tracking แล้วถือว่าจัดส่งทันที</p><div className="shipping-parts">
 {part!=='tracking'&&form('address','ที่อยู่จัดส่ง',address.trim(),sale.shipping_address||'',1,<label>ที่อยู่จัดส่ง<textarea readOnly={!canEditDocument(user,sale,'shipping.address')} required maxLength={1000} value={address} onChange={e=>setAddress(e.target.value)}/></label>)}
 {part!=='address'&&form('tracking','เลข Tracking',tracking.trim(),sale.tracking||'',2,<label>เลข Tracking<input readOnly={!canEditDocument(user,sale,'shipping.tracking')} required maxLength={100} value={tracking} onChange={e=>setTracking(e.target.value)}/></label>)}
 {part!=='address'&&<section className="shipping-part panel"><h3>สถานะจัดส่ง</h3><p role="status">{sale.shipped_at?'ส่งแล้ว':'รอจัดส่ง · บันทึกเลข Tracking เพื่อจัดส่ง'}</p>{!!sale.shipped_at&&canEditDocument(user,sale,'shipping.status')&&form('status','สถานะจัดส่ง',false,true,4,<p>เปลี่ยนกลับเป็นรอจัดส่ง โดยยังเก็บเลข Tracking เดิม</p>)}</section>}
 </div><button type="button" disabled={busy} onClick={onBack}>{backLabel}</button></>;
}
