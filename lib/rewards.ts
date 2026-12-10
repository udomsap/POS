export type ProductRule={product_id:string;kind:'special'|'fixed'|'percent';value:number;qty:number;gift_qty?:number};
export type Promotion={id:string;name:string;kind:string;value:number;product_id:string|null;minimum:number;points_cost:number;starts:number|null;ends:number|null;active:number;version:number;rules?:string|ProductRule[];reward_qty?:number;deleted?:number};
export function productRules(p:Promotion):ProductRule[]{try{return Array.isArray(p.rules)?p.rules:JSON.parse(p.rules||'[]');}catch{return [];}}
export function promotionDiscount(p:Promotion,items:{id:string;price:number;qty:number}[],subtotal:number,now=Date.now()){
 if(p.deleted||!p.active||(p.starts!==null&&now<p.starts)||(p.ends!==null&&now>=p.ends)||subtotal<p.minimum)return null;
 if((p.kind==='percent'||p.kind==='stack_percent'))return Math.min(subtotal,Math.floor(subtotal*p.value/100));
 if(p.kind==='fixed'||p.kind==='stack_fixed'||p.kind==='redeem')return Math.min(subtotal,p.value);
 if(p.kind==='reward')return 0;
 if(p.kind==='special'){const line=items.find(i=>i.id===p.product_id);return line&&p.value<line.price?Math.min(subtotal,(line.price-p.value)*line.qty):null;}
 const rules=productRules(p),matched=rules.map(r=>({r,line:items.find(i=>i.id===r.product_id)})).filter(x=>x.line);
 if(!matched.length)return null;
 if(p.kind==='items'){let discount=0;for(const {r,line} of matched){const item=line!;discount+=r.kind==='special'?Math.max(0,item.price-r.value)*item.qty:r.kind==='fixed'?Math.min(item.price,r.value)*item.qty:Math.floor(item.price*item.qty*r.value/100);}return Math.min(subtotal,discount);}
 const eligible=matched.reduce((n,x)=>n+x.line!.price*x.line!.qty,0);
 if(p.kind==='group_fixed')return Math.min(eligible,p.value);
 if(p.kind==='group_percent')return Math.floor(eligible*p.value/100);
 if(p.kind==='bundle'||p.kind==='buy_get'){if(matched.length!==rules.length||!rules.length)return null;const bundles=Math.min(...matched.map(x=>Math.floor(x.line!.qty/(x.r.qty+(p.kind==='buy_get'?(x.r.gift_qty||0):0)))));if(!bundles)return null;const original=matched.reduce((n,x)=>n+x.line!.price*x.r.qty,0);const saving=p.kind==='buy_get'?matched.reduce((n,x)=>n+x.line!.price*(x.r.gift_qty||0),0):Math.max(0,original-p.value);return saving>0?Math.min(subtotal,saving*bundles):null;}
 return null;
}
export function earnedPoints(total:number,settings:{enabled:number;spend:number;points:number}){return settings.enabled&&settings.spend>0?Math.floor(total/settings.spend)*settings.points:0;}

export function checkoutDiscount(p:Promotion|null,r:Promotion|null,items:{id:string;price:number;qty:number}[],subtotal:number,manual=0,now=Date.now()){
 if(p&&r&&(p.id===r.id||p.points_cost>0||r.points_cost<=0))return null;
 const base=p?promotionDiscount(p,items,subtotal,now):Math.min(subtotal,Math.max(0,manual));if(base===null)return null;
 const redeem=r?promotionDiscount(r,items,subtotal,now):0;if(redeem===null)return null;
 const extra=Math.min(subtotal-base,redeem);return {base,extra,total:base+extra,points:(p?.points_cost||0)+(r?.points_cost||0)};
}

export function bestPromotion(offers:Promotion[],items:{id:string;price:number;qty:number}[],subtotal:number,now=Date.now()):Promotion|null{
 let best:Promotion|null=null,amount=0;for(const p of [...offers].sort((a,b)=>a.id.localeCompare(b.id))){if(p.points_cost||p.kind==='reward'||p.kind==='redeem')continue;const discount=promotionDiscount(p,items,subtotal,now);if(discount!==null&&discount>amount){best=p;amount=discount;}}return best;
}

