'use client';
import {useEffect,useRef,useState,lazy,Suspense} from 'react';
import {Camera,ArrowRight} from 'lucide-react';
const CameraScanner=lazy(()=>import('./camera-scanner'));
export default function ScanInput({onScan,disabled}:{onScan:(code:string)=>void;disabled:boolean}){
 const [value,setValue]=useState(''),[camera,setCamera]=useState(false);const closeCamera=()=>setCamera(false);const burst=useRef({time:0,count:0});const input=useRef<HTMLInputElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),latest=useRef(onScan);latest.current=onScan;
 const submit=(code:string)=>{if(timer.current)clearTimeout(timer.current);timer.current=null;if(!code.trim())return;setValue('');burst.current={time:0,count:0};latest.current(code);input.current?.focus();};
 useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
 useEffect(()=>{if(disabled&&timer.current){clearTimeout(timer.current);timer.current=null;}},[disabled]);
 useEffect(()=>{if(disabled)setCamera(false);},[disabled]);
 return <><div className="barcode-entry"><label htmlFor="barcode-input">สแกนบาร์โค้ดสินค้า</label><div className="barcode-controls"><input id="barcode-input" ref={input} aria-label="สแกนบาร์โค้ดสินค้า" value={value} disabled={disabled} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="go" onChange={e=>{const code=e.target.value;setValue(code);if(timer.current)clearTimeout(timer.current);if(burst.current.count>=3)timer.current=setTimeout(()=>submit(code),120);}} onKeyDown={e=>{if(e.key.length===1){const now=performance.now();burst.current={time:now,count:now-burst.current.time<80?burst.current.count+1:1};}if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();submit(e.currentTarget.value);}}}/><button type="button" disabled={disabled||!value.trim()} aria-label="เพิ่มสินค้าจากรหัส" onClick={()=>submit(value)}><ArrowRight size={20}/></button><button type="button" disabled={disabled} className="camera-launch" onClick={()=>setCamera(true)} aria-label="สแกนบาร์โค้ดด้วยกล้อง"><Camera size={20}/></button></div></div>{camera&&<Suspense fallback={<div className="camera-backdrop"><section className="camera-dialog"><p role="status">กำลังโหลดเครื่องสแกน…</p><button onClick={closeCamera}>ยกเลิก</button></section></div>}><CameraScanner onScan={code=>latest.current(code)} onClose={closeCamera}/></Suspense>}</>;
}
