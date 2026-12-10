import ExcelJS from 'exceljs';

const statuses:Record<string,string>={pending_slip:'รอสลิป',has_slip:'แนบสลิปแล้ว',pending_shipping:'รอจัดส่ง',shipped:'ส่งแล้ว',awaiting_production:'รอส่งใบผลิต',production_printed:'พิมพ์ใบผลิตแล้ว',voided:'ยกเลิกแล้ว'};
const methods:Record<string,string>={cash:'เงินสด',transfer:'โอน / พร้อมเพย์',card:'บัตร',historical:'ไม่ระบุ (ย้อนหลัง)'};
const date=(value:number)=>new Date(value).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'});
const saleItems=(value:any):any[]=>{try{const items=Array.isArray(value)?value:JSON.parse(value||'[]');return Array.isArray(items)?items:[];}catch{return [];}};
const matchingItems=(items:any[],filters:any)=>items.filter(item=>
 (!filters.ids?.length||filters.ids.includes(item.id))&&
 (!filters.category||item.category===filters.category)&&
 (!filters.subcategory||item.subcategory===filters.subcategory)&&
 (!filters.size||item.size===filters.size)
);
const itemLineTotal=(item:any):number|null=>{if(item.price_known===false)return null;if(Number.isSafeInteger(item.line_total)&&item.line_total>=0)return item.line_total;if(Number.isFinite(item.price)&&item.price>=0&&Number.isSafeInteger(item.qty)&&item.qty>=0){const total=item.price*item.qty;return Number.isSafeInteger(total)?total:null;}return null;};
const sumItemSales=(items:any[]):number|null=>{if(!items.length)return null;let total=0;for(const item of items){const line=itemLineTotal(item);if(line===null||!Number.isSafeInteger(total+line))return null;total+=line;}return total;};
const itemSummary=(items:any[])=>items.length?items.map(item=>`${item.name||'ไม่ระบุสินค้า'} × ${Number.isSafeInteger(item.qty)?item.qty:'ไม่ระบุ'} ชิ้น`).join('\n'):'ไม่ระบุสินค้า';
const unitPrice=(item:any)=>item.price_known===false||!Number.isFinite(item.price)||item.price<0?'ไม่ระบุ':item.price/100;
const lineSales=(item:any)=>{const total=itemLineTotal(item);return total===null?'ไม่ระบุ':total/100;};
const itemCost=(item:any)=>Number.isSafeInteger(item.current_cost)&&item.current_cost>=0?item.current_cost:null;

