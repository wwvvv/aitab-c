import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
import {readerRoute,readerFailure as fail,READER_UPLOAD_LIMIT} from './reader-contract.mjs';
import {readUpload} from './upload-body.mjs';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>Response.json(data,{status,headers});
async function boundedBody(request,limit,upload=false){
 if(Number(request.headers.get('content-length')||0)>limit)throw fail(413,'文件过大');
 if(upload){const bytes=await readUpload(request.body,limit,fail,'缺少请求内容','文件过大');return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);}
 const stream=request.body?.getReader();if(!stream)throw fail(400,'缺少请求内容');
 const chunks=[];let size=0;
 try{for(;;){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>limit){await stream.cancel();throw fail(413,'文件过大');}chunks.push(value);}}finally{stream.releaseLock();}
 return Buffer.concat(chunks);
}
export function createReaderHandler({reader,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const parsed=new URL(origin);
 if(parsed.origin!==origin||!(parsed.protocol==='https:'||allowLocal&&parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32)throw Error('Invalid reader configuration');
 return async request=>{
  try{
   const url=new URL(request.url),route=readerRoute(url.pathname);
   if(!route)return reply(404,{code:404,msg:'阅读接口不存在'});
   if(!route.methods.includes(request.method))return reply(405,{code:405,msg:'请求方式不支持'});
   if(url.origin!==origin||url.search)throw fail(403,'请求来源不正确');
   const token=readCookie(request.headers,cookieName);if(!token)throw fail(401,'请先登录后使用书架');
   if(request.method!=='GET'&&(request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'||!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret)))throw fail(403,'请求校验失败，请刷新页面');
   let data;
   if(route.action==='file'){
    const file=await reader.file(token,route.id);
    return new Response(new Uint8Array(file.bytes),{headers:{...headers,'Content-Type':file.format==='epub'?'application/epub+zip':'application/octet-stream','Content-Length':String(file.bytes.length),'Content-Disposition':`attachment; filename="book.${file.format}"`}});
   }
   if(route.action==='books'&&request.method==='GET')data=await reader.list(token);
   else if(route.action==='books'){
    const contentType=request.headers.get('content-type')||'';
    if(!/^multipart\/form-data;/i.test(contentType))throw fail(415,'请上传 EPUB 或 TXT 文件');
    const body=await boundedBody(request,READER_UPLOAD_LIMIT,true);let form;
    try{form=await new Request(request.url,{method:'POST',headers:{'content-type':contentType},body}).formData();}catch{throw fail(400,'上传内容无效');}
    if([...form.keys()].some(k=>!['file','title','author'].includes(k))||form.getAll('file').length!==1||form.getAll('title').length>1||form.getAll('author').length>1)throw fail(400,'上传字段无效');
    const file=form.get('file');if(!file||typeof file.arrayBuffer!=='function'||typeof file.name!=='string')throw fail(400,'缺少书籍文件');
    const format=/\.(epub|txt)$/i.exec(file.name)?.[1].toLowerCase();
    if(!format)throw fail(400,'仅支持 EPUB 和 TXT');
    data=await reader.importBook(token,{format,title:form.get('title')||file.name.replace(/\.(epub|txt)$/i,''),author:form.get('author')||'',bytes:Buffer.from(await file.arrayBuffer())});
   }else if(route.action==='progress'||route.action==='lightread'){
    if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw fail(415,'需要 JSON 格式');
    let input;try{input=JSON.parse(await boundedBody(request,route.action==='lightread'?16384:8192));}catch(error){if(error.status)throw error;throw fail(400,'阅读进度格式不正确');}
    data=await (route.action==='lightread'?reader.saveLightRead(token,route.id,input):reader.saveProgress(token,route.id,input));
   }else data=await reader.remove(token,route.id);
   return reply(200,{code:200,data});
  }catch(error){
   if(error.code==='42P01')return reply(503,{code:503,msg:'阅读服务尚未完成初始化'});
   const status=[400,401,403,404,408,409,413,415,429].includes(error.status)?error.status:502;
   return reply(status,{code:status,msg:status===502?'阅读服务暂时不可用':error.message});
  }
 };
}
