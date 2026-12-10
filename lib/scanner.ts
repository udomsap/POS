export type ScanState={code:string;seen:number};
export function acceptCameraCode(state:ScanState,code:string,now:number,force=false){const duplicate=!force&&state.code===code&&now-state.seen<1200;state.code=code;state.seen=now;return !duplicate;}
