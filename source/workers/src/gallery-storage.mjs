import {fail} from './security.mjs';
import {readUpload} from '../../webos/ddli-lite/src/upload-body.mjs';

export async function bounded(body,limit,upload=false){
 if(upload)return readUpload(body,limit,fail,'请求内容为空','请求内容过大');
 if(!body)throw fail(400,'请求内容为空');const reader=body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw fail(413,'请求内容过大');}chunks.push(value);}}finally{reader.releaseLock();}
 const out=new Uint8Array(size);let at=0;for(const chunk of chunks){out.set(chunk,at);at+=chunk.length;}return out;
}
export function createGalleryStorage({env,fetchImpl}){
 function origin(){const valid=v=>typeof v==='string'&&v.length>=32&&v.length<=4096&&!/[\s\x00-\x1f\x7f]/.test(v);if(env.IMGBED_ORIGIN!=='https://cloud.aitab.de'||!valid(env.IMGBED_CONTROL_TOKEN)||!valid(env.IMGBED_API_TOKEN))throw fail(503,'存储服务未配置');return env.IMGBED_ORIGIN;}
 async function call(path,options,request){
  let res;try{res=await fetchImpl(new URL(path,origin()).href,{...options,redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(60000)])});}catch{throw fail(502,'存储服务连接失败');}
  if(res.status>=300&&res.status<400){await res.body?.cancel();throw fail(502,'存储服务响应无效');}return res;
 }
 async function json(res){try{const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(res.body,1024*1024)));if(!res.ok)throw Error();return data;}catch{throw fail(502,'存储服务响应无效');}}
 async function control(path,request,method='GET',body){const res=await call('/api/aitab/'+path,{method,headers:{Authorization:'Bearer '+env.IMGBED_CONTROL_TOKEN,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})},request);const result=await json(res);if(result?.code!==200)throw fail(502,'存储服务请求失败');return result.data;}
 async function resolve(channel,name,request){
  if(channel&&!['telegram','discord','huggingface'].includes(channel))throw fail(422,'请选择可用的私有存储渠道');
  const service=await control('service',request);if(!Array.isArray(service?.channels))throw fail(503,'存储渠道不可用');
  const type=channel||service.defaultChannel, selectedName=channel?name:service.defaultChannelName;
  if(!['telegram','discord','huggingface'].includes(type))throw fail(422,'请选择可用的私有存储渠道');
  const matches=service.channels.filter(c=>c.type===type&&c.enabled===true&&(!selectedName||c.name===selectedName));
  if(matches.length!==1||typeof matches[0].name!=='string'||!matches[0].name||type==='huggingface'&&matches[0].fields?.isPrivate!==true)throw fail(422,'请选择可用的私有存储渠道');
  return {channel:type,name:matches[0].name};
 }
 // A lost upload response can leave an upstream object without a known ID.
 // Never guess or bulk-delete such objects; retain the local error record for owner review.
 async function upload(bytes,type,name,channel,folder,request){
  const form=new FormData();form.append('file',new Blob([bytes],{type}),name);
  const query=new URLSearchParams({uploadChannel:channel.channel,channelName:channel.name,uploadFolder:folder,serverCompress:'false',autoRetry:'false'});
  const res=await call('/upload?'+query,{method:'POST',headers:{Authorization:'Bearer '+env.IMGBED_API_TOKEN},body:form},request);const data=await json(res),src=(Array.isArray(data)?data[0]:data)?.src;
  if(typeof src!=='string'||!src.startsWith('/file/')||src.includes('?')||src.includes('#'))throw fail(502,'文件上传响应无效');
  let id;try{id=src.slice(6).split('/').map(decodeURIComponent).join('/');}catch{throw fail(502,'文件上传响应无效');}
  if(!id.startsWith(folder+'/')||id.length>4096||/[\\\x00-\x1f\x7f]/.test(id)||id.split('/').some(p=>!p||p==='.'||p==='..'))throw fail(502,'文件上传响应无效');return id;
 }
 async function remove(id,request){const result=await control('files',request,'DELETE',{ids:[id]});return Array.isArray(result?.deleted)&&result.deleted.includes(id);}
 async function file(id,request){const res=await call('/file/'+id.split('/').map(encodeURIComponent).join('/'),{headers:{Authorization:'Bearer '+env.IMGBED_API_TOKEN}},request);if(!res.ok){await res.body?.cancel();throw fail(res.status===404?404:502,res.status===404?'文件不存在':'文件读取失败');}return res;}
 return {resolve,upload,remove,file};
}
