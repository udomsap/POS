'use client';
import {useEffect,useRef,useState} from 'react';
import {Camera,ImagePlus,X,RotateCcw} from 'lucide-react';
import {BrowserMultiFormatOneDReader} from '@zxing/browser/esm/readers/BrowserMultiFormatOneDReader';
import BarcodeFormat from '@zxing/library/esm/core/BarcodeFormat';
import DecodeHintType from '@zxing/library/esm/core/DecodeHintType';
import {acceptCameraCode} from '@/lib/scanner';

export default function CameraScanner({onScan,onClose}:{onScan:(code:string)=>void;onClose:()=>void}){
 const video=useRef<HTMLVideoElement>(null),dialog=useRef<HTMLElement>(null),stream=useRef<MediaStream|null>(null),controls=useRef<{stop:()=>void}|null>(null),generation=useRef(0),last=useRef({code:'',seen:0});
 const latest=useRef(onScan);latest.current=onScan;
 const [status,setStatus]=useState(''),[error,setError]=useState(''),[active,setActive]=useState(false),[loading,setLoading]=useState(false);
 const makeReader=()=>{const reader=new BrowserMultiFormatOneDReader(new Map([[DecodeHintType.POSSIBLE_FORMATS,[BarcodeFormat.CODE_128,BarcodeFormat.EAN_13,BarcodeFormat.EAN_8,BarcodeFormat.CODE_39,BarcodeFormat.ITF,BarcodeFormat.UPC_A,BarcodeFormat.UPC_E]]]),{delayBetweenScanAttempts:180,delayBetweenScanSuccess:300,tryPlayVideoTimeout:5000});return reader;};
 const stop=()=>{generation.current++;controls.current?.stop();controls.current=null;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;if(video.current)video.current.srcObject=null;setActive(false);setLoading(false);};
 const accept=(code:string,force=false)=>{if(!acceptCameraCode(last.current,code,Date.now(),force))return;setStatus('อ่านรหัส '+code);latest.current(code);};
 async function start(){stop();const run=++generation.current;setError('');setStatus('กำลังเปิดกล้อง…');setLoading(true);const openingTimeout=setTimeout(()=>{if(run===generation.current){stop();setStatus('');setError('ยังเปิดกล้องไม่ได้ ตรวจสิทธิ์กล้อง หรือเลือกอ่านจากรูปแทน');}},12000);try{
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('unsupported');
  const media=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
  if(run!==generation.current){media.getTracks().forEach(t=>t.stop());return;}stream.current=media;
  const control=await makeReader().decodeFromStream(media,video.current!,result=>{if(run===generation.current&&result)accept(result.getText());});
  if(run!==generation.current){control.stop();media.getTracks().forEach(t=>t.stop());return;}controls.current=control;setActive(true);setLoading(false);setStatus('วางบาร์โค้ดให้ครบภายในภาพ');
 }catch(e:any){if(run!==generation.current)return;stop();setStatus('');setError(e.name==='NotAllowedError'?'ยังไม่ได้อนุญาตกล้อง เปิดสิทธิ์กล้องในเบราว์เซอร์แล้วลองอีกครั้ง':e.name==='NotFoundError'?'ไม่พบกล้อง ใช้รูปบาร์โค้ดหรือกรอกรหัสแทนได้':'เปิดกล้องไม่สำเร็จ ลองใหม่ หรืออ่านจากรูปบาร์โค้ด');}finally{clearTimeout(openingTimeout);}}
 async function readFile(file:File){stop();const run=++generation.current;setError('');setLoading(true);const url=URL.createObjectURL(file);try{if(file.size>15*1024*1024)throw new Error();const result=await makeReader().decodeFromImageUrl(url);if(run===generation.current)accept(result.getText(),true);}catch{if(run===generation.current)setError('อ่านบาร์โค้ดไม่ได้ ใช้ภาพชัดเจนที่เห็นแท่งบาร์โค้ดครบทั้งสองข้าง');}finally{URL.revokeObjectURL(url);if(run===generation.current)setLoading(false);}}
 useEffect(()=>{const previous=document.activeElement as HTMLElement;const overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();
  const keys=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}if(e.key==='Tab'){const nodes=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),[tabindex="0"]');if(!nodes?.length)return;const first=nodes[0],end=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();end.focus();}else if(!e.shiftKey&&document.activeElement===end){e.preventDefault();first.focus();}}};
  const hidden=()=>{if(document.hidden){stop();setStatus('กล้องหยุดพัก กดเปิดกล้องเพื่อสแกนต่อ');}};document.addEventListener('keydown',keys);document.addEventListener('visibilitychange',hidden);start();
  return()=>{stop();document.body.style.overflow=overflow;document.removeEventListener('keydown',keys);document.removeEventListener('visibilitychange',hidden);previous?.focus();};
 },[]);
 return <div className="camera-backdrop"><section className="camera-dialog" role="dialog" aria-modal="true" aria-labelledby="camera-title" tabIndex={-1} ref={dialog}>
  <header><div><span className="eyebrow">WANNABUN SCAN</span><h2 id="camera-title">สแกนด้วยกล้อง</h2></div><button className="icon-button" aria-label="ปิดกล้อง" onClick={onClose}><X/></button></header>
  <div className="camera-preview"><video ref={video} muted playsInline autoPlay aria-label="ภาพจากกล้องสำหรับสแกนบาร์โค้ด"/><div className="scan-guide" aria-hidden="true"/></div>
  <p role="status" className="camera-status">{loading?'กำลังเตรียมการสแกน…':status}</p>{error&&<p role="alert" className="alert">{error}</p>}
  <p className="camera-help">นำบาร์โค้ดออกจากภาพก่อนสแกนชิ้นเดิมซ้ำ ภาพกล้องประมวลผลบนเครื่องของคุณ</p>
  <div className="camera-actions">{active?<><button onClick={()=>{last.current={code:'',seen:0};setStatus('พร้อมสแกนชิ้นถัดไป');}}><RotateCcw size={18}/>สแกนชิ้นถัดไป</button><button onClick={stop}>พักกล้อง</button></>:<button className="primary" disabled={loading} onClick={start}><Camera size={18}/>เปิดกล้อง</button>}
  <label className="button image-scan"><ImagePlus size={18}/>อ่านจากรูป<input aria-label="เลือกรูปบาร์โค้ด" type="file" accept="image/*" onChange={e=>{const file=e.target.files?.[0];e.currentTarget.value='';if(file)readFile(file);}}/></label></div>
  <button className="primary camera-done" onClick={onClose}>เสร็จแล้ว / กลับไปขาย</button>
 </section></div>;
}
