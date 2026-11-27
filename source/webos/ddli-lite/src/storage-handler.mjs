import {readCookie} from '../../ddli-api/src/lib/contracts.mjs';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const reply=(status,data)=>Response.json(data,{status,headers});
export function createStorageHandler({storage,origin,cookieName='ddli_web_token',allowLocal=false}){
 const parsed=new URL(origin);
 if(parsed.origin!==origin||!(parsed.protocol==='https:'||allowLocal&&parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname)))throw Error('Invalid storage configuration');
 return async request=>{
  try{
   const url=new URL(request.url);
   if(url.pathname!=='/dtab/storage')return reply(404,{code:404,msg:'存储接口不存在'});
   if(request.method!=='GET')return reply(405,{code:405,msg:'请求方式不支持'});
   if(url.origin!==origin||url.search)return reply(403,{code:403,msg:'请求来源不正确'});
   const token=readCookie(request.headers,cookieName);
   if(!token)return reply(401,{code:401,msg:'请先登录'});
   return reply(200,{code:200,data:await storage.usage(token)});
  }catch(error){
   if(error.code==='42P01')return reply(503,{code:503,msg:'存储服务尚未完成初始化'});
   const status=error.status===401?401:502;
   return reply(status,{code:status,msg:status===401?'请先登录':'存储服务暂时不可用'});
  }
 };
}
