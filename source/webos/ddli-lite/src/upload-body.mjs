// Upload deadlines apply only to network reads, not subsequent local processing.
export async function readUpload(body,limit,fail,missing,oversized){
 if(!body)throw fail(400,missing);
 const reader=body.getReader(),chunks=[];let size=0,timer;const deadline=Date.now()+120000;
 const timeout=()=>fail(408,'上传读取超时');
 try{
  for(;;){
   const remaining=deadline-Date.now();if(remaining<=0)throw timeout();
   const timedOut=new Promise((_,reject)=>{timer=setTimeout(()=>reject(timeout()),Math.min(15000,remaining));});
   let part;try{part=await Promise.race([reader.read(),timedOut]);}finally{clearTimeout(timer);}
   if(part.done)break;
   size+=part.value.byteLength;if(size>limit)throw fail(413,oversized);
   chunks.push(part.value);
  }
 }catch(error){
  try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}
  throw error;
 }finally{reader.releaseLock();}
 const out=new Uint8Array(size);let offset=0;for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}return out;
}
