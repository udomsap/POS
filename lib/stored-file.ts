export async function compactBytes(bytes:Uint8Array){
 const gzip=new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 if(gzip.length>=bytes.length)return {bytes,compressed:false};
 const restored=new Uint8Array(await new Response(new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 if(restored.length!==bytes.length||restored.some((v,i)=>v!==bytes[i]))throw new Error('File verification failed');
 return {bytes:gzip,compressed:true};
}
