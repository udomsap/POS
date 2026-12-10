'use client';
import {Component,type ReactNode} from 'react';
export default class RecoveryBoundary extends Component<{children:ReactNode},{failed:boolean}>{state={failed:false};static getDerivedStateFromError(){return {failed:true};}render(){if(this.state.failed)return <section className="welcome" role="alert"><h1>โหลดส่วนนี้ไม่สำเร็จ</h1><p>อาจมีการอัปเดตเว็บหรือการเชื่อมต่อขัดข้อง</p><p>ตะกร้าและรายการรอยืนยันจะถูกกู้คืนจากเครื่องนี้</p><button className="primary" onClick={()=>window.location.reload()}>โหลดเวอร์ชันล่าสุด</button></section>;return this.props.children;}}