export function promotionPlan(offers:Promotion[],items:{id:string;price:number;qty:number}[],subtotal:number,now=Date.now()){
 const sorted=offers.filter(p=>!p.points_cost&&p.kind!=='reward'&&p.kind!=='redeem').sort((a,b)=>a.id.localeCompare(b.id));
 const remaining=items.map(i=>({...i})),chosen:{promotion:Promotion;discount:number;basis:number}[]=[];let amount=0;
 const add=(p:Promotion,discount:number)=>{const d=Math.min(subtotal-amount,discount);if(d>0){chosen.push({promotion:p,discount:d,basis:subtotal-amount});amount+=d;}};
 // Allocate complete sets first. Purchased and free units both belong to a set.
 const sets=sorted.filter(p=>p.kind==='bundle'||p.kind==='buy_get');
 while(sets.length){let best:Promotion|null=null,saving=0;for(const p of sets){const d=promotionDiscount(p,remaining,subtotal,now);if(d!==null&&d>saving){best=p;saving=d;}}if(!best)break;
  const rules=productRules(best),count=Math.min(...rules.map(r=>Math.floor((remaining.find(i=>i.id===r.product_id)?.qty||0)/(r.qty+(best!.kind==='buy_get'?(r.gift_qty||0):0)))));
  add(best,saving);for(const r of rules){const line=remaining.find(i=>i.id===r.product_id)!;line.qty-=count*(r.qty+(best.kind==='buy_get'?(r.gift_qty||0):0));}sets.splice(sets.indexOf(best),1);
 }
 // Each leftover unit gets one item discount. Legacy group offers remain supported.
 const itemOffers=sorted.filter(p=>['items','special','group_fixed','group_percent'].includes(p.kind));
 while(itemOffers.length){let best:Promotion|null=null,saving=0,eligible:typeof remaining=[];
  for(const p of itemOffers){const candidates=remaining.filter(i=>i.qty>0&&(p.kind==='special'?i.id===p.product_id:productRules(p).some(r=>r.product_id===i.id)));let d:number|null;
   if(p.kind==='items'||p.kind==='special'){d=0;for(const line of candidates){const own=promotionDiscount(p,[line],subtotal,now);const other=itemOffers.filter(x=>x!==p&&(x.kind==='items'||x.kind==='special')).reduce((n,x)=>Math.max(n,promotionDiscount(x,[line],subtotal,now)||0),0);if(own!==null&&own>=other&&own>0)d+=own;}const selected=candidates.filter(line=>{const own=promotionDiscount(p,[line],subtotal,now)||0;return own>0&&itemOffers.every(x=>x===p||!['items','special'].includes(x.kind)||(promotionDiscount(x,[line],subtotal,now)||0)<=own);});if(d>saving){best=p;saving=d;eligible=selected;}}
   else {d=promotionDiscount(p,remaining,subtotal,now);if(d!==null&&d>saving){best=p;saving=d;eligible=candidates;}}
  }if(!best)break;add(best,saving);for(const line of eligible)line.qty=0;itemOffers.splice(itemOffers.indexOf(best),1);
 }
 // Basket thresholds and percentages always use the net after stages 1 and 2.
 const net=subtotal-amount;let tail:Promotion|null=null,extra=0;for(const p of sorted.filter(p=>['fixed','percent','stack_fixed','stack_percent'].includes(p.kind))){const d=promotionDiscount(p,items,net,now);if(d!==null&&d>extra){tail=p;extra=d;}}if(tail)add(tail,extra);
 const primary=chosen[0]?.promotion;const combined:Promotion|null=primary?{...primary,kind:'fixed',value:amount,minimum:0,name:chosen.map(x=>x.promotion.name).join(' + '),points_cost:0}:null;return {steps:chosen,discount:amount,promotion:combined};
}
