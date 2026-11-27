import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createAssetSettingsHandler({settings,origin,csrfSecret,cookieName='ddli_web_token'}){
 if(new URL(origin).origin!==origin||typeof csrfSecret!=='string'||csrfSecret.length<32)throw Error('Invalid asset settings handler configuration');
 return async request=>{
  try{
   const url=new URL(request.url);
   if(url.pathname!=='/dtab/admin/assets/settings')throw fail(404,'配置接口不存在');
   if(url.origin!==origin||url.search)throw fail(403,'请求来源或参数不正确');
   if(!['GET','PUT'].includes(request.method))throw fail(405,'请求方式不支持');
   const token=readCookie(request.headers,cookieName);if(!token)throw fail(401,'请先登录');
   let data;
   if(request.method==='GET')data=await settings.get(token);
   else{
    if(request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'||!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))throw fail(403,'请求校验失败，请刷新页面');
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))throw fail(415,'需要 JSON 格式');
    const reader=request.body?.getReader();if(!reader)throw fail(400,'缺少配置内容');const chunks=[];let size=0;
    try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>16384){await reader.cancel();throw fail(413,'配置内容过大');}chunks.push(part.value);}}finally{reader.releaseLock();}
    let input;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(400,'配置内容无效');}
    data=await settings.save(token,input);
   }
   return reply(200,{code:200,data});
  }catch(error){const status=[400,401,403,404,405,409,413,415,503].includes(error.status)?error.status:503;return reply(status,{code:status,msg:error.status?error.message:'存储配置暂时不可用'});}
 };
}
