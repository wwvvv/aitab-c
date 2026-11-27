import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
import {parseSyncQuery,parseSyncWrite} from './sync-protocol.mjs';

const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const fail=status=>{throw {status};};
async function readBody(request){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415);
 if(!request.body)fail(400);
 const reader=request.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32*1024*1024){await reader.cancel();fail(413);}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch(error){fail(error.status||400);}finally{reader.releaseLock();}
}
export function createSyncHandler({sync,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const base=new URL(origin);
 if(base.origin!==origin||!(base.protocol==='https:'||allowLocal&&base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32||!/^[a-zA-Z0-9_]{1,64}$/.test(cookieName))throw Error('Invalid sync configuration');
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/dtab/sync')return reply(404,{code:404,msg:'Route not implemented'});
  if(!['GET','POST'].includes(request.method))return reply(405,{code:405,msg:'Method not allowed'});
  try{
   if(url.origin!==origin||request.headers.get('x-dtab-client')!=='newtab-v1')fail(403);
   const token=readCookie(request.headers,cookieName);if(!token)fail(401);
   if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))fail(403);
   let data;
   if(request.method==='GET')data=await sync.read(token,parseSyncQuery(url.searchParams));
   else{
    if(url.search||request.headers.get('origin')!==origin)fail(403);
    data=await sync.write(token,parseSyncWrite(await readBody(request)));
   }
   return reply(200,{code:200,data});
  }catch(error){const status=[400,401,403,409,413,415].includes(error.status)?error.status:502;
   return reply(status,{code:status,msg:status===409?'云端内容已变化，请重新同步':'云端同步请求未完成'});
  }
 };
}
