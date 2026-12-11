import {can,type Permission} from './permissions.ts';
type User={userId:string;role:string;roleName?:string;permissions?:string[]};
export type DocumentPart='shipping.address'|'shipping.tracking'|'shipping.status'|'production'|'slips.replace'|'orders.edit';
export function canEditDocument(user:User,sale:{user_id:string},part:DocumentPart){return can(user,(part+'.all') as Permission)||(sale.user_id===user.userId&&can(user,(part+'.own') as Permission));}
export function canEditShipping(user:User,sale:{user_id:string}){return (['shipping.address','shipping.tracking','shipping.status'] as DocumentPart[]).some(p=>canEditDocument(user,sale,p));}
export function shippingChangesAllowed(user:User,sale:any,next:{address:string;tracking:string;shipped:boolean}){return (next.address===(sale.shipping_address||'')||canEditDocument(user,sale,'shipping.address'))&&(next.tracking===(sale.tracking||'')||canEditDocument(user,sale,'shipping.tracking'))&&(next.shipped===!!sale.shipped_at||canEditDocument(user,sale,'shipping.status'));}

export function shippingNeedsApproval(s:any,n:{address:string;tracking:string;shipped:boolean}){return ((!!s.shipping_address||!!(s.document_locks&1))&&s.shipping_address!==n.address)||((!!s.tracking||!!(s.document_locks&2))&&s.tracking!==n.tracking)||((!!s.shipped_at||!!(s.document_locks&4))&&!!s.shipped_at!==n.shipped);}
