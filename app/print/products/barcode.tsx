import JsBarcode from 'jsbarcode';
export default function Barcode({value}:{value:string}){
 try{const encoded:any={};JsBarcode(encoded,value,{format:'CODE128',displayValue:false,width:1,height:38,margin:0});const bits=encoded.encodings.map((e:any)=>e.data).join('');const bars:string[]=[];for(let i=0;i<bits.length;){if(bits[i]==='1'){let j=i+1;while(bits[j]==='1')j++;bars.push(`M${i+10} 2h${j-i}v38h-${j-i}z`);i=j;}else i++;}
 return <div className="print-barcode"><svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label={'บาร์โค้ด '+value} viewBox={`0 0 ${bits.length+20} 42`} width={bits.length+20} height={42}><rect width={bits.length+20} height={42} fill="white"/><path fill="black" d={bars.join('')}/></svg><span>{value}</span></div>;
 }catch{return <div className="print-barcode"><span>{value}</span><small>ไม่สามารถสร้างบาร์โค้ด CODE128 สำหรับรหัสนี้</small></div>;}
}
