import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
import {readUpload} from './upload-body.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>Response.json(data,{status,headers});
async function body(request,limit,upload=false){
 if(Number(request.headers.get('content-length')||0)>limit)throw fail(413,'请求内容过大');
 if(upload){const bytes=await readUpload(request.body,limit,fail,'缺少请求内容','请求内容过大');return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);}
 const reader=request.body?.getReader();if(!reader)throw fail(400,'缺少请求内容');const chunks=[];let size=0;
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>limit){await reader.cancel();throw fail(413,'请求内容过大');}chunks.push(part.value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}
export function createAssetsHandler({assets,admin,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const parsed=new URL(origin);if(parsed.origin!==origin||!(parsed.protocol==='https:'||allowLocal&&parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32)throw Error('Invalid assets configuration');
 return async request=>{
  try{
   const url=new URL(request.url),path=url.pathname,adminPath=path.startsWith('/dtab/admin/assets');
   const collection=path==='/dtab/assets'||path==='/dtab/admin/assets',remote=path==='/dtab/admin/assets/remote',uploads=path==='/dtab/admin/assets/uploads';
   const cleanup=/^\/dtab\/admin\/assets\/uploads\/([0-9a-f-]{36})\/cleanup$/i.exec(path);
   const match=/^\/dtab\/(admin\/)?assets\/([0-9a-f-]{36})$/i.exec(path);
   if(!collection&&!remote&&!uploads&&!cleanup&&!match)throw fail(404,'素材接口不存在');
   const methods=cleanup?['POST']:remote||uploads?['GET']:collection?(adminPath?['GET']:['GET','POST']):(adminPath?['DELETE']:['PATCH','DELETE']);
   if(!methods.includes(request.method))throw fail(405,'请求方式不支持');
   if(url.origin!==origin)throw fail(403,'请求来源不正确');
   const allowed=request.method==='GET'?(remote?['start','count','search']:uploads?['page','pageSize']:adminPath?['page','pageSize','owner','search','purpose']:['page','pageSize','search','purpose']):[];
   for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)throw fail(400,'查询参数无效');
   const token=readCookie(request.headers,cookieName);if(!token)throw fail(401,'请先登录');
   if(request.method!=='GET'&&(request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'||!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret)))throw fail(403,'请求校验失败，请刷新页面');
   if(adminPath)await admin.authorize(token);
   let data;
   if(remote)data=await assets.remoteList(token,url.searchParams);
   else if(uploads)data=await assets.uploads(token,url.searchParams);
   else if(cleanup){
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))throw fail(415,'需要 JSON 格式');
    let input;try{input=JSON.parse((await body(request,4096)).toString('utf8'));}catch(error){if(error.status)throw error;throw fail(400,'请求内容无效');}
    if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).some(key=>key!=='confirmMissing')||('confirmMissing' in input&&typeof input.confirmMissing!=='boolean'))throw fail(400,'确认参数无效');
    data=await assets.cleanup(token,cleanup[1],input.confirmMissing===true);
   }
   else if(collection&&request.method==='GET')data=await (adminPath?assets.adminList(token,url.searchParams):assets.list(token,url.searchParams));
   else if(collection){
    const contentType=request.headers.get('content-type')||'';if(!/^multipart\/form-data\s*;/i.test(contentType))throw fail(415,'请上传图片');
    const bytes=await body(request,assets.maxFileBytes+65536,true);let form;try{form=await new Request(request.url,{method:'POST',headers:{'content-type':contentType},body:bytes}).formData();}catch{throw fail(400,'上传内容无效');}
    if([...form.keys()].some(key=>!['file','purpose'].includes(key))||form.getAll('file').length!==1||form.getAll('purpose').length!==1)throw fail(400,'上传字段无效');
    const file=form.get('file'),purpose=form.get('purpose');if(!file||typeof file.arrayBuffer!=='function'||typeof file.name!=='string'||typeof purpose!=='string')throw fail(400,'上传字段无效');
    data=await assets.upload(token,{bytes:Buffer.from(await file.arrayBuffer()),name:file.name,purpose});
   }else if(request.method==='PATCH'){
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))throw fail(415,'需要 JSON 格式');
    let input;try{input=JSON.parse((await body(request,4096)).toString('utf8'));}catch(error){if(error.status)throw error;throw fail(400,'请求内容无效');}
    if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).length!==1||typeof input.favorite!=='boolean')throw fail(400,'收藏参数无效');
    data=await assets.favorite(token,match[2],input.favorite);
   }else data=await assets.remove(token,match[2],adminPath);
   return reply(200,{code:200,data});
  }catch(error){const status=[400,401,403,404,405,408,409,413,415,429,502,503].includes(error.status)?error.status:503;return reply(status,{code:status,msg:status===503&&!error.status?'素材服务暂时不可用':error.message});}
 };
}
