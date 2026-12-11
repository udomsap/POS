import {planOrderItems,publicItemPlan} from '@/lib/order-item-edit';
import {directOrderHistory,decideOrderChange,queueOrderChange,voidOrderStatements,canAccessOrder} from '@/lib/order-approvals';
import {canEditDocument,canEditShipping,shippingChangesAllowed,shippingNeedsApproval} from '@/lib/document-permissions';
import {canViewCosts,withoutCost,visibleSale,compactSale,saleItemsForExport,saleCatalogCostTotal,saleDelivery} from '@/lib/sales-details';
import {emptyStats} from '@/lib/pos-stats';
import {mergeProductEdit,productEditFields} from '@/lib/product-edit';
import {promotionPlan,type Promotion} from '@/lib/rewards';
import {pointRedemption,loyaltyCheckout,maxDiscountPoints,type LoyaltySettings} from '@/lib/loyalty';
import {discardUnreferenced,uploadedKey} from '@/lib/file-lifecycle';
import {can,isAdministrator,canApproveOrders} from '@/lib/permissions';
import { db,current,allow,fail,str,int,uuid,log,json,errorResponse,checkOrigin,bucket,requirePermission,allRoles } from '@/lib/server';
import {CUSTOM_PDF_LIMIT,isCustomPdf,isCustomProduct} from '@/lib/custom-pdf';
import catalog from '@/lib/catalog.json';
import {digest} from '@/lib/passwords';
export const dynamic='force-dynamic';
const managers=['owner','manager'];
export async function GET(req:Request){return readPos(req);}
// Only server callers may supply a freshly-issued session. URL/header input cannot override it.
export async function readPos(req:Request,options:{sessionToken?:string}={}){try{
 const {catalogRevision,...user}=await current({catalog:true,...options});
 const url=new URL(req.url);const page=Math.max(0,Math.min(100000,Number(url.searchParams.get('page'))||0));
 const showCosts=canViewCosts(user);
 const view=url.searchParams.get('view')||'all';const wants=(name:string)=>view==='all'||view===name;const historyAllowed=can(user,'sales.view')||can(user,'slips.own')||can(user,'slips.all');const ownHistory=!can(user,'sales.view')&&!can(user,'slips.all');
 const productId=url.searchParams.get('productId');if(productId){requirePermission(user,'products.view');const product=await db().prepare('SELECT * FROM products WHERE id=? AND active=1').bind(str(productId)).first();if(!product)fail('ไม่พบสินค้าหรือสินค้าถูกซ่อนแล้ว',404);return json({product:showCosts?product:withoutCost(product as any)});}
 const receiptId=url.searchParams.get('receiptId');if(receiptId){if(!historyAllowed)fail('คุณไม่มีสิทธิ์ดูใบเสร็จ',403);const sale=await db().prepare("SELECT s.*,(SELECT points FROM customers WHERE id=s.customer_id) AS current_points,(SELECT address FROM customers WHERE id=s.customer_id) AS customer_address"+(can(user,'customers.view')?", (SELECT phone FROM customers WHERE id=s.customer_id) AS customer_phone":"")+" FROM sales s WHERE s.id=?"+(ownHistory?' AND s.user_id=?':'')).bind(str(receiptId,80),...(ownHistory?[user.userId]:[])).first<any>();if(!sale)fail('ไม่พบรายการขาย',404);const events=await db().prepare("SELECT id,created,actor,action,detail FROM audit WHERE action IN ('ขายสินค้า','อัปเดตการจัดส่ง','ยกเลิกบิล','พิมพ์ใบผลิตแล้ว','แนบสลิป','ขออนุมัติแก้ไข','อนุมัติแก้ไข','ปฏิเสธแก้ไข','แก้ไขข้อมูลออเดอร์','แก้ไขสถานะใบผลิต','แก้ไขรายการสินค้า') AND (detail=? OR (substr(detail,1,length(?))=? AND substr(detail,length(?)+1,1) IN (' ','·'))) ORDER BY created,id LIMIT 100").bind(sale.id,sale.id,sale.id,sale.id).all<any>();const timeline=events.results.map((event:any)=>({...event,detail:event.detail===sale.id?'':event.detail.slice(sale.id.length).replace(/^[\s·:=]+/,'').trim()}));const receipt=visibleSale(sale,showCosts);const ids=[...new Set<string>(receipt.items.map((item:any)=>item.id).filter((id:unknown)=>typeof id==='string'&&id))];const images=ids.length?await db().prepare("SELECT id,image FROM products WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all<{id:string,image:string}>():{results:[]};const imageById=new Map(images.results.map(p=>[p.id,p.image]));return json({sale:{...receipt,items:receipt.items.map((item:any)=>({...item,image:imageById.get(item.id)||''})),timeline}});}
 const saleId=url.searchParams.get('saleId');if(saleId){const sale=await db().prepare('SELECT id FROM sales WHERE id=? AND user_id=?').bind(str(saleId,80),user.userId).first();return json({sale});}
 const date=url.searchParams.get('date')||new Date(Date.now()+7*3600000).toISOString().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))fail('วันที่ไม่ถูกต้อง');
 const from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';for(const value of [from,to])if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value))fail('วันที่ไม่ถูกต้อง');if(from&&to&&from>to)fail('ช่วงวันที่ไม่ถูกต้อง');
 const ids=[...new Set(url.searchParams.getAll('product'))];if(ids.length>50||ids.some(id=>!id||id.length>160))fail('เลือกสินค้าได้สูงสุด 50 รายการ');
 const rangeStart=from?Date.parse(from+'T00:00:00+07:00'):-8640000000000000,rangeEnd=to?Date.parse(to+'T00:00:00+07:00')+86400000:8640000000000000;
 const reportRange=view==='reports'&&(url.searchParams.has('from')||url.searchParams.has('to'));const start=reportRange?rangeStart:Date.parse(date+'T00:00:00+07:00'),end=reportRange?rangeEnd:Date.parse(date+'T00:00:00+07:00')+86400000;
 const query=view==='history'?(url.searchParams.get('q')||'').trim():'';
 if(query.length>100)fail('คำค้นยาวเกินไป');
 const searchClause=query?" AND (instr(lower(COALESCE(sales.bill_no,'')),lower(?))>0 OR instr(lower(sales.id),lower(?))>0 OR instr(lower(COALESCE(sales.customer_name,'')),lower(?))>0 OR instr(lower(COALESCE(sales.tracking,'')),lower(?))>0)":"";
 const searchParams=query?[query,query,query,query]:[];
 const channel=url.searchParams.get('channel')||'';if(!['','store','online'].includes(channel))fail('ช่องทางขายไม่ถูกต้อง');const channelClause=channel?' AND sales.channel=?':'';
 const status=url.searchParams.get('status')||'';
 const statusFilters:Record<string,string>={pending_slip:"sales.voided=0 AND sales.import_source='' AND COALESCE(sales.slip,'')=''",has_slip:"sales.voided=0 AND COALESCE(sales.slip,'')<>''",pending_shipping:"sales.voided=0 AND sales.channel='online' AND sales.import_source='' AND sales.shipped_at IS NULL",shipped:"sales.voided=0 AND sales.channel='online' AND (sales.shipped_at IS NOT NULL OR (sales.import_source<>'' AND json_extract(sales.import_data,'$.originalTracking')='ส่งแล้ว'))",awaiting_production:"sales.voided=0 AND sales.channel='online' AND sales.import_source='' AND sales.production_printed_at IS NULL",production_printed:"sales.voided=0 AND sales.channel='online' AND sales.import_source='' AND sales.production_printed_at IS NOT NULL",voided:'sales.voided=1'};
 if(status&&!Object.hasOwn(statusFilters,status))fail('สถานะไม่ถูกต้อง');const statusClause=status?' AND ('+statusFilters[status]+')':'';
 const category=url.searchParams.get('category')||'',subcategory=url.searchParams.get('subcategory')||'',size=url.searchParams.get('size')||'';if(category.length>160)fail('หมวดสินค้าไม่ถูกต้อง');if(subcategory.length>120||size.length>80)fail('ตัวกรองสินค้าไม่ถูกต้อง');
 const conditions=[...(ids.length?["json_extract(item.value,'$.id') IN ("+ids.map(()=>'?').join(',')+')']:[]),...(category?["COALESCE(json_extract(item.value,'$.category'),(SELECT category FROM products WHERE id=json_extract(item.value,'$.id')),'')=?"]:[]),...(subcategory?["COALESCE(json_extract(item.value,'$.subcategory'),(SELECT subcategory FROM products WHERE id=json_extract(item.value,'$.id')),'')=?"]:[]),...(size?["COALESCE(json_extract(item.value,'$.size'),(SELECT size FROM products WHERE id=json_extract(item.value,'$.id')),'')=?"]:[])];const filterParams=[...ids,...(category?[category]:[]),...(subcategory?[subcategory]:[]),...(size?[size]:[])];
 const itemClause=conditions.length?' AND EXISTS (SELECT 1 FROM json_each(sales.items) item WHERE '+conditions.join(' AND ')+')':'';
 const moveClause=(ids.length?' AND product_id IN ('+ids.map(()=>'?').join(',')+')':'')+(category?' AND product_id IN (SELECT id FROM products WHERE category=?)':'')+(subcategory?' AND product_id IN (SELECT id FROM products WHERE subcategory=?)':'')+(size?' AND product_id IN (SELECT id FROM products WHERE size=?)':'');


 const exporting=view==='history'&&url.searchParams.get('export')==='1';
 const compactHistory=view==='history'&&!exporting&&url.searchParams.get('compact')==='1';
 const historyColumns=compactHistory?'paid_amount,order_revision,id,bill_no,created,channel,cashier,customer_name,total,amount_unknown,method,voided,slip,import_source,tracking,production_printed_at,shipped_at,items':'*';
 if(exporting&&!historyAllowed)fail('คุณไม่มีสิทธิ์ส่งออกประวัติการขาย',403);
 if(exporting&&url.searchParams.get('summary')!=='1'){
  const cursorTime=url.searchParams.get('cursorTime'),cursorId=url.searchParams.get('cursorId')||'',snapshot=Number(url.searchParams.get('snapshot')||Date.now());
  if(!Number.isSafeInteger(snapshot)||snapshot<0)fail('ช่วงข้อมูลส่งออกไม่ถูกต้อง');
  if(cursorTime!==null&&(!Number.isSafeInteger(Number(cursorTime))||!cursorId||cursorId.length>160))fail('ตำแหน่งส่งออกไม่ถูกต้อง');
  const records=await db().prepare('SELECT paid_amount,order_revision,id,bill_no,created,channel,cashier,customer_name,promotion_name,points_earned,points_spent,discount,total,method,voided,void_reason,amount_unknown,import_source,slip,tracking,shipped_at,items FROM sales WHERE archived=0 AND created>=? AND created<?'+(ownHistory?' AND user_id=?':'')+itemClause+channelClause+statusClause+searchClause+(cursorTime!==null?' AND (created<? OR (created=? AND id<?))':'')+' ORDER BY created DESC,id DESC LIMIT 101').bind(rangeStart,Math.min(rangeEnd,snapshot+1),...(ownHistory?[user.userId]:[]),...filterParams,...(channel?[channel]:[]),...searchParams,...(cursorTime!==null?[Number(cursorTime),Number(cursorTime),cursorId]:[])).all<any>();
  const sales=records.results.slice(0,100),last=sales[sales.length-1],catalogRows=showCosts?await db().prepare('SELECT id,cost FROM products WHERE active=1').all<any>():{results:[]},productCosts=new Map<string,number>(catalogRows.results.filter((p:any)=>typeof p.id==='string'&&Number.isSafeInteger(p.cost)&&p.cost>=0).map((p:any)=>[p.id,p.cost]));return json({sales:sales.map(({slip,items,...s}:any)=>{const exportItems=saleItemsForExport(items,productCosts,showCosts);return {...s,items:exportItems,...(showCosts?{cost_total:saleCatalogCostTotal(exportItems)}:{}),has_slip:!!slip};}),nextCursor:records.results.length>100?{created:last.created,id:last.id}:null,snapshot});
 }
 const productsTag=(showCosts?'cost-visible-':'cost-hidden-')+'r'+(catalogRevision??0)+'-'+(can(user,'products.view')?'visible':'hidden');const unchanged=url.searchParams.get('productsTag')===productsTag;
 const queries:Record<string,D1PreparedStatement>={};
 const needsCatalog=['all','sell','stock','history','moves','reports','promotions'].includes(view);
 const needsCategories=['all','sell','stock'].includes(view);
 if(!exporting&&needsCategories&&can(user,'products.view'))queries.categories=db().prepare('SELECT name FROM categories UNION SELECT category AS name FROM products WHERE active=1 ORDER BY name');
 if(!exporting&&needsCatalog&&!unchanged&&can(user,'products.view'))queries.products=db().prepare('SELECT * FROM products WHERE active=1 ORDER BY category,name');
 if(view==='reports'&&can(user,'reports.view'))queries.stats=db().prepare("SELECT COUNT(*) bills, COALESCE(SUM(CASE WHEN amount_unknown=0 THEN total ELSE 0 END),0) revenue,COALESCE(SUM(amount_unknown),0) unknownBills, COALESCE(SUM(discount),0) discounts, COALESCE(SUM(CASE WHEN amount_unknown=0 AND method='cash' THEN total ELSE 0 END),0) cash, COALESCE(SUM(CASE WHEN amount_unknown=0 AND method='transfer' THEN total ELSE 0 END),0) transfer, COALESCE(SUM(CASE WHEN amount_unknown=0 AND method='card' THEN total ELSE 0 END),0) card, COALESCE(SUM(CASE WHEN amount_unknown=0 AND method='historical' THEN total ELSE 0 END),0) historical FROM sales WHERE archived=0 AND voided=0 AND created>=? AND created<?"+(view==='reports'?itemClause+channelClause:'')).bind(start,end,...(view==='reports'?[...filterParams,...(channel?[channel]:[])]:[]));
 if(wants('history')&&historyAllowed&&!(view==='history'&&url.searchParams.get('summary')==='1'))queries.sales=db().prepare('SELECT '+historyColumns+' FROM sales WHERE archived=0 AND created>=? AND created<?'+(ownHistory?' AND user_id=?':'')+itemClause+channelClause+statusClause+searchClause+' ORDER BY created DESC LIMIT 50 OFFSET ?').bind(rangeStart,rangeEnd,...(ownHistory?[user.userId]:[]),...filterParams,...(channel?[channel]:[]),...searchParams,page*50);
 if(view==='history'&&historyAllowed&&!exporting)queries.historyTotal=db().prepare("SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN voided=0 THEN 1 ELSE 0 END),0) bills,COALESCE(SUM(CASE WHEN voided=1 THEN 1 ELSE 0 END),0) voided,COALESCE(SUM(CASE WHEN voided=0 AND amount_unknown=0 THEN total ELSE 0 END),0) revenue,COALESCE(SUM(CASE WHEN voided=0 THEN discount ELSE 0 END),0) discounts,COALESCE(SUM(CASE WHEN voided=0 AND amount_unknown=1 THEN 1 ELSE 0 END),0) unknownBills,COALESCE(SUM(CASE WHEN voided=0 THEN (SELECT COALESCE(SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER)),0) FROM json_each(sales.items) item WHERE COALESCE(json_extract(item.value,'$.reward'),0)=0"+(conditions.length?' AND '+conditions.join(' AND '):'')+") ELSE 0 END),0) quantity,COALESCE(SUM(CASE WHEN voided=0 THEN (SELECT COALESCE(SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER)),0) FROM json_each(sales.items) item WHERE COALESCE(json_extract(item.value,'$.reward'),0)=1"+(conditions.length?' AND '+conditions.join(' AND '):'')+") ELSE 0 END),0) rewardQuantity FROM sales WHERE archived=0 AND created>=? AND created<?"+(ownHistory?' AND user_id=?':'')+itemClause+channelClause+statusClause+searchClause).bind(...filterParams,...filterParams,rangeStart,rangeEnd,...(ownHistory?[user.userId]:[]),...filterParams,...(channel?[channel]:[]),...searchParams);
 if(wants('history')&&historyAllowed&&url.searchParams.get('summary')==='1')queries.productSales=db().prepare("SELECT json_extract(item.value,'$.id') AS product_id,COALESCE(p.name,MAX(json_extract(item.value,'$.name')),'') AS name,COALESCE(p.barcode,MAX(json_extract(item.value,'$.barcode')),'') AS barcode,COALESCE(NULLIF(p.subcategory,''),MAX(json_extract(item.value,'$.subcategory')),'') AS subcategory,COALESCE(NULLIF(p.size,''),MAX(json_extract(item.value,'$.size')),'') AS size,SUM(CASE WHEN COALESCE(json_extract(item.value,'$.reward'),0)=0 THEN CAST(json_extract(item.value,'$.qty') AS INTEGER) ELSE 0 END) AS quantity,SUM(CASE WHEN COALESCE(json_extract(item.value,'$.reward'),0)=1 THEN CAST(json_extract(item.value,'$.qty') AS INTEGER) ELSE 0 END) AS reward_quantity,COUNT(DISTINCT sales.id) AS bills FROM sales JOIN json_each(sales.items) item LEFT JOIN products p ON p.id=json_extract(item.value,'$.id') WHERE sales.archived=0 AND sales.voided=0 AND sales.created>=? AND sales.created<?"+(ownHistory?' AND sales.user_id=?':'')+(conditions.length?' AND '+conditions.join(' AND '):'')+channelClause+statusClause+searchClause+" GROUP BY json_extract(item.value,'$.id'),p.name,p.barcode,p.subcategory,p.size HAVING SUM(CAST(json_extract(item.value,'$.qty') AS INTEGER))>0 ORDER BY quantity DESC,reward_quantity DESC,name"+(exporting?"":" LIMIT 1000")).bind(rangeStart,rangeEnd,...(ownHistory?[user.userId]:[]),...filterParams,...(channel?[channel]:[]),...searchParams);
 if(wants('moves')&&can(user,'moves.view'))queries.moves=db().prepare('SELECT * FROM moves WHERE archived=0 AND created>=? AND created<?'+moveClause+' ORDER BY created DESC LIMIT 150').bind(rangeStart,rangeEnd,...filterParams);
 if(wants('moves')&&can(user,'audit.view'))queries.audit=db().prepare('SELECT * FROM audit WHERE created>=? AND created<? ORDER BY created DESC LIMIT 100').bind(rangeStart,rangeEnd);
 if(wants('team')&&isAdministrator(user))queries.team=db().prepare("SELECT m.id,m.name,m.role,m.active,COALESCE(a.username,CASE WHEN m.role='owner' THEN 'owner' ELSE NULL END) AS username FROM members m LEFT JOIN auth_accounts a ON a.member_id=m.id ORDER BY m.name");
 const includeOffers=view==='sell'&&(can(user,'promotions.use')||can(user,'promotions.manage')||can(user,'sales.create'));if(includeOffers){const now=Date.now();queries.promotions=db().prepare('SELECT * FROM promotions WHERE deleted=0 AND active=1 AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>?) ORDER BY name LIMIT 200').bind(now,now);queries.loyalty=db().prepare('SELECT * FROM loyalty_settings WHERE id=1');}
 const [results,roleList]=await Promise.all([Object.keys(queries).length?db().batch(Object.values(queries)):Promise.resolve([]),wants('team')&&isAdministrator(user)?allRoles():Promise.resolve([])]);
 const rows=Object.fromEntries(Object.keys(queries).map((key,i)=>[key,results[i].results])) as Record<string,any[]>;
 const p={results:rows.products||[]},s={results:rows.sales||[]},m={results:rows.moves||[]},stats=rows.stats?.[0],team={results:rows.team||[]},audit={results:rows.audit||[]},grants={results:[]};
 const visibleProducts=can(user,'products.view')?p.results.map(p=>showCosts?p:withoutCost(p)):[];
 return json({user,offers:includeOffers?{promotions:can(user,'promotions.use')||can(user,'promotions.manage')?rows.promotions||[]:[],loyalty:rows.loyalty?.[0]||null}:undefined,categories:rows.categories?.map(x=>x.name)||[],roles:roleList,productsTag,products:!needsCatalog||unchanged?undefined:visibleProducts,sales:(historyAllowed?s.results:[]).map((s:any)=>compactHistory?compactSale(s,showCosts):visibleSale(s,showCosts)),productSales:rows.productSales||[],moves:can(user,'moves.view')?m.results:[],stats:can(user,'reports.view')?(stats||emptyStats):emptyStats,date,team:team?.results||[],grants:grants?.results,audit:audit?.results||[],historySummary:rows.historyTotal?.[0]||null,historyTotal:rows.historyTotal?.[0]?.total||0,page});
 }catch(e){return errorResponse(e);}}
