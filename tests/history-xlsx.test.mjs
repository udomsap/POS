import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {historyWorkbook} from '../lib/history-xlsx.ts';

test('both export modes are real XLSX, retain Thai text and numeric quantities without formulas',async()=>{
 for(const mode of ['sales','quantity']){
  const book=historyWorkbook(mode,[{id:'001',created:1,channel:'online',customer_name:'=HYPERLINK("test")',name:'หมอน',barcode:'00123',quantity:9,reward_quantity:1,bills:2,amount_unknown:1,method:'historical',items:[{id:'p1',name:'หมอน',qty:2,price:10000,line_total:20000,price_known:true}]}],{from:'2026-10-01',to:'2026-10-21',ids:[],channel:'online'});
  const bytes=await book.xlsx.writeBuffer();assert.equal(Buffer.from(bytes).subarray(0,2).toString(),'PK');const read=new ExcelJS.Workbook();await read.xlsx.load(bytes);const sheet=read.worksheets[0];assert.ok(sheet.autoFilter);assert.equal(read.worksheets.at(-1).name,'ตัวกรอง');
  if(mode==='sales'){assert.equal(sheet.rowCount,2);assert.equal(sheet.getCell('E2').value,'=HYPERLINK("test")');assert.equal(sheet.getCell('E2').type,ExcelJS.ValueType.String);assert.equal(sheet.getCell('K2').value,'ไม่ระบุ');assert.equal(sheet.getCell('F2').value,'หมอน × 2 ชิ้น');assert.equal(sheet.getCell('G2').value,200);assert.equal(sheet.getCell('P1').value,'เลข Tracking');assert.equal(read.getWorksheet('รายการสินค้า').getCell('K2').value,100);assert.equal(read.getWorksheet('รายการสินค้า').getCell('L2').value,200);}
  else{assert.equal(sheet.rowCount,2);assert.equal(read.getWorksheet('ตัวกรอง').getCell('B5').value,'ขายออนไลน์');assert.equal(sheet.getCell('B2').value,'00123');assert.equal(sheet.getCell('E2').value,9);assert.equal(sheet.getCell('E2').type,ExcelJS.ValueType.Number);}
 }
});

test('sales export includes item sales prices and uses current catalog costs for each line and bill',async()=>{
 const rows=[{id:'bill-1',created:1,channel:'online',total:50000,cost_total:14000,tracking:'TH123456789',method:'transfer',items:[
  {id:'p1',name:'Pillow',barcode:'00123',category:'Pillow',subcategory:'Normal',size:'20×20',qty:2,price:15000,line_total:null,price_known:true,current_cost:5000,cost:1234},
  {id:'p2',name:'Scarf',category:'Scarf',subcategory:'Seasonal',size:'Free',qty:1,price:20000,line_total:20000,price_known:true,current_cost:4000}
 ]}];
 const book=historyWorkbook('sales',rows,{ids:[]},[],new Date('2026-10-21T00:00:00Z'),true);
 const sheet=book.getWorksheet('ยอดขาย'),detail=book.getWorksheet('รายการสินค้า');
 assert.equal(sheet.getCell('F1').value,'รายการสินค้า');assert.equal(sheet.getCell('F2').value,'Pillow × 2 ชิ้น\nScarf × 1 ชิ้น');assert.equal(sheet.getCell('G2').value,500);assert.equal(sheet.getCell('K2').value,500);assert.equal(sheet.getCell('L1').value,'ต้นทุนรวมปัจจุบัน (บาท)');assert.equal(sheet.getCell('L2').value,140);assert.equal(sheet.getCell('L2').numFmt,'#,##0.00');
 assert.equal(detail.rowCount,3);assert.equal(detail.getCell('E2').value,'Pillow');assert.equal(detail.getCell('J2').value,2);assert.equal(detail.getCell('K2').value,150);assert.equal(detail.getCell('K2').numFmt,'#,##0.0000');assert.equal(detail.getCell('L2').value,300);assert.equal(detail.getCell('M2').value,50);assert.equal(detail.getCell('N2').value,100);assert.equal(detail.getCell('O2').value,'TH123456789');assert.equal(detail.getCell('E3').value,'Scarf');assert.equal(detail.getCell('N3').value,40);assert.ok(detail.autoFilter);
});

test('item filters constrain detail lines and unknown current costs remain unknown',()=>{
 const book=historyWorkbook('sales',[{id:'bill-1',created:1,channel:'store',total:50000,cost_total:null,items:[
  {id:'p1',name:'Pillow',qty:1,price:15000,price_known:true,current_cost:null},
  {id:'p2',name:'Scarf',qty:1,price:20000,price_known:true,current_cost:4000}
 ]}],{ids:['p1']},[],new Date(),true);
 const sale=book.getWorksheet('ยอดขาย'),detail=book.getWorksheet('รายการสินค้า');
 assert.equal(sale.getCell('F2').value,'Pillow × 1 ชิ้น');assert.equal(sale.getCell('G2').value,150);assert.equal(sale.getCell('L2').value,'ไม่ระบุ');assert.equal(detail.rowCount,2);assert.equal(detail.getCell('E2').value,'Pillow');assert.equal(detail.getCell('M2').value,'ไม่ระบุ');assert.equal(detail.getCell('N2').value,'ไม่ระบุ');
});

test('non-cost roles get item sales but no cost in either worksheet',()=>{
 const book=historyWorkbook('sales',[{id:'bill-1',created:1,channel:'online',total:50000,tracking:'TH123456789',method:'transfer',items:[{id:'p1',name:'Pillow',qty:1,price:20000,current_cost:5000}]}],{ids:[]});
 const sheet=book.getWorksheet('ยอดขาย'),detail=book.getWorksheet('รายการสินค้า');
 assert.equal(sheet.getCell('L1').value,'วิธีชำระ');assert.equal(sheet.getCell('P1').value,'เลข Tracking');assert.equal(detail.getCell('K1').value,'ราคาขายต่อชิ้น (บาท)');assert.equal(detail.getCell('L1').value,'ยอดขายรายการ (บาท)');assert.equal(detail.getCell('M1').value,'เลข Tracking');assert.equal(detail.getCell('K2').value,200);assert.ok(!detail.getRow(1).values.includes('ต้นทุนปัจจุบันต่อชิ้น (บาท)'));
});
