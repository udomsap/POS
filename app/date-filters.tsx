'use client';
import {useEffect,useRef,useState} from 'react';

const readableDate=(iso:string)=>iso?new Intl.DateTimeFormat('th-TH',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Bangkok'}).format(new Date(iso+'T00:00:00+07:00')):'';

type Range={from:string;to:string;ids:string[];category:string;subcategory:string;size:string;channel?:string;status?:string;query?:string};

export default function DateFilters({range,products,onApply,showChannels=false,showChannelFilter=false}:{range:Range;showChannels?:boolean;showChannelFilter?:boolean;products?:{id:string;name:string;barcode:string;category:string;subcategory:string;size:string}[];onApply:(range:Range)=>void}){
 const [productOpen,setProductOpen]=useState(false),[channel,setChannel]=useState(range.channel||''),[status,setStatus]=useState(range.status||'');
 const [from,setFrom]=useState(range.from),[to,setTo]=useState(range.to),[ids,setIds]=useState(range.ids),[search,setSearch]=useState(''),[category,setCategory]=useState(range.category||''),[subcategory,setSubcategory]=useState(range.subcategory||''),[size,setSize]=useState(range.size||'');
 const [query,setQuery]=useState(range.query||'');
 const firstRender=useRef(true),onApplyRef=useRef(onApply);onApplyRef.current=onApply;
 const categories=[...new Set((products||[]).map(p=>p.category).filter(Boolean))].sort();
 const subcategories=[...new Set((products||[]).filter(p=>(!category||p.category===category)).map(p=>p.subcategory).filter(Boolean))].sort();
 const sizes=[...new Set((products||[]).filter(p=>(!category||p.category===category)&&(!subcategory||p.subcategory===subcategory)).map(p=>p.size).filter(Boolean))].sort();
 const filtered=(products||[]).filter(p=>(!category||p.category===category)&&(!subcategory||p.subcategory===subcategory)&&(!size||p.size===size)&&[p.name,p.barcode].join(' ').toLowerCase().includes(search.toLowerCase()));
 useEffect(()=>{
  if(firstRender.current){firstRender.current=false;return;}
  if(from&&to&&from>to)return;
  const timer=setTimeout(()=>onApplyRef.current({from,to,ids,category,subcategory,size,channel,status,query:query.trim()}),300);
  return()=>clearTimeout(timer);
 },[from,to,ids,category,subcategory,size,channel,status,query]);
 const clear=()=>{setFrom('');setTo('');setIds([]);setCategory('');setSubcategory('');setSize('');setChannel('');setStatus('');setQuery('');};
 return <form className="date-filters" onSubmit={e=>e.preventDefault()}>
  {showChannels&&<label>ค้นหาบิล ลูกค้า หรือ Tracking<input type="search" aria-label="ค้นหาบิล ลูกค้า หรือ Tracking" placeholder="เลขบิล ชื่อลูกค้า หรือเลข Tracking" maxLength={100} value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  <label>ตั้งแต่วันที่<input aria-label="ตั้งแต่วันที่" type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/>{from&&<small>{readableDate(from)}</small>}</label>
  <label>ถึงวันที่<input aria-label="ถึงวันที่" type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/>{to&&<small>{readableDate(to)}</small>}</label>
  {(showChannels||showChannelFilter)&&<label>ช่องทางการขาย<select aria-label="กรองช่องทางการขาย" value={channel} onChange={e=>setChannel(e.target.value)}><option value="">ทั้งหมด</option><option value="store">ขายหน้าร้าน</option><option value="online">ขายออนไลน์</option></select></label>}
  {showChannels&&<label>สถานะ<select aria-label="กรองสถานะ" value={status} onChange={e=>setStatus(e.target.value)}><option value="">ทั้งหมด</option><option value="pending_slip">รอสลิป</option><option value="has_slip">แนบสลิปแล้ว</option><option value="pending_shipping">รอจัดส่ง</option><option value="shipped">ส่งแล้ว</option><option value="awaiting_production">รอส่งใบผลิต</option><option value="production_printed">ส่งใบผลิตแล้ว</option><option value="voided">ยกเลิกแล้ว</option></select></label>}
  {products&&<label>หมวดสินค้า<select aria-label="กรองหมวดสินค้า" value={category} onChange={e=>{setCategory(e.target.value);setSubcategory('');setSize('');setIds([]);}}><option value="">ทุกหมวด</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label>}
  {products&&<label>ประเภทย่อย<select aria-label="กรองประเภทย่อย" value={subcategory} onChange={e=>{setSubcategory(e.target.value);setSize('');setIds([]);}}><option value="">ทุกประเภท</option>{subcategories.map(c=><option key={c} value={c}>{c}</option>)}</select></label>}
  {products&&<label>ขนาด / ไซส์<select aria-label="กรองขนาดสินค้า" value={size} onChange={e=>{setSize(e.target.value);setIds([]);}}><option value="">ทุกไซส์</option>{sizes.map(v=><option key={v} value={v}>{v}</option>)}</select></label>}
  {products&&<details className="product-filter" onToggle={e=>setProductOpen(e.currentTarget.open)}><summary>เลือกสินค้า ({ids.length||'ทั้งหมด'})</summary><div><input aria-label="ค้นหาสินค้าที่ต้องการกรอง" placeholder="ค้นหาสินค้า" value={search} onChange={e=>setSearch(e.target.value)}/><button type="button" onClick={()=>setIds([])}>เลือกทั้งหมด</button><small>เลือกได้สูงสุด 50 รายการ · แสดงบิลที่มีสินค้าอย่างน้อยหนึ่งรายการที่เลือก</small><div className="filter-options">{productOpen&&filtered.map(p=><label key={p.id}><input type="checkbox" checked={ids.includes(p.id)} disabled={!ids.includes(p.id)&&ids.length>=50} onChange={e=>setIds(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/>{p.barcode} · {p.name}{p.subcategory?' · '+p.subcategory:''}{p.size?' · '+p.size:''}</label>)}</div></div></details>}
  <span className="filter-auto-note" role="status">กรองข้อมูลอัตโนมัติเมื่อเปลี่ยนตัวเลือก</span>
  <button type="button" onClick={clear}>ล้างตัวกรอง</button>
 </form>;
}
