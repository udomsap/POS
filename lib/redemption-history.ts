const itemDetail=(i:any)=>({name:i.name,qty:i.qty,...(typeof i.subcategory==='string'?{subcategory:i.subcategory}:{}),...(typeof i.size==='string'?{size:i.size}:{})});
export function redemptionHistory(s:any){
 let items:any[]=[];try{items=Array.isArray(s.items)?s.items:JSON.parse(s.items||'[]');}catch{}
 const gifts=items.filter(i=>i.reward).map(itemDetail);
 const kind=s.redemption_kind||(s.points_spent>0?(gifts.length?'reward':'discount'):'');
 return {...s,items:undefined,purchased_items:items.filter(i=>!i.reward).map(itemDetail),redemption_kind:kind,redemption_name:s.redemption_name||(kind==='reward'?gifts.map(i=>`${i.name} × ${i.qty}`).join(', '):kind==='discount'?'แลกแต้มเป็นส่วนลด':''),redemption_discount:s.redemption_kind?s.redemption_discount:kind==='discount'?null:0,reward_items:gifts};
}
