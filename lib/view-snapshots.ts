// Tab-local previews only. Every navigation still revalidates with the server.
const identity=(user:any)=>user?JSON.stringify([user.userId,user.role,user.roleName,[...(user.permissions||[])].sort()]):'';
export class ViewSnapshots<T>{
 private entries=new Map<string,{data:T;at:number}>();
 private owner='';
 clear(){this.entries.clear();this.owner='';}
 get(key:string,user:any,now=Date.now()):T|null{
  if(!identity(user)||identity(user)!==this.owner){this.clear();return null;}
  const entry=this.entries.get(key);
  if(!entry)return null;
  if(now-entry.at>30000){this.entries.delete(key);return null;}
  return entry.data;
 }
 put(key:string,data:T,user:any,now=Date.now()){
  const owner=identity(user);if(owner!==this.owner){this.clear();this.owner=owner;}
  if(!owner||!['history','reports','moves'].includes(key.split('|')[0]))return;
  this.entries.delete(key);this.entries.set(key,{data,at:now});
  while(this.entries.size>8)this.entries.delete(this.entries.keys().next().value!);
 }
}
