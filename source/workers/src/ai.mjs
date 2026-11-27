import {readCookie,validCSRF} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {session} from './security.mjs';

const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const reply=(status,value)=>new Response(JSON.stringify(value),{status,headers});
const failure=(status,code)=>reply(status,{error:{message:code,type:'ddli_ai_error',code}});

export function createAiHandler({db,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const base=new URL(origin);
 if(base.origin!==origin||!(base.protocol==='https:'||allowLocal&&base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32||!/^[A-Za-z0-9_]{1,64}$/.test(cookieName))throw Error('Invalid AI configuration');
 return async request=>{
  const url=new URL(request.url),path=url.pathname,isStatus=path==='/ddli-ai/v1/status'||path==='/dtab/ai/status';
  if(url.origin!==origin||url.search||url.hash||!isStatus&&path!=='/ddli-ai/v1/chat/completions')return failure(404,'AI_ROUTE_NOT_FOUND');
  if(request.method!==(isStatus?'GET':'POST'))return failure(405,'AI_METHOD_NOT_ALLOWED');
  const requestOrigin=request.headers.get('origin');
  if(requestOrigin&&requestOrigin!==origin||request.headers.get('sec-fetch-site')==='cross-site'||!isStatus&&requestOrigin!==origin||request.headers.get('x-dtab-client')!=='newtab-v1')return failure(403,'AI_ORIGIN_REJECTED');
  const token=readCookie(request.headers,cookieName);
  if(!token)return failure(401,'AI_AUTH_REQUIRED');
  if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))return failure(403,'AI_CSRF_REQUIRED');
  try{await session(db,token);}catch(error){return failure(error.status===401?401:502,error.status===401?'AI_AUTH_REQUIRED':'AI_AUTHORITY_UNAVAILABLE');}
  if(isStatus)return reply(200,{code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}});
  return failure(503,'AI_APP_NOT_ENABLED');
 };
}
