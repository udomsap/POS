'use client';
import {useState} from 'react';
import {isAdministrator} from '@/lib/permissions';
import PasswordInput from './password-input';

export default function AccountSettings({user,busy,onSave}:{user:{role:string;roleName?:string;username:string};busy:boolean;onSave:(body:any)=>void}){
 const owner=isAdministrator(user);const [error,setError]=useState('');
 return <><span className="eyebrow">WANNABUN ACCOUNT</span><h2>{owner?'ตั้งค่าบัญชีของฉัน':'เปลี่ยนรหัสผ่านของฉัน'}</h2>
 <p>{owner?'เปลี่ยน Username หรือรหัสผ่านของคุณ โดยยืนยันด้วยรหัสผ่านเดิม':'ยืนยันรหัสผ่านเดิมเพื่อเปลี่ยนรหัสผ่าน'}</p>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);setError('');if(f.get('password')!==f.get('confirm')){setError('รหัสผ่านยืนยันไม่ตรงกัน');return;}onSave({action:owner?'change-own-account':'change-password',...(owner?{username:f.get('username')}:{}),oldPassword:f.get('old'),password:f.get('password')});}}>
 {owner&&<label>Username<input name="username" defaultValue={user.username} minLength={3} maxLength={32} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,31}" required autoComplete="username" autoCapitalize="none" spellCheck={false}/><small>3–32 ตัวอักษร ใช้ a–z, 0–9, จุด, ขีด หรือขีดล่าง</small></label>}
 <label>รหัสผ่านเดิม<PasswordInput name="old" visibilityLabel="รหัสผ่านเดิมที่กรอก" minLength={8} maxLength={128} required autoComplete="current-password"/></label>
 <label>รหัสผ่านใหม่<PasswordInput name="password" visibilityLabel="รหัสผ่านใหม่ที่กรอก" minLength={8} maxLength={128} required={!owner} autoComplete="new-password"/>{owner&&<small>เว้นว่างเพื่อใช้รหัสผ่านเดิม · รหัสใหม่อย่างน้อย 8 ตัวอักษร</small>}</label>
 <label>ยืนยันรหัสผ่านใหม่<PasswordInput name="confirm" visibilityLabel="รหัสผ่านยืนยันที่กรอก" minLength={8} maxLength={128} required={!owner} autoComplete="new-password"/></label>
 {error&&<p className="alert" role="alert">{error}</p>}
 <small>เมื่อบันทึกสำเร็จ บัญชีนี้จะออกจากระบบเครื่องอื่น</small>
 <button className="primary" disabled={busy}>{busy?'กำลังบันทึก…':owner?'บันทึกบัญชีของฉัน':'บันทึกรหัสผ่าน'}</button>
 </form></>;
}
