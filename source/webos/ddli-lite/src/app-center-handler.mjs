import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
import {appCenterStatsRoute,appCenterKey,appCenterRating,appCenterFailure as fail} from './app-center-stats-contract.mjs';

const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>Response.json(data,{status,headers});
async function body(request){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw fail(415,'需要 JSON 格式');
 if(Number(request.headers.get('content-length')||0)>1024)throw fail(413,'请求内容过大');
 const stream=request.body?.getReader();if(!stream)throw fail(400,'缺少请求内容');
 const chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await stream.read();if(done)break;size+=value.byteLength;if(size>1024){await stream.cancel();throw fail(413,'请求内容过大');}chunks.push(value);}
 }finally{stream.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(400,'请求内容格式不正确');}
}
export function createAppCenterHandler({stats,applications,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const parsed=new URL(origin);
 if(parsed.origin!==origin||!(parsed.protocol==='https:'||allowLocal&&parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32)throw Error('Invalid app center configuration');
 return async request=>{
  try{
   const url=new URL(request.url),route=appCenterStatsRoute(url.pathname);
   if(!route)return reply(404,{code:404,msg:'应用中心接口不存在'});
   if(!route.methods.includes(request.method))return reply(405,{code:405,msg:'请求方式不支持'});
   if(url.origin!==origin||url.search)throw fail(403,'请求来源不正确');
   const token=readCookie(request.headers,cookieName);
   if(request.method!=='GET'&&(request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1'))throw fail(403,'请求校验失败，请刷新页面');
   const csrf=request.headers.get('x-dtab-csrf');
   if(route.action==='rating'){
    if(!token)throw fail(401,'请先登录后评分');
    if(!validCSRF(csrf,token,csrfSecret))throw fail(403,'请求校验失败，请刷新页面');
   }
   if(route.action==='adds'&&csrf&&(!token||!validCSRF(csrf,token,csrfSecret)))throw fail(403,'请求校验失败，请刷新页面');
   let data;
   if(route.action==='catalog')data=await applications.publicCatalog();
   else if(route.action==='stats')data=await stats.summary(token);
   else{
    const input=await body(request),fields=route.action==='adds'||request.method==='DELETE'?['key']:['key','rating'];
    if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==fields.length||Object.keys(input).some(key=>!fields.includes(key)))throw fail(400,'请求字段无效');
    const key=appCenterKey(input.key).key;
    data=route.action==='adds'?await stats.addApp(key,csrf?token:undefined):request.method==='DELETE'?await stats.removeRating(token,key):await stats.rate(token,key,appCenterRating(input.rating));
   }
   return reply(200,{code:200,data});
  }catch(error){
   if(error.code==='42P01')return reply(503,{code:503,msg:'应用中心服务尚未完成初始化'});
   const status=[400,401,403,404,409,413,415,429].includes(error.status)?error.status:502;
   return reply(status,{code:status,msg:status===502?'应用中心服务暂时不可用':error.message});
  }
 };
}
