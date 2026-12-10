import {current,db,requirePermission,json,errorResponse,fail} from '@/lib/server';
import {can} from '@/lib/permissions';
export const dynamic='force-dynamic';
const DAY=86400000;
export async function GET(req:Request){try{
 const user=await current();requirePermission(user,'reports.view');
 const query=new URL(req.url).searchParams,today=new Date(Date.now()+25200000).toISOString().slice(0,10);
 const from=query.get('from')||today,to=query.get('to')||today,channel=query.get('channel')||'';
 const parse=(date:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail('วันที่ไม่ถูกต้อง');return Date.parse(date+'T00:00:00+07:00');};
 const start=parse(from),end=parse(to)+DAY;if(start>=end||end-start>366*DAY)fail('เลือกช่วงวันที่ไม่เกิน 366 วัน และเรียงจากเก่าไปใหม่');if(!['','store','online'].includes(channel))fail('ช่องทางไม่ถูกต้อง');
 const span=end-start,previousStart=start-span,channelSQL=channel?' AND sales.channel=?':'',channelParams=channel?[channel]:[];
 const aggregate="SELECT COUNT(*) matched_bills,COALESCE(SUM(CASE WHEN voided=0 THEN 1 ELSE 0 END),0) bills,COALESCE(SUM(CASE WHEN voided=1 THEN 1 ELSE 0 END),0) cancelled,COALESCE(SUM(CASE WHEN voided=0 AND amount_unknown=0 THEN total ELSE 0 END),0) revenue,COALESCE(SUM(CASE WHEN voided=0 AND amount_unknown=0 THEN 1 ELSE 0 END),0) known_bills,COALESCE(SUM(CASE WHEN voided=0 THEN discount ELSE 0 END),0) discounts,COALESCE(SUM(CASE WHEN voided=0 AND amount_unknown=1 THEN 1 ELSE 0 END),0) unknown_bills,COALESCE(SUM(CASE WHEN voided=0 THEN (SELECT COALESCE(SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER)),0) FROM json_each(sales.items) item WHERE COALESCE(json_extract(item.value,'$.reward'),0)=0) ELSE 0 END),0) quantity FROM sales WHERE archived=0 AND created>=? AND created<?"+channelSQL;
 const statements:Record<string,D1PreparedStatement>={
  totals:db().prepare(aggregate).bind(start,end,...channelParams),
  previous:db().prepare('SELECT COALESCE(SUM(total),0) revenue FROM sales WHERE archived=0 AND voided=0 AND amount_unknown=0 AND created>=? AND created<?'+channelSQL).bind(previousStart,start,...channelParams),
  topProducts:db().prepare("SELECT json_extract(item.value,'$.id') id,COALESCE(p.name,MAX(json_extract(item.value,'$.name')),'สินค้าไม่ระบุชื่อ') name,COALESCE(p.barcode,MAX(json_extract(item.value,'$.barcode')),'') barcode,SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER)) quantity FROM sales JOIN json_each(sales.items) item LEFT JOIN products p ON p.id=json_extract(item.value,'$.id') WHERE sales.archived=0 AND sales.voided=0 AND sales.created>=? AND sales.created<? AND COALESCE(json_extract(item.value,'$.reward'),0)=0"+channelSQL+" GROUP BY json_extract(item.value,'$.id'),p.name,p.barcode HAVING SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER))>0 ORDER BY quantity DESC,name,id LIMIT 5").bind(start,end,...channelParams),
 };
 if(can(user,'products.view')){
  statements.stockTotals=db().prepare('SELECT COUNT(*) active_products,COALESCE(SUM(CASE WHEN stock=0 THEN 1 ELSE 0 END),0) out_of_stock,COALESCE(SUM(CASE WHEN stock>0 AND stock<=min THEN 1 ELSE 0 END),0) low_stock FROM products WHERE active=1');
  statements.lowStock=db().prepare('SELECT id,name,barcode,stock,min AS threshold FROM products WHERE active=1 AND stock<=min ORDER BY stock,min DESC,name,id LIMIT 5');
 }
 if(can(user,'sales.view'))statements.pending=db().prepare("SELECT COALESCE(SUM(CASE WHEN COALESCE(slip,'')='' THEN 1 ELSE 0 END),0) pending_slip,COALESCE(SUM(CASE WHEN channel='online' AND production_printed_at IS NULL THEN 1 ELSE 0 END),0) awaiting_production,COALESCE(SUM(CASE WHEN channel='online' AND shipped_at IS NULL THEN 1 ELSE 0 END),0) pending_shipping FROM sales WHERE archived=0 AND voided=0 AND import_source='' AND created>=? AND created<?"+channelSQL).bind(start,end,...channelParams);
 const results=await db().batch(Object.values(statements)),rows=Object.fromEntries(Object.keys(statements).map((key,i)=>[key,results[i].results])) as Record<string,any[]>;
 const totals=rows.totals[0],previous=rows.previous[0];
 return json({generatedAt:Date.now(),range:{from,to,channel,days:span/DAY,previousFrom:new Date(previousStart+25200000).toISOString().slice(0,10),previousTo:new Date(start-DAY+25200000).toISOString().slice(0,10)},totals:{...totals,average:totals.known_bills?Math.round(totals.revenue/totals.known_bills):null},previous,changePercent:previous.revenue>0?Math.round((totals.revenue-previous.revenue)/previous.revenue*1000)/10:null,topProducts:rows.topProducts,stock:rows.stockTotals?.[0]||null,lowStock:rows.lowStock||[],pending:rows.pending?.[0]||null,source:'database',mode:'automatic',currency:'THB',moneyUnit:'satang'});
}catch(e){return errorResponse(e);}}
