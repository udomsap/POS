export function isNewerBuild(running:unknown,remote:unknown){
  if(typeof running!=='string'||typeof remote!=='string'||!/^\d+$/.test(running)||!/^\d+$/.test(remote))return false;
  const before=Number(running),after=Number(remote);
  return Number.isSafeInteger(before)&&Number.isSafeInteger(after)&&after>before;
}

export function versionReloadUrl(href:string,version:string){
  const url=new URL(href);
  if(/^\d+$/.test(version))url.searchParams.set('_app',version);
  return url.href;
}