export function historyWorkbook(mode:string,rows:any[],filters:any,products:any[]=[],now=new Date(),showCosts=false){
 const book=new ExcelJS.Workbook();book.creator='Wannabun';book.created=now;
 const quantity=mode==='quantity',sheet=book.addWorksheet(quantity?'จำนวนขาย':'ยอดขาย',{views:[{state:'frozen',ySplit:1}]});
 const headers=quantity?['สินค้า','รหัสสินค้า','ประเภทย่อย','ขนาด / ไซส์','ขายปกติ (ชิ้น)','ของรางวัล (ชิ้น)','จำนวนบิล']:['บิล','วันเวลา (ไทย)','ช่องทาง','พนักงาน','ลูกค้า','รายการสินค้า','ยอดขายสินค้าก่อนส่วนลด (บาท)','ส่วนลด (บาท)','โปรโมชั่น','แต้มได้','แต้มใช้','ยอดขายสุทธิ (บาท)',...(showCosts?['ต้นทุนรวมปัจจุบัน (บาท)']:[]),'วิธีชำระ','สถานะบิล','สถานะการชำระ','การจัดส่ง','เลข Tracking','เหตุผลยกเลิก','รุ่นแก้ไขบิล','ยอดรับชำระเดิม (บาท)','ต้องเก็บเพิ่ม (บาท)','ต้องคืนเงิน (บาท)'];
 sheet.addRow(headers);
 const details:any[]=[];
 for(const r of rows){
  if(quantity){sheet.addRow([r.name,r.barcode||'',r.subcategory||'',r.size||'',Number(r.quantity),Number(r.reward_quantity),Number(r.bills)]);continue;}
  const items=matchingItems(saleItems(r.items),filters),itemRevenue=sumItemSales(items),summary=itemSummary(items);
  const row=sheet.addRow([r.bill_no||r.id,date(r.created),r.channel==='online'?'ขายออนไลน์':'ขายหน้าร้าน',r.cashier,r.customer_name||'',summary,itemRevenue===null?'ไม่ระบุ':itemRevenue/100,r.import_source||r.amount_unknown?'ไม่ระบุ':(Number.isSafeInteger(r.discount)?r.discount:0)/100,r.promotion_name||'',r.points_earned||0,r.points_spent||0,r.amount_unknown?'ไม่ระบุ':r.total/100,...(showCosts?[r.cost_total==null?'ไม่ระบุ':r.cost_total/100]:[]),methods[r.method]||r.method||'ไม่ระบุ',r.voided?'ยกเลิกแล้ว':'สำเร็จ',r.import_source?'นำเข้าย้อนหลัง':r.has_slip?'แนบสลิปแล้ว':'รอสลิป',r.channel!=='online'?'—':r.import_source?(r.tracking?'มี Tracking':'ไม่ระบุ Tracking'):r.shipped_at?'ส่งแล้ว':'รอจัดส่ง',r.tracking||'',r.void_reason||'',r.order_revision||0,r.order_revision?(Number.isSafeInteger(r.paid_amount)?r.paid_amount/100:'ไม่ระบุ'):'—',r.order_revision&&Number.isSafeInteger(r.paid_amount)?Math.max(0,r.total-r.paid_amount)/100:'—',r.order_revision&&Number.isSafeInteger(r.paid_amount)?Math.max(0,r.paid_amount-r.total)/100:'—']);
  row.height=Math.min(360,Math.max(26,items.length*32));
  for(const item of items){const currentCost=showCosts?itemCost(item):null;details.push([r.bill_no||r.id,date(r.created),r.channel==='online'?'ขายออนไลน์':'ขายหน้าร้าน',r.customer_name||'',item.name||'ไม่ระบุสินค้า',item.barcode||'',item.category||'',item.subcategory||'',item.size||'',Number.isSafeInteger(item.qty)?item.qty:'ไม่ระบุ',unitPrice(item),lineSales(item),...(showCosts?[currentCost===null?'ไม่ระบุ':currentCost/100,currentCost===null||!Number.isSafeInteger(item.qty)?'ไม่ระบุ':currentCost*item.qty/100]:[]),r.channel==='online'?(r.tracking||''):'—',item.reward?'ของรางวัล':'ขายปกติ']);}
 }
 if(!quantity){
  const detailHeaders=['บิล','วันเวลา (ไทย)','ช่องทาง','ลูกค้า','สินค้า','รหัสสินค้า','หมวดสินค้า','ประเภทย่อย','ขนาด / ไซส์','จำนวน (ชิ้น)','ราคาขายต่อชิ้น (บาท)','ยอดขายรายการ (บาท)',...(showCosts?['ต้นทุนปัจจุบันต่อชิ้น (บาท)','ต้นทุนปัจจุบันรายการ (บาท)']:[]),'เลข Tracking','ประเภทรายการ'];
  const detailSheet=book.addWorksheet('รายการสินค้า',{views:[{state:'frozen',ySplit:1}]});detailSheet.addRow(detailHeaders);for(const row of details)detailSheet.addRow(row);
  const detailWidths:Record<string,number>={'บิล':30,'วันเวลา (ไทย)':22,'ช่องทาง':16,'ลูกค้า':26,'สินค้า':38,'รหัสสินค้า':20,'หมวดสินค้า':20,'ประเภทย่อย':22,'ขนาด / ไซส์':18,'จำนวน (ชิ้น)':16,'ราคาขายต่อชิ้น (บาท)':24,'ยอดขายรายการ (บาท)':22,'ต้นทุนปัจจุบันต่อชิ้น (บาท)':28,'ต้นทุนปัจจุบันรายการ (บาท)':28,'เลข Tracking':24,'ประเภทรายการ':16};
  detailSheet.columns=detailHeaders.map(header=>({width:detailWidths[header]||20}));detailSheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,detailSheet.rowCount),column:detailHeaders.length}};
  for(const header of ['ราคาขายต่อชิ้น (บาท)','ต้นทุนปัจจุบันต่อชิ้น (บาท)']){const index=detailHeaders.indexOf(header);if(index>=0)detailSheet.getColumn(index+1).numFmt='#,##0.0000';}
  for(const header of ['ยอดขายรายการ (บาท)','ต้นทุนปัจจุบันรายการ (บาท)']){const index=detailHeaders.indexOf(header);if(index>=0)detailSheet.getColumn(index+1).numFmt='#,##0.00';}
 }
 const mainWidths:Record<string,number>={'บิล':30,'วันเวลา (ไทย)':22,'ช่องทาง':16,'พนักงาน':22,'ลูกค้า':26,'รายการสินค้า':44,'ยอดขายสินค้าก่อนส่วนลด (บาท)':30,'ส่วนลด (บาท)':20,'โปรโมชั่น':24,'แต้มได้':14,'แต้มใช้':14,'ยอดขายสุทธิ (บาท)':20,'ต้นทุนรวมปัจจุบัน (บาท)':28,'วิธีชำระ':22,'สถานะบิล':18,'สถานะการชำระ':22,'การจัดส่ง':22,'เลข Tracking':24,'เหตุผลยกเลิก':30,'สินค้า':38,'รหัสสินค้า':22,'ประเภทย่อย':22,'ขนาด / ไซส์':18,'ขายปกติ (ชิ้น)':20,'ของรางวัล (ชิ้น)':20,'จำนวนบิล':18};
 sheet.columns=headers.map(header=>({width:mainWidths[header]||20}));sheet.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,sheet.rowCount),column:headers.length}};
 for(const header of ['ยอดขายสินค้าก่อนส่วนลด (บาท)','ส่วนลด (บาท)','ยอดขายสุทธิ (บาท)','ต้นทุนรวมปัจจุบัน (บาท)']){const index=headers.indexOf(header);if(index>=0)sheet.getColumn(index+1).numFmt='#,##0.00';}
 const info=book.addWorksheet('ตัวกรอง');info.columns=[{width:30},{width:105}];info.addRows([['ตัวกรอง','ค่าที่ใช้ส่งออก'],['มุมมอง',quantity?'จำนวนขาย':'ยอดขาย'],['ตั้งแต่วันที่',filters.from||'ไม่จำกัด'],['ถึงวันที่',filters.to||'ไม่จำกัด'],['ช่องทาง',filters.channel==='online'?'ขายออนไลน์':filters.channel==='store'?'ขายหน้าร้าน':'ทั้งหมด'],['สถานะ',statuses[filters.status]||'ทั้งหมด'],['หมวดสินค้า',filters.category||'ทั้งหมด'],['ประเภทย่อย',filters.subcategory||'ทั้งหมด'],['ขนาด / ไซส์',filters.size||'ทั้งหมด'],['สินค้า',filters.ids?.length?filters.ids.map((id:string)=>{const p=products.find(p=>p.id===id);return p?[p.barcode,p.name].filter(Boolean).join(' · '):id;}).join('\n'):'ทั้งหมด'],['จำนวนแถวข้อมูล',rows.length],['สร้างไฟล์เมื่อ (ไทย)',date(now.getTime())],['วิธีอ่านไฟล์',quantity?'ชีต จำนวนขาย สรุปจำนวนชิ้นแยกตามสินค้า':'ชีต ยอดขาย แสดงหนึ่งแถวต่อบิล; ชีต รายการสินค้า แสดงสินค้าทีละบรรทัดพร้อมราคาขายต่อชิ้นและยอดขายรายการก่อนส่วนลด'],['ต้นทุน',showCosts?'อ้างอิงต้นทุนปัจจุบันจากสินค้าและสต็อก ณ เวลาส่งออก; ไม่พบสินค้าในสต็อกหรือไม่มีต้นทุนจะแสดง ไม่ระบุ':'แสดงเฉพาะ Owner/Admin'],['การใช้ตัวกรอง',quantity?'สรุปเฉพาะสินค้าที่ตรงตัวกรอง':'รายการสินค้าและยอดขายสินค้าก่อนส่วนลดแสดงเฉพาะบรรทัดที่ตรงตัวกรอง; ส่วนลด ยอดขายสุทธิ และต้นทุนรวมปัจจุบันในชีตยอดขายเป็นยอดทั้งบิล'],['คำค้น',filters.query||'ทั้งหมด'],['หมายเหตุ',quantity?'นับเฉพาะบิลที่ไม่ถูกยกเลิก; แยกของรางวัลออกจากขายปกติ':'ราคาขายต่อชิ้นและยอดขายรายการเป็นราคาก่อนเฉลี่ยส่วนลดระดับบิล; บิลนำเข้าย้อนหลังแสดงส่วนลดเป็น ไม่ระบุ; ต้นทุนเป็นข้อมูลปัจจุบันจากสินค้าและสต็อก ไม่ใช่ต้นทุนย้อนหลัง ณ วันที่ขาย; ไม่ระบุหมายถึงข้อมูลต้นทุนหรือราคาจากบรรทัดสินค้าไม่ครบ']]);
 for(const ws of [sheet,...(!quantity? [book.getWorksheet('รายการสินค้า')!]:[]),info]){ws.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}};ws.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF674B40'}};ws.getRow(1).height=28;ws.eachRow(row=>{row.alignment={vertical:'top',wrapText:true};});}
 return book;
}
export async function downloadHistoryWorkbook(mode:string,rows:any[],filters:any,products:any[]=[],showCosts=false){
 const now=new Date(),book=historyWorkbook(mode,rows,filters,products,now,showCosts),bytes=await book.xlsx.writeBuffer();
 const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=document.createElement('a');a.href=url;a.download='Wannabun-'+(mode==='quantity'?'quantity':'sales')+'-'+now.toLocaleDateString('en-CA',{timeZone:'Asia/Bangkok'})+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
