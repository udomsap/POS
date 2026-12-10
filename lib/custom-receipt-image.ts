/// <reference types="vite/client" />
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc=workerUrl;

export async function renderCustomReceiptImage(url:string,signal:AbortSignal){
 const response=await fetch(url,{signal,cache:'no-store'});
 if(!response.ok)throw new Error('Custom PDF unavailable');
 const data=await response.arrayBuffer();
 signal.throwIfAborted();

 const loading=getDocument({data,stopAtErrors:true});
 const cancel=()=>{void loading.destroy().catch(()=>{});};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  const pdf=await loading.promise;
  const page=await pdf.getPage(1);
  const original=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:480/Math.max(original.width,original.height)});
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(viewport.width);
  canvas.height=Math.ceil(viewport.height);
  await page.render({canvas,viewport}).promise;
  return canvas.toDataURL('image/png');
 }finally{
  signal.removeEventListener('abort',cancel);
  if(!signal.aborted)await loading.destroy();
 }
}