export async function POST(req:Request){try{
 checkOrigin(req);const user=await current();
 const contentType=req.headers.get('content-type')||'';
 let customPdf:File|null=null;
 let raw:string;
 if(contentType.startsWith('multipart/form-data;')){
  requirePermission(user,'sales.create');
  if(Number(req.headers.get('content-length')||0)>CUSTOM_PDF_LIMIT+220000)fail('ไฟล์ PDF ต้องมีขนาดไม่เกิน 5 MB');
  const form=await req.formData(),payload=form.get('payload'),file=form.get('customPdf');
  if(typeof payload!=='string'||!(file instanceof File)||!(await isCustomPdf(file)))fail('กรุณาแนบไฟล์ PDF ที่ถูกต้อง ขนาดไม่เกิน 5 MB');
  raw=payload as string;customPdf=file as File;
 }else{
  if(!contentType.includes('application/json'))fail('JSON required');
  raw=await req.text();
 }
 if(raw.length>200000)fail('ข้อมูลมีขนาดใหญ่เกินไป');const b=JSON.parse(raw);
 if(customPdf&&b.action!=='sale')fail('ประเภทคำขอไม่ถูกต้อง');const actor=user.displayName;const showCosts=canViewCosts(user);
 if(b.action==='category'){requirePermission(user,'products.manage');const name=str(b.name,160);if(name==='ทั้งหมด')fail('ชื่อหมวดนี้สงวนไว้');await db().batch([db().prepare('INSERT OR IGNORE INTO categories(name,created) VALUES(?,?)').bind(name,Date.now()),log(actor,'เพิ่มหมวดสินค้า',name)]);return json({ok:true});}
 if(b.action==='seed'){
  requirePermission(user,'products.manage');const stmts=catalog.map((c:any)=>db().prepare('INSERT OR IGNORE INTO products (id,barcode,name,sub,category,price,cost,stock,min,image,active,version) VALUES (?,?,?,?,?,?,0,0,2,?,1,0)').bind(c.id,c.id,c.n,c.e+' · '+c.t+' · '+c.v,c.c,Math.round(c.p*100),'/catalog/'+c.g+'.jpg'));
  for(let i=0;i<stmts.length;i+=50)await db().batch(stmts.slice(i,i+50));await log(actor,'นำเข้าสินค้าต้นฉบับ','206 รายการ • ไม่แก้ทับข้อมูลเดิม').run();return json({ok:true});
 }
 if(b.action==='product'){
  requirePermission(user,'products.manage');const p=b.product;const id=p.id?str(p.id):uuid();const name=str(p.name),barcode=str(p.barcode),category=str(p.category),subcategory=typeof p.subcategory==='string'?p.subcategory.trim().slice(0,120):'',size=typeof p.size==='string'?p.size.trim().slice(0,80):'',price=int(p.price),canEditCosts=showCosts&&can(user,'costs.edit'),cost=canEditCosts?int(p.cost):0,min=int(p.min,0,1000000),sub=typeof p.sub==='string'?p.sub.slice(0,300):'';
  if(p.id){
   const current=await db().prepare('SELECT * FROM products WHERE id=? AND active=1').bind(id).first<any>();if(!current)fail('ไม่พบสินค้าหรือสินค้าถูกซ่อนแล้ว',404);
   if(!canEditCosts&&p.cost!==undefined&&p.cost!==current.cost)fail('คุณไม่มีสิทธิ์แก้ไขราคาต้นทุน',403);
   let edited={name,barcode,category,subcategory,size,price,cost:canEditCosts?cost:current.cost,min,sub};if(!canEditCosts&&p.base)p.base.cost=current.cost;
   if(p.base&&typeof p.base==='object'&&productEditFields.every(key=>Object.hasOwn(p.base,key))){const merged=mergeProductEdit(p.base,edited,current);if(merged.conflicts.length)fail('รายละเอียดสินค้าที่แก้ไขมีการเปลี่ยนแปลง กรุณาตรวจสอบข้อมูลล่าสุด',409);edited=merged.product as typeof edited;}
   else if(current.version!==int(p.version))fail('สินค้าถูกแก้ไข กรุณาตรวจสอบข้อมูลล่าสุด',409);
   const result=await db().prepare('UPDATE products SET name=?,barcode=?,category=?,subcategory=?,size=?,price=?,cost=?,min=?,sub=?,version=version+1 WHERE id=? AND version=? AND active=1').bind(edited.name,edited.barcode,edited.category,edited.subcategory,edited.size,edited.price,edited.cost,edited.min,edited.sub,id,current.version).run();if(!result.meta.changes)fail('ข้อมูลสินค้าเปลี่ยนระหว่างบันทึก กรุณาตรวจสอบอีกครั้ง',409);await log(actor,'แก้ไขสินค้า',name).run();if(edited.cost!==current.cost)await log(actor,'แก้ไขต้นทุน',id+' · '+name).run();
  }
  else{if(!canEditCosts&&p.cost!==undefined&&p.cost!==0)fail('คุณไม่มีสิทธิ์กำหนดราคาต้นทุน',403);const stock=int(p.stock,0,1000000);await db().batch([db().prepare('INSERT INTO products (id,barcode,name,sub,category,subcategory,size,price,cost,stock,min,active,version) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,0)').bind(id,barcode,name,sub,category,subcategory,size,price,cost,stock,min),db().prepare('INSERT INTO moves (id,created,product_id,name,type,qty,after,ref,actor) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(),Date.now(),id,name,'init',stock,stock,'เพิ่มสินค้า',actor),log(actor,'เพิ่มสินค้า',name)]);}
  return json({ok:true,id,product:await db().prepare('SELECT * FROM products WHERE id=?').bind(id).first().then(p=>showCosts?p:withoutCost(p as any))});
 }
 if(b.action==='stock'){
  requirePermission(user,'stock.manage');const id=str(b.id),qty=int(b.qty,-1000000,1000000),reason=str(b.reason);if(!qty)fail('จำนวนต้องไม่เป็นศูนย์');
  const p=await db().prepare('SELECT * FROM products WHERE id=? AND active=1').bind(id).first<any>();if(!p)fail('ไม่พบสินค้า',404);if(b.stock!==undefined?p.stock!==int(b.stock,0,Number.MAX_SAFE_INTEGER):p.version!==int(b.version))fail('จำนวนคงเหลือเปลี่ยนแปลง กรุณาตรวจสอบยอดล่าสุด',409);if(p.stock+qty<0)fail('สต็อกไม่เพียงพอ');
  await db().batch([db().prepare('UPDATE products SET stock=CASE WHEN version=? AND active=1 THEN stock+? ELSE -1 END,version=version+1 WHERE id=?').bind(p.version,qty,id),db().prepare('INSERT INTO moves (id,created,product_id,name,type,qty,after,ref,actor) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(),Date.now(),id,p.name,qty>0?'receive':'reduce',qty,p.stock+qty,reason,actor),log(actor,'ปรับสต็อก',p.name+' '+qty+' : '+reason)]);return json({ok:true});
 }
 if(b.action==='remove-image'){
  requirePermission(user,'products.manage');const id=str(b.id);const old=await db().prepare('SELECT image FROM products WHERE id=?').bind(id).first<{image:string|null}>();await db().batch([db().prepare('UPDATE products SET image=NULL,version=version+1 WHERE id=? AND active=1').bind(id),log(actor,'ลบรูปสินค้า',id)]);try{await discardUnreferenced(uploadedKey(old?.image||null));}catch(e){console.error('Old upload cleanup deferred',e);}return json({ok:true});
 }
 if(b.action==='archive'){
  requirePermission(user,'products.manage');const id=str(b.id);await db().batch([db().prepare('UPDATE products SET active=0,version=version+1 WHERE id=?').bind(id),log(actor,'ซ่อนสินค้า',id)]);return json({ok:true});
 }
 if(b.action==='sale'){
  requirePermission(user,'sales.create');const id=str(b.id,80);if(!/^[a-zA-Z0-9-]+$/.test(id))fail('รหัสรายการไม่ถูกต้อง');
  const existing=await db().prepare('SELECT id,user_id FROM sales WHERE id=?').bind(id).first<any>();if(existing){if(existing.user_id!==user.userId)fail('รหัสรายการซ้ำ',409);return json({ok:true,id});}
  let delivery:ReturnType<typeof saleDelivery>;try{delivery=saleDelivery({...b,tracking:''},false,false);}catch(e:any){fail(e.message);}
  let promotion:Promotion|null=null;if(b.promotionId){requirePermission(user,'promotions.use');promotion=await db().prepare('SELECT * FROM promotions WHERE deleted=0 AND id=?').bind(str(b.promotionId)).first<Promotion>();if(!promotion)fail('ไม่พบโปรโมชั่น');if(b.promotionVersion!==undefined&&int(b.promotionVersion)!==promotion!.version)fail('โปรโมชั่นเปลี่ยนแปลง กรุณาโหลดโปรโมชั่นใหม่');}
  let redemption:Promotion|null=null;if(b.redemptionId){requirePermission(user,'promotions.use');redemption=await db().prepare('SELECT * FROM promotions WHERE deleted=0 AND id=?').bind(str(b.redemptionId)).first<Promotion>();if(!redemption||redemption.points_cost<=0)fail('ไม่พบรายการแลกแต้ม');if(b.redemptionVersion!==undefined&&int(b.redemptionVersion)!==redemption!.version)fail('รายการแลกแต้มเปลี่ยนแปลง กรุณาโหลดใหม่');}
  const loyalty=await db().prepare('SELECT * FROM loyalty_settings WHERE id=1').first<LoyaltySettings>();if(!loyalty)fail('ไม่พบกติกาแต้ม');if(b.loyaltyVersion!==undefined&&int(b.loyaltyVersion)!==loyalty!.version)fail('กติกาแต้มเปลี่ยนแปลง กรุณาอัปเดตข้อมูล',409);const pointsToUse=int(b.pointsToUse??0,0,1000000000);if(pointsToUse){requirePermission(user,'promotions.use');if(redemption||promotion?.points_cost)fail('เลือกแลกส่วนลดหรือของรางวัลครั้งละหนึ่งรายการ');redemption=pointRedemption(pointsToUse,loyalty!);}
  const reward=redemption?.kind==='reward'?redemption:promotion?.kind==='reward'?promotion:null;
  if(!Array.isArray(b.items)||(!b.items.length&&!reward)||b.items.length>100)fail('ตะกร้าไม่ถูกต้อง');
  const seen=new Set();const items:any[]=[];let subtotal=0;const stmts=[];const ts=Date.now();
  const productIds=b.items.map((line:any)=>str(line.id));
  if(reward)productIds.push(reward.product_id!);
  const saleProducts=await db().prepare('SELECT * FROM products WHERE active=1 AND id IN ('+productIds.map(()=>'?').join(',')+')').bind(...productIds).all<any>();
  const productMap=new Map(saleProducts.results.map((p:any)=>[p.id,p]));
  for(const line of b.items){const pid=str(line.id),qty=int(line.qty,1,100000);if(seen.has(pid))fail('สินค้าซ้ำ');seen.add(pid);const p=productMap.get(pid);if(!p||p.stock<qty)fail('สินค้าไม่เพียงพอ กรุณารีเฟรช');if(p.price!==int(line.price))fail('ราคาสินค้ามีการเปลี่ยนแปลง กรุณารีเฟรช',409);
   items.push({id:pid,name:p.name,barcode:p.barcode,category:p.category,subcategory:p.subcategory||'',size:p.size||'',price:p.price,cost:p.cost,qty});subtotal+=p.price*qty;

  }
  int(subtotal,0,10000000000);
  if(b.autoPromotion&&can(user,'promotions.use')){const available=await db().prepare('SELECT * FROM promotions WHERE deleted=0 AND active=1 AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>?) ORDER BY name LIMIT 200').bind(ts,ts).all<Promotion>();const plan=promotionPlan(available.results,items,subtotal,ts),best=plan.promotion;if(b.promotionIds!==undefined&&JSON.stringify(b.promotionIds)!==JSON.stringify(plan.steps.map(x=>x.promotion.id)))fail('โปรโมชั่นซ้อนเปลี่ยนแปลง กรุณาอัปเดตข้อมูล',409);if((best?.id||null)!==(promotion?.id||null))fail('โปรโมชั่นอัตโนมัติเปลี่ยนแปลง กรุณาอัปเดตข้อมูลก่อนยืนยัน',409);promotion=best;}
  let customer:any=null,pointsSpent=0;
  if(b.customerId){requirePermission(user,'customers.view');customer=await db().prepare('SELECT id,name,points,address FROM customers WHERE id=? AND active=1').bind(str(b.customerId)).first();if(!customer)fail('ไม่พบลูกค้า กรุณาเลือกใหม่');}
  if(delivery!.channel==='online'){if(!customer?.name?.trim()||!customer?.address?.trim())fail('ขายออนไลน์ต้องเลือกสมาชิกที่มีชื่อและที่อยู่ครบทุกบิล');delivery!.address=customer.address.trim();}
  let discount=int(b.discount,0,subtotal);
  const computed=loyaltyCheckout(promotion,redemption,items,subtotal,promotion?0:redemption?int(b.manualDiscount??0,0,subtotal):discount,loyalty!,customer?.points||0,ts);if(!computed)fail('โปรโมชั่นหรือรายการแลกแต้มไม่ตรงเงื่อนไข');if(computed!.total!==discount)fail('ส่วนลดเปลี่ยนแปลง กรุณาตรวจสอบใหม่');pointsSpent=computed!.points;if(pointsSpent&&(!customer||!computed!.valid))fail('การใช้แต้มปิดอยู่ หรือแต้มรวมจากยอดจ่ายจริงไม่เพียงพอ');if(pointsToUse&&redemption!.value<1)fail('มูลค่าส่วนลดต้องไม่น้อยกว่า 1 สตางค์');if(pointsToUse&&pointsToUse>maxDiscountPoints(customer?.points||0,subtotal-computed!.base,loyalty!))fail('จำนวนแต้มเกินที่ใช้ได้ กรุณาตรวจสอบใหม่');
  if(!promotion&&discount>computed!.extra)requirePermission(user,'sales.discount');
  if(reward){const p=productMap.get(reward.product_id!);if(!p)fail('ของรางวัลไม่พร้อมใช้งาน');items.push({id:p.id,name:p.name,barcode:p.barcode,category:p.category,subcategory:p.subcategory||'',size:p.size||'',price:0,cost:p.cost,qty:reward.reward_qty||1,reward:true});}
  const quantities=new Map<string,number>();for(const item of items)quantities.set(item.id,(quantities.get(item.id)||0)+item.qty);
  for(const [pid,quantity] of quantities){const p=productMap.get(pid)!;if(p.stock<quantity)fail('สินค้า / ของรางวัลคงเหลือไม่เพียงพอ');stmts.push(db().prepare('UPDATE products SET stock=CASE WHEN version=? AND active=1 THEN stock-? ELSE -1 END,version=version+1 WHERE id=?').bind(p.version,quantity,pid));let remaining=p.stock;for(const item of items.filter(i=>i.id===pid)){remaining-=item.qty;stmts.push(db().prepare('INSERT INTO moves (id,created,product_id,name,type,qty,after,ref,actor) VALUES (?,?,?,?,?,?,?,?,?)').bind(uuid(),ts,pid,p.name,item.reward?'reward':'sale',-item.qty,remaining,id,actor));}}
  const total=subtotal-discount,pointsEarned=customer?computed!.earned:0;
  if(b.pointsEarned!==undefined&&int(b.pointsEarned,0,1000000000)!==pointsEarned)fail('กติกาแต้มเปลี่ยนแปลง กรุณาโหลดใหม่');
  const method=str(b.method);if(!['cash','transfer','card'].includes(method))fail('วิธีชำระเงินไม่ถูกต้อง');const received=method==='cash'?int(b.received,total,10000000000):total;
  const customItem=items.find(item=>!item.reward&&isCustomProduct(item.subcategory));
  if(customItem&&!customPdf)fail('กรุณาแนบไฟล์ PDF ก่อนยืนยันการขายสินค้า Custom');
  const customPdfKey=customItem?'custom-pdf/'+uuid()+'.pdf':null;
  if(customItem)customItem.custom_pdf=customPdfKey;
  const usedRedemption=redemption||(promotion?.points_cost?promotion:null);
  stmts.unshift(db().prepare('INSERT INTO sales (id,created,user_id,cashier,items,subtotal,discount,total,method,received,change,voided,customer_id,customer_name,promotion_id,promotion_name,points_earned,points_spent,loyalty_version,redemption_name,redemption_kind,redemption_discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,?)').bind(id,ts,user.userId,actor,JSON.stringify(items),subtotal,discount,total,method,received,received-total,customer?.id||null,customer?.name||'',promotion?.id||redemption?.id||null,[promotion?.name,redemption?.name].filter(Boolean).join(' + '),pointsEarned,pointsSpent,loyalty!.version,usedRedemption?.name||'',usedRedemption?(usedRedemption.kind==='reward'?'reward':'discount'):'',usedRedemption?(redemption?computed!.extra:computed!.base):0));
  stmts.push(db().prepare('UPDATE sales SET channel=?,shipping_address=?,tracking=?,loyalty_snapshot=? WHERE id=?').bind(delivery!.channel,delivery!.address||customer?.address||'',delivery!.tracking,JSON.stringify(loyalty),id));
  if(customer){stmts.push(db().prepare('UPDATE customers SET points=points+?,updated=?,version=version+1 WHERE id=?').bind(pointsEarned-pointsSpent,ts,customer.id));if(pointsEarned)stmts.push(db().prepare('INSERT INTO points_ledger(id,customer_id,sale_id,created,delta,kind) VALUES(?,?,?,?,?,?)').bind(uuid(),customer.id,id,ts,pointsEarned,'earn'));if(pointsSpent)stmts.push(db().prepare('INSERT INTO points_ledger(id,customer_id,sale_id,created,delta,kind) VALUES(?,?,?,?,?,?)').bind(uuid(),customer.id,id,ts,-pointsSpent,'redeem'));}
  stmts.push(log(actor,'ขายสินค้า',id+' = '+(total/100)+' บาท'));if(customPdfKey)await bucket().put(customPdfKey,await customPdf!.arrayBuffer(),{httpMetadata:{contentType:'application/pdf'}});
  try{await db().batch(stmts);}catch(e){
   if(customPdfKey){
    try{
     const recorded=await db().prepare('SELECT items FROM sales WHERE id=?').bind(id).first<{items:string}>();
     if(!recorded||!JSON.parse(recorded.items).some((item:any)=>item.custom_pdf===customPdfKey))await bucket().delete(customPdfKey);
    }catch(cleanupError){console.error('Custom PDF cleanup deferred',cleanupError);}
   }
   throw e;
  }
  return json({ok:true,id});
 }
 if(b.action==='order-items-preview'||b.action==='order-items'){
 const sale=await db().prepare('SELECT * FROM sales WHERE id=?').bind(str(b.id,80)).first<any>();if(!sale)fail('ไม่พบบิล',404);if(!canEditDocument(user,sale,'orders.edit')&&!canApproveOrders(user))fail('คุณไม่มีสิทธิ์แก้ไขรายการสินค้าบิลนี้',403);const plan=await planOrderItems(sale,b);if(!can(user,'sales.discount')&&(plan.discount>(sale.discount||0))){fail('คุณไม่มีสิทธิ์เพิ่มส่วนลดในบิลนี้',403);}if(b.action==='order-items-preview')return json({plan:publicItemPlan(plan)});if(b.quoteHash!==plan.quoteHash)fail('ข้อมูลผลกระทบเปลี่ยนไป กรุณาตรวจสอบผลกระทบใหม่ก่อนบันทึก',409);if(sale.shipped_at&&b.confirmShipped!==true)fail('กรุณายืนยันการปรับสินค้าจริงสำหรับบิลที่จัดส่งแล้ว');const pending=await queueOrderChange(user,sale,'order-items',plan,b.reason);if(canApproveOrders(user)){await decideOrderChange(user,pending.requestId,true,'บันทึกโดยผู้มีสิทธิ์อนุมัติ');return json({ok:true,requestId:pending.requestId});}return json(pending);
 }
 if(b.action==='shipping'){
  const id=str(b.id,80),sale=await db().prepare('SELECT * FROM sales WHERE id=?').bind(id).first<any>();if(!sale||sale.voided||sale.archived||sale.channel!=='online')fail('ไม่พบออเดอร์ออนไลน์ที่จัดส่งได้',404);if(!canEditShipping(user,sale))fail('คุณไม่มีสิทธิ์แก้การจัดส่งบิลนี้',403);
  if(b.part!==undefined){
   if(!['address','tracking','status'].includes(b.part))fail('ส่วนจัดส่งไม่ถูกต้อง');
   const part=b.part as 'address'|'tracking'|'status',permission=('shipping.'+part) as 'shipping.address'|'shipping.tracking'|'shipping.status';if(!canEditDocument(user,sale,permission))fail('คุณไม่มีสิทธิ์บันทึกส่วนนี้',403);
   const currentValue=part==='address'?(sale.shipping_address||''):part==='tracking'?(sale.tracking||''):!!sale.shipped_at;
   if(b.expected!==currentValue)fail('ข้อมูลส่วนนี้เปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);
   let value:string|boolean;if(part==='address')value=str(b.shippingAddress,1000);else if(part==='tracking'){if(typeof b.tracking!=='string'||b.tracking.length>100||/[\r\n\t]/.test(b.tracking))fail('เลข Tracking ไม่ถูกต้อง');value=b.tracking.trim();if(sale.shipped_at&&!value)fail('บิลที่ส่งแล้วต้องมีเลข Tracking');}else{if(typeof b.shipped!=='boolean')fail('สถานะจัดส่งไม่ถูกต้อง');value=b.shipped;if(value&&!sale.tracking?.trim())fail('กรุณาบันทึกเลข Tracking ก่อนทำเครื่องหมายส่งแล้ว');}
   if(value===currentValue&&!(part==='tracking'&&value&&!sale.shipped_at))return json({ok:true,unchanged:true});
   const bit=part==='address'?1:part==='tracking'?2:4,recorded=part==='tracking'?((value!==currentValue&&(!!(sale.document_locks&2)||!!currentValue))||(!sale.shipped_at&&!!(sale.document_locks&4))):!!(sale.document_locks&bit)||!!currentValue;
   const next=part==='address'?{address:value}:part==='tracking'?{tracking:value,markShipped:!!value}:{shipped:value};
   if(!canApproveOrders(user)&&recorded)return json(await queueOrderChange(user,sale,('shipping-'+part) as 'shipping-address'|'shipping-tracking'|'shipping-status',next,b.reason));
   if(part==='tracking'){const now=value?(sale.shipped_at||Date.now()):null,result=await db().batch([db().prepare('UPDATE sales SET tracking=?,shipped_at=?,document_locks=document_locks | ?,shipping_version=shipping_version+1 WHERE id=? AND tracking IS ? AND shipped_at IS ? AND (document_locks & 4)=? AND voided=0 AND archived=0').bind(value,now,value?6:2,id,sale.tracking,sale.shipped_at,sale.document_locks&4),directOrderHistory(user,sale,'shipping-tracking',{tracking:value,shipped:!!now},b.reason)]);if(!result[0].meta.changes)fail('ข้อมูลจัดส่งเปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);await log(actor,'อัปเดตการจัดส่ง',id+' · บันทึกเลข Tracking'+(now?' · ส่งแล้ว':'')).run();return json({ok:true,shipped:!!now});}
   const column=part==='address'?'shipping_address':'shipped_at',savedValue=part==='status'?(value?(sale.shipped_at||Date.now()):null):value;
   const result=await db().batch([db().prepare('UPDATE sales SET '+column+'=?,document_locks=document_locks | ?,shipping_version=shipping_version+1 WHERE id=? AND '+column+' IS ? AND voided=0 AND archived=0'+(part==='status'?' AND tracking IS ? AND shipped_at IS ?':'')).bind(savedValue,bit,id,sale[column],...(part==='status'?[sale.tracking,sale.shipped_at]:[])),directOrderHistory(user,sale,('shipping-'+part) as 'shipping-address'|'shipping-status',next,b.reason)]);if(!result[0].meta.changes)fail('ข้อมูลส่วนนี้เปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);await log(actor,'อัปเดตการจัดส่ง',id+' · '+({address:'ที่อยู่จัดส่ง',tracking:'เลข Tracking',status:'สถานะจัดส่ง'}[part])).run();return json({ok:true});
  }
  let details:ReturnType<typeof saleDelivery>;try{details=saleDelivery({...b,channel:'online'},!!b.shipped);}catch(e:any){fail(e.message);}
  if(!shippingChangesAllowed(user,sale,{address:details!.address,tracking:details!.tracking,shipped:!!b.shipped}))fail('คุณไม่มีสิทธิ์แก้ข้อมูลจัดส่งส่วนนี้',403);
  if(!canApproveOrders(user)&&shippingNeedsApproval(sale,{address:details!.address,tracking:details!.tracking,shipped:!!b.shipped}))return json(await queueOrderChange(user,sale,'shipping',{address:details!.address,tracking:details!.tracking,shipped:!!b.shipped},b.reason));
  const shipped=b.shipped?(sale.shipped_at||Date.now()):null,version=int(b.version);const result=await db().prepare('UPDATE sales SET document_locks=document_locks | ?,shipping_address=?,tracking=?,shipped_at=?,shipping_version=shipping_version+1 WHERE id=? AND shipping_version=? AND voided=0 AND archived=0').bind((sale.shipping_address||details!.address?1:0)|(sale.tracking||details!.tracking?2:0)|(sale.shipped_at||shipped?4:0),details!.address,details!.tracking,shipped,id,version).run();if(!result.meta.changes)fail('ข้อมูลจัดส่งถูกเปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);await log(actor,'อัปเดตการจัดส่ง',id+' · '+(shipped?'ส่งแล้ว':'รอจัดส่ง')).run();return json({ok:true});
 }
 if(b.action==='production-printed'){
  const id=str(b.id,80),sale=await db().prepare('SELECT * FROM sales WHERE id=?').bind(id).first<any>();if(!sale||sale.channel!=='online'||sale.import_source||sale.voided||sale.archived)fail('ไม่พบออเดอร์ออนไลน์ที่ส่งฝ่ายผลิตได้',404);if(!canEditDocument(user,sale,'production'))fail('คุณไม่มีสิทธิ์อัปเดตใบผลิตบิลนี้',403);if(sale.production_printed_at)return json({ok:true,alreadyPrinted:true});if(!canApproveOrders(user)&&(sale.document_locks&8))return json(await queueOrderChange(user,sale,'production',{printed:true},b.reason));const now=Date.now(),detail=id+' · พิมพ์ใบผลิตให้ฝ่ายผลิต';const results=await db().batch([db().prepare("UPDATE sales SET production_printed_at=?,production_printed_by=?,document_locks=document_locks | 8 WHERE id=? AND channel='online' AND import_source='' AND production_printed_at IS NULL AND voided=0 AND archived=0").bind(now,actor,id),directOrderHistory(user,sale,'production',{printed:true},b.reason),db().prepare("INSERT INTO audit (id,created,actor,action,detail) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM sales WHERE id=? AND production_printed_at=? AND production_printed_by=?) AND NOT EXISTS (SELECT 1 FROM audit WHERE action=? AND detail=?)").bind(uuid(),now,actor,'พิมพ์ใบผลิตแล้ว',detail,id,now,actor,'พิมพ์ใบผลิตแล้ว',detail)]);if(!results[0].meta.changes){const latest=await db().prepare('SELECT production_printed_at FROM sales WHERE id=?').bind(id).first<any>();if(latest?.production_printed_at)return json({ok:true,alreadyPrinted:true});fail('บันทึกสถานะส่งผลิตไม่สำเร็จ กรุณาเปิดบิลใหม่',409);}return json({ok:true,production_printed_at:now});
 }
 if(b.action==='order-details'||b.action==='production-reset'){
 const id=str(b.id,80),sale=await db().prepare('SELECT * FROM sales WHERE id=?').bind(id).first<any>();if(!sale||sale.voided||sale.archived)fail('ไม่พบบิลที่แก้ไขได้',404);
 if(b.action==='production-reset'){if(!canEditDocument(user,sale,'production')&&!canApproveOrders(user))fail('คุณไม่มีสิทธิ์แก้สถานะใบผลิตบิลนี้',403);if(sale.channel!=='online'||sale.import_source||!sale.production_printed_at)fail('ไม่มีสถานะใบผลิตให้แก้ไข');if(!canApproveOrders(user))return json(await queueOrderChange(user,sale,'production',{printed:false},b.reason));await db().batch([db().prepare('UPDATE sales SET production_printed_at=NULL,production_printed_by=NULL,document_locks=document_locks | 8 WHERE id=?').bind(id),directOrderHistory(user,sale,'production',{printed:false},b.reason),log(actor,'แก้ไขสถานะใบผลิต',id+' · รอผลิต')]);return json({ok:true});}
 if(!canEditDocument(user,sale,'orders.edit')&&!canApproveOrders(user))fail('คุณไม่มีสิทธิ์แก้ไขชื่อผู้รับบิลนี้',403);
 const customerName=str(b.customerName,160);if(b.expectedName!==undefined&&b.expectedName!==sale.customer_name)fail('ชื่อผู้รับเปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);if(!canApproveOrders(user))return json(await queueOrderChange(user,sale,'order-details',{customerName},b.reason));const result=await db().batch([db().prepare('UPDATE sales SET customer_name=? WHERE id=? AND customer_name IS ? AND voided=0 AND archived=0').bind(customerName,id,sale.customer_name),directOrderHistory(user,sale,'order-details',{customerName},b.reason),log(actor,'แก้ไขข้อมูลออเดอร์',id+' · ชื่อผู้รับ')]);if(!result[0].meta.changes)fail('ข้อมูลเปลี่ยนจากเครื่องอื่น กรุณาเปิดบิลใหม่',409);return json({ok:true});
 }
 if(b.action==='void'){
  requirePermission(user,'sales.void');const id=str(b.id),reason=str(b.reason);const s=await db().prepare('SELECT * FROM sales WHERE id=?').bind(id).first<any>();if(!s||s.voided||s.archived)fail('ไม่พบบิลหรือยกเลิกแล้ว');
  if(!canApproveOrders(user))return json(await queueOrderChange(user,s,'void',{reason},reason));
  await db().batch(voidOrderStatements(s,reason,actor));return json({ok:true});
 }
 if(b.action==='revoke'){
  allow(user,['owner']);const id=str(b.memberId);const m=await db().prepare('SELECT id,role FROM members WHERE id=?').bind(id).first<any>();if(!m)fail('ไม่พบบัญชี',404);if(m.role==='owner')fail('ไม่สามารถระงับ Owner');await db().batch([db().prepare('UPDATE members SET active=0 WHERE id=?').bind(id),db().prepare('DELETE FROM auth_sessions WHERE member_id=?').bind(id),log(actor,'ระงับสิทธิ์',id)]);return json({ok:true});
 }
 fail('ไม่พบคำสั่ง');
 }catch(e){return errorResponse(e);}}

