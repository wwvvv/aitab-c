import {session,fail} from './security.mjs';
import {readCookie,validCSRF} from '../../webos/ddli-api/src/lib/contracts.mjs';

const prefix='/dtab/admin/storage';
const jsonLimit=64*1024,uploadLimit=16*1024*1024+64*1024;
const types=new Set(['telegram','discord','huggingface','s3','webdav','cfr2']);
const methods={service:['GET'],channels:['POST','DELETE'],check:['POST'],files:['GET','DELETE'],directories:['GET'],'file-actions':['POST'],file:['GET'],upload:['POST']};
const queryKeys={service:[],channels:[],check:[],files:['page','pageSize','search','dir','channel','channelName','fileType','listType','accessStatus','label','includeTags','excludeTags','recursive','sort','order'],directories:[],'file-actions':[],file:['id','download'],upload:['channel','channelName','dir']};
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:data},{status,headers});
const tokenConfigured=value=>typeof value==='string'&&value.length>=32&&value.length<=4096&&!/[\s\x00-\x1f\x7f]/.test(value);

async function readJson(body,limit){
 if(!body)throw fail(400,'请求内容为空');
 const reader=body.getReader(),chunks=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw fail(413,'请求内容过大');}chunks.push(value);}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 }catch(error){if(error.status)throw error;throw fail(400,'请求内容无效');}finally{reader.releaseLock();}
}

function fileId(value){
 if(typeof value!=='string'||!value||value.length>4096||/[\\\x00-\x1f\x7f]/.test(value)||value.split('/').some(part=>!part||part==='.'||part==='..'))throw fail(400,'文件路径无效');
 return value;
}

