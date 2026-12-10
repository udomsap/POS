export type Area=[string,string,string,string];
export type Address={line?:string;road?:string;subdistrict?:string;district?:string;province?:string;postalCode?:string};
export const areaKeys=['subdistrict','district','province','postalCode'] as const;
export function areaMatches(rows:Area[],address:Address){return rows.filter(row=>areaKeys.every((key,i)=>!address[key]||row[i].includes(address[key]!.trim())));}
export function selectArea(address:Address,row:Area):Address{return {...address,...Object.fromEntries(areaKeys.map((key,i)=>[key,row[i]]))};}
export function changeArea(rows:Area[],address:Address,key:string,value:string):Address{
 let next:Address={...address,[key]:value};
 if(key==='province')next={...next,district:'',subdistrict:'',postalCode:''};
 if(key==='district')next={...next,subdistrict:'',postalCode:''};
 if(key==='subdistrict')next={...next,postalCode:''};
 if(key==='postalCode')next={...next,province:'',district:'',subdistrict:''};
 const matches=areaMatches(rows,next),index=areaKeys.indexOf(key as any);
 const exact=matches.filter(r=>r[index]===value.trim());
 if(value.trim()&&exact.length&&(key!=='postalCode'||/^[0-9]{5}$/.test(value))){for(const [i,k] of areaKeys.entries()){const unique=[...new Set(exact.map(r=>r[i]))];if(k!==key&&unique.length===1)next[k]=unique[0];}}
 return next;
}
