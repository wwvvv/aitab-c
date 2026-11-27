// ImgBed credentials are used only by this server-side adapter.
const fail=()=>Object.assign(new Error('图片服务暂时不可用'),{status:502});
const validPath=value=>typeof value==='string'&&value.length>0&&value.length<=1024&&!/[\\%?#\x00-\x20\x7f]/.test(value)&&value.split('/').every(x=>x&&x!=='.'&&x!=='..');
const number=(value,fallback,max)=>{if(value===undefined)return fallback;if(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>max)throw Error('IMGBED_CONFIG_INVALID');return Number(value);};
export function imgbedConfig(env){
 const origin=env.DDLI_LITE_IMGBED_ORIGIN,token=env.DDLI_LITE_IMGBED_TOKEN;
 if(!origin&&!token)return null;
 let url;try{url=new URL(origin);}catch{throw Error('IMGBED_CONFIG_INVALID');}
 if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||typeof token!=='string'||token.length<1||token.length>4096||/[\x00-\x20\x7f]/.test(token))throw Error('IMGBED_CONFIG_INVALID');
 const channel=env.DDLI_LITE_IMGBED_CHANNEL||'telegram';
 if(!['telegram','cfr2','s3','discord','huggingface','webdav'].includes(channel))throw Error('IMGBED_CONFIG_INVALID');
 const defaultName=env.DDLI_LITE_IMGBED_CHANNEL_NAME||'';
 const channels={};for(const purpose of ['wallpaper','icon','component']){const value=env['DDLI_LITE_IMGBED_CHANNEL_NAME_'+purpose.toUpperCase()]??defaultName;if(value&&(value.length>100||/[\x00-\x1f\x7f]/.test(value)))throw Error('IMGBED_CONFIG_INVALID');channels[purpose]=value;}
 return Object.freeze({origin,token,channel,channels,limitBytes:number(env.DDLI_LITE_IMGBED_LIMIT_BYTES,1073741824,Number.MAX_SAFE_INTEGER),maxFileBytes:number(env.DDLI_LITE_IMGBED_MAX_FILE_BYTES,10485760,14680064)});
}
export function createImgBed(config,{fetcher=fetch}={}){
 async function request(url,options={}){
  let response;try{response=await fetcher(url,{...options,headers:{...options.headers,Authorization:'Bearer '+config.token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw fail();}
  if(!response.ok||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw fail();
  const reader=response.body?.getReader();if(!reader)throw fail();const chunks=[];let size=0;
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1048576){await reader.cancel();throw fail();}chunks.push(part.value);}}catch{throw fail();}finally{reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail();}
 }
 return Object.freeze({
  async upload(bytes,name,purpose){
   if(!validPath(name)||name.includes('/')||!Object.hasOwn(config.channels,purpose))throw fail();
   const type={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'}[name.split('.').at(-1).toLowerCase()];if(!type)throw fail();
   const url=new URL('/upload',config.origin);url.searchParams.set('uploadChannel',config.channel);url.searchParams.set('autoRetry','false');url.searchParams.set('serverCompress','false');url.searchParams.set('uploadNameType','origin');url.searchParams.set('responseFormat','object');if(config.channels[purpose])url.searchParams.set('channelName',config.channels[purpose]);
   const form=new FormData();form.set('file',new Blob([bytes],{type}),name);const response=await request(url,{method:'POST',body:form});
   const result=Array.isArray(response)?response.length===1?response[0]:null:response;
   if(!result||typeof result!=='object'||typeof result.src!=='string'||!result.src.startsWith('/file/')||!validPath(result.src.slice(6)))throw fail();
   return {remotePath:result.src.slice(6),url:config.origin+result.src};
  },
  async remove(path){
   if(!validPath(path))throw fail();const url=new URL('/api/manage/delete/'+path.split('/').map(encodeURIComponent).join('/'),config.origin);const result=await request(url);
   if(result?.success!==true||result.fileId!==path||typeof result.existed!=='boolean')throw fail();return result.existed;
  },
  async list({start,count,search}){
   const url=new URL('/api/manage/list',config.origin);for(const [key,value] of Object.entries({start,count,search,recursive:'true'}))url.searchParams.set(key,String(value));const result=await request(url);
   if(!result||!Array.isArray(result.files)||!Number.isSafeInteger(result.totalCount)||result.totalCount<0||result.files.length>count)throw fail();
   const items=result.files.map(file=>{const path=file?.name,meta=file?.metadata;if(!validPath(path)||!meta||typeof meta!=='object')throw fail();const size=Number(meta['File-Size']||0),timestamp=Number(meta.TimeStamp||0);if(!Number.isSafeInteger(size)||size<0||!Number.isFinite(timestamp)||timestamp<0)throw fail();return {remotePath:path,name:path.split('/').at(-1),url:config.origin+'/file/'+path.split('/').map(encodeURIComponent).join('/'),size,channel:typeof meta.Channel==='string'?meta.Channel.slice(0,100):'',channelName:typeof meta.ChannelName==='string'?meta.ChannelName.slice(0,100):'',createdAt:timestamp?new Date(timestamp).toISOString():null};});
   return {items,total:result.totalCount,start,count,enabled:true};
  }
 });
}