export function createStorageManagement({db,env,fetchImpl=fetch}){
 function configured(){
  if(env.IMGBED_ORIGIN!=='https://cloud.aitab.de'||!tokenConfigured(env.IMGBED_CONTROL_TOKEN)||!tokenConfigured(env.IMGBED_API_TOKEN))throw fail(503,'存储服务未配置');
  return env.IMGBED_ORIGIN;
 }
 async function upstream(url,options,request){
  const response=await fetchImpl(url,{...options,redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(60000)])});
  if(response.status>=300&&response.status<400){await response.body?.cancel();throw fail(502,'存储服务返回了重定向');}
  return response;
 }
 async function control(route,url,request,input){
  const target=new URL('/api/aitab/'+route,configured());target.search=url.search;
  const response=await upstream(target.href,{method:request.method,headers:{Authorization:'Bearer '+env.IMGBED_CONTROL_TOKEN,...(input===undefined?{}:{'Content-Type':'application/json'})},...(input===undefined?{}:{body:JSON.stringify(input)})},request);
  let envelope;try{envelope=await readJson(response.body,1024*1024);}catch{throw fail(502,'存储服务响应无效');}
  if(!response.ok||envelope?.code!==200){
   const status=[400,404,405,409,413,415,422,429,503].includes(response.status)?response.status:502;
   const messages={400:'存储请求无效',404:'存储记录不存在',405:'请求方式不支持',409:'配置已变化或渠道仍在使用，请刷新后重试',413:'请求内容过大',415:'文件格式不支持',422:'渠道配置不完整',429:'请求过于频繁',503:'存储服务暂不可用',502:'存储服务请求失败'};
   throw fail(status,messages[status]);
  }
  return json(200,envelope.data);
 }
 async function serveFile(url,request){
  const id=fileId(url.searchParams.get('id')),target=new URL('/file/'+id.split('/').map(encodeURIComponent).join('/'),configured());
  const range=request.headers.get('Range');
  const response=await upstream(target.href,{headers:{Authorization:'Bearer '+env.IMGBED_API_TOKEN,...(range?{Range:range}:{})}},request);
  if(![200,206].includes(response.status)){
   await response.body?.cancel();throw fail(response.status===404?404:response.status===416?416:502,response.status===404?'文件不存在':'文件读取失败');
  }
  const contentType=(response.headers.get('Content-Type')||'application/octet-stream').split(';')[0].toLowerCase();
  const previewable=/^(?:image\/(?:png|jpeg|gif|webp|avif|apng|bmp)|(?:video|audio)\/[a-z0-9.+-]+)$/.test(contentType),download=url.searchParams.get('download')==='1'||!previewable;
  const filename=encodeURIComponent(id.split('/').at(-1)).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
  const resultHeaders=new Headers({...headers,'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store','Content-Type':contentType,'Content-Security-Policy':"default-src 'none'; sandbox",'X-Frame-Options':'DENY','Content-Disposition':`${download?'attachment':'inline'}; filename*=UTF-8''${filename}`,'Vary':'Cookie'});
  for(const name of ['Content-Length','Content-Range','Accept-Ranges']){const value=response.headers.get(name);if(value)resultHeaders.set(name,value);}
  return new Response(response.body,{status:response.status,headers:resultHeaders});
 }
 async function upload(url,request){
  if(!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('Content-Type')||''))throw fail(415,'请选择文件');
  const channel=url.searchParams.get('channel'),channelName=url.searchParams.get('channelName'),directory=url.searchParams.get('dir')||'';
  if(!types.has(channel)||!channelName||channelName.length>255||/[\x00-\x1f\x7f]/.test(channelName))throw fail(400,'请选择存储渠道');
  if(directory)fileId(directory);
  const length=request.headers.get('Content-Length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>uploadLimit))throw fail(413,'文件不能超过 16 MiB');
  if(!request.body)throw fail(400,'请选择文件');
  const target=new URL('/upload',configured());
  target.search=new URLSearchParams({uploadChannel:channel,channelName,uploadFolder:directory,serverCompress:'false',autoRetry:'false'}).toString();
  let exceeded=false,total=0;
  const body=request.body.pipeThrough(new TransformStream({transform(chunk,controller){total+=chunk.byteLength;if(total>uploadLimit){exceeded=true;controller.error(new Error('Upload limit'));return;}controller.enqueue(chunk);}}));
  let response;
  try{response=await upstream(target.href,{method:'POST',headers:{Authorization:'Bearer '+env.IMGBED_API_TOKEN,'Content-Type':request.headers.get('Content-Type')},body,duplex:'half'},request);}catch(error){if(exceeded)throw fail(413,'文件不能超过 16 MiB');throw error;}
  if(exceeded){await response.body?.cancel();throw fail(413,'文件不能超过 16 MiB');}
  if(!response.ok){await response.body?.cancel();throw fail(response.status===413?413:502,response.status===413?'文件不能超过 16 MiB':'文件上传失败');}
  let result;try{result=await readJson(response.body,64*1024);}catch{throw fail(502,'文件上传响应无效');}
  const saved=Array.isArray(result)?result[0]:result;
  if(typeof saved?.src!=='string'||!saved.src.startsWith('/file/'))throw fail(502,'文件上传响应无效');
  return json(200,{uploaded:true});
 }
 async function handle(request){
  try{
   const url=new URL(request.url),route=url.pathname.slice(prefix.length+1);
   if(!url.pathname.startsWith(prefix+'/')||!Object.hasOwn(methods,route))throw fail(404);
   if(!methods[route].includes(request.method))throw fail(405);
   const write=request.method!=='GET',requestOrigin=request.headers.get('Origin');
   if(url.origin!==env.APP_ORIGIN||requestOrigin&&requestOrigin!==env.APP_ORIGIN||write&&requestOrigin!==env.APP_ORIGIN||request.headers.get('Sec-Fetch-Site')==='cross-site'||route!=='file'&&request.headers.get('X-Dtab-Client')!=='newtab-v1')throw fail(403);
   const token=readCookie(request.headers,'ddli_web_token');await session(db,token,{admin:true});
   if(write&&!validCSRF(request.headers.get('X-Dtab-CSRF'),token,env.CSRF_SECRET))throw fail(403);
   for(const key of url.searchParams.keys())if(!queryKeys[route].includes(key)||url.searchParams.getAll(key).length!==1)throw fail(400,'查询参数无效');
   if(route==='file')return await serveFile(url,request);
   if(route==='upload')return await upload(url,request);
   let input;
   if(write){
    if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('Content-Type')||''))throw fail(415,'请求格式无效');
    input=await readJson(request.body,jsonLimit);if(!input||typeof input!=='object'||Array.isArray(input))throw fail(400,'请求内容无效');
   }
   return await control(route,url,request,input);
  }catch(error){
   const status=[400,401,403,404,405,409,413,415,416,422,429,502,503].includes(error?.status)?error.status:502;
   return json(status,error?.status?error.message:'存储服务连接失败');
  }
 }
 return {handle};
}
