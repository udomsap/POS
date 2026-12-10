import {earnedPoints,checkoutDiscount,type Promotion} from './rewards.ts';
export type LoyaltySettings={enabled:number;spend:number;points:number;version:number;redemption_enabled:number;discount_enabled:number;reward_enabled:number;same_sale_enabled:number;discount_value:number;discount_points?:number};
export const POINT_DISCOUNT_ID='points-discount';
export function discountForPoints(points:number,settings:LoyaltySettings){return Math.floor(points*settings.discount_value/(settings.discount_points||1));}
export function pointRedemption(points:number,settings:LoyaltySettings):Promotion{return {id:POINT_DISCOUNT_ID,name:`ใช้ ${points} แต้มเป็นส่วนลด`,kind:'redeem',value:discountForPoints(points,settings),points_cost:points,minimum:0,active:1,starts:null,ends:null,product_id:null,version:settings.version};}
export function spendablePoints(balance:number,total:number,settings:LoyaltySettings){return Math.max(0,balance+(settings.same_sale_enabled?earnedPoints(total,settings):0));}
// Feasibility falls monotonically as redemption grows, including earning cliffs.
export function maxDiscountPoints(balance:number,net:number,settings:LoyaltySettings){
 if(!settings.redemption_enabled||!settings.discount_enabled||settings.discount_value<=0||net<=0)return 0;
 const cap=Number((BigInt(net+1)*BigInt(settings.discount_points||1)-BigInt(1))/BigInt(settings.discount_value));
 let lo=0,hi=Math.min(1000000000,cap,spendablePoints(balance,net,settings));
 while(lo<hi){const mid=lo+Math.ceil((hi-lo)/2);if(mid<=spendablePoints(balance,net-discountForPoints(mid,settings),settings))lo=mid;else hi=mid-1;}return discountForPoints(lo,settings)>0?lo:0;
}
export function loyaltyCheckout(p:Promotion|null,r:Promotion|null,items:{id:string;price:number;qty:number}[],subtotal:number,manual:number,settings:LoyaltySettings|null,balance:number,now=Date.now()){
 const discounts=checkoutDiscount(p,r,items,subtotal,manual,now);if(!discounts)return null;
 const total=subtotal-discounts.total,earned=settings?earnedPoints(total,settings):0,spent=discounts.points;
 const enabled=!spent||!!settings?.redemption_enabled&&!!(r?.kind==='reward'||p?.kind==='reward'?settings.reward_enabled:settings.discount_enabled);
 const available=settings?spendablePoints(balance,total,settings):balance;
 return {...discounts,payable:total,earned,spent,available,balance:balance+earned-spent,valid:enabled&&spent<=available};
}
