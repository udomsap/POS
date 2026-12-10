'use client';
import {useId,useState,type InputHTMLAttributes} from 'react';
import {Eye,EyeOff} from 'lucide-react';
export default function PasswordInput({visibilityLabel='รหัสผ่านที่กรอก',...props}:InputHTMLAttributes<HTMLInputElement>&{visibilityLabel?:string}){
 const [shown,setShown]=useState(false),id=useId();return <div className="password-input"><input {...props} id={props.id||id} type={shown?'text':'password'}/><button type="button" className="password-visibility" aria-label={(shown?'ซ่อน':'แสดง')+visibilityLabel} aria-controls={props.id||id} aria-pressed={shown} onClick={()=>setShown(v=>!v)}>{shown?<EyeOff size={18} aria-hidden="true"/>:<Eye size={18} aria-hidden="true"/>}</button></div>;
}
