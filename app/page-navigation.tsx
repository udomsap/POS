'use client';

type Props={page:number;totalPages:number;onPage:(page:number)=>void;label:string;className?:string};

export default function PageNavigation({page,totalPages,onPage,label,className=''}:Props){
 const pageStart=Math.max(0,Math.min(page-2,totalPages-5));
 const pages=Array.from({length:Math.min(5,totalPages)},(_,index)=>pageStart+index);
 const lastPage=Math.max(0,totalPages-1);
 const go=(next:number)=>onPage(Math.max(0,Math.min(next,lastPage)));
 return <div className={'pagination page-navigation '+className} role="navigation" aria-label={label}>
  <button className="page-jump" disabled={!totalPages||page===0} onClick={()=>go(0)}>หน้าแรก</button>
  <button className="page-jump" disabled={!page} onClick={()=>go(page-1)}>ก่อนหน้า</button>
  {pages.map(number=><button key={number} className={'page-number'+(number===page?' page-current':'')} aria-label={'ไปหน้าที่ '+(number+1)} aria-current={number===page?'page':undefined} onClick={()=>go(number)}>{number+1}</button>)}
  <span className="page-count">หน้า {totalPages?page+1:0} / {totalPages}</span>
  <button className="page-jump" disabled={!totalPages||page>=lastPage} onClick={()=>go(page+1)}>ถัดไป</button>
  <button className="page-jump" disabled={!totalPages||page>=lastPage} onClick={()=>go(lastPage)}>หน้าสุดท้าย</button>
 </div>;
}
