import type { Metadata,Viewport } from 'next';
import './globals.css';
export const metadata:Metadata={icons:{icon:'/brand/wannabun-icon-transparent.png'},title:'Wannabun • POS',description:'ระบบขายหน้าร้าน Wannabun สินค้า สต็อก และทีมในที่เดียว'};
export const viewport:Viewport={width:'device-width',initialScale:1,viewportFit:'cover'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="th"><body>{children}</body></html>;}
