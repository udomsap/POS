// Validate containers before storing bytes. The browser additionally decodes selected images.
export function imageType(b:Uint8Array){
 const bad=()=>{throw new Error('ไฟล์ภาพเสียหรือไม่สมบูรณ์ กรุณาเลือกภาพใหม่');};
 if(b.length<12||b.length>5*1024*1024)bad();
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),text=(p:number,n:number)=>new TextDecoder().decode(b.slice(p,p+n));
 const dimensions=(w:number,h:number)=>{if(!w||!h||w>12000||h>12000||w*h>40_000_000)bad();};
 if(text(0,8)==='\x89PNG\r\n\x1a\n'||(b[0]===137&&text(1,7)==='PNG\r\n\x1a\n')){
  let p=8,header=false,data=false,end=false;
  while(p+12<=b.length){const n=v.getUint32(p),type=text(p+4,4);if(n>b.length-p-12)bad();let crc=0xffffffff;for(let i=p+4;i<p+8+n;i++){crc^=b[i];for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}if(((crc^0xffffffff)>>>0)!==v.getUint32(p+8+n))bad();
   if(!header){if(type!=='IHDR'||n!==13)bad();dimensions(v.getUint32(p+8),v.getUint32(p+12));header=true;}
   if(type==='IDAT'&&n)data=true;if(type==='IEND'){if(n!==0||!data)bad();end=true;p+=12;break;}p+=n+12;
  }if(!header||!data||!end||p!==b.length)bad();return 'png';
 }
 if(b[0]===255&&b[1]===216){let p=2,frame=false,scan=false,end=false;while(p<b.length){if(b[p++]!==255)bad();while(b[p]===255)p++;const marker=b[p++];if(marker===0xd9){end=true;break;}if(marker===0||marker===0xd8)bad();if(marker===1||(marker>=0xd0&&marker<=0xd7))continue;if(p+2>b.length)bad();const n=v.getUint16(p);if(n<2||p+n>b.length)bad();if([0xc0,0xc1,0xc2].includes(marker)){if(n<8)bad();dimensions(v.getUint16(p+5),v.getUint16(p+3));frame=true;}p+=n;if(marker===0xda){scan=true;while(p<b.length){if(b[p]===255&&b[p+1]!==0&&!(b[p+1]>=0xd0&&b[p+1]<=0xd7))break;p+=b[p]===255?2:1;}}}if(!frame||!scan||!end)bad();return 'jpg';}
 if(text(0,4)==='RIFF'&&text(8,4)==='WEBP'){if(v.getUint32(4,true)+8!==b.length)bad();let p=12,frame=false;while(p+8<=b.length){const type=text(p,4),n=v.getUint32(p+4,true);if(n>b.length-p-8)bad();const start=p+8;if(type==='VP8 '){if(n<10||b[start+3]!==157||b[start+4]!==1||b[start+5]!==42)bad();dimensions(v.getUint16(start+6,true)&0x3fff,v.getUint16(start+8,true)&0x3fff);frame=true;}if(type==='VP8L'){if(n<5||b[start]!==47)bad();const x=v.getUint32(start+1,true);dimensions((x&0x3fff)+1,((x>>>14)&0x3fff)+1);frame=true;}if(type==='ANMF'){if(n<24)bad();frame=true;}p+=8+n+(n%2);}if(!frame||p!==b.length)bad();return 'webp';}bad();return '';
}
