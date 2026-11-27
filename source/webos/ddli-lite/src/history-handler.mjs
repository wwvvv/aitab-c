import {readCookie,validCSRF} from '../../ddli-api/src/lib/contracts.mjs';
import {parseHistoryCreate,parseHistoryRestore} from './history-protocol.mjs';
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const fail=status=>{throw {status};};
async function readBody(request){
 if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))fail(415);
 if(!request.body)fail(400);const reader=request.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384){await reader.cancel();fail(413);}chunks.push(value);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch(error){fail(error.status||400);}finally{reader.releaseLock();}
}
function only(input,keys){if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!keys.includes(k)))fail(400);}
function uuid(value){return parseHistoryCreate({requestId:value}).requestId;}
export function createHistoryHandler({history,origin,csrfSecret,cookieName='ddli_web_token',allowLocal=false}){
 const base=new URL(origin);
 if(base.origin!==origin||!(base.protocol==='https:'||allowLocal&&base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname))||typeof csrfSecret!=='string'||csrfSecret.length<32||!/^[a-zA-Z0-9_]{1,64}$/.test(cookieName))throw Error('Invalid history configuration');
 const paths=new Map(['list','create','preview','restore','receipt'].map(action=>['/dtab/history/'+action,action]));
 return async request=>{
  const url=new URL(request.url),action=paths.get(url.pathname);
  if(!action)return reply(404,{code:404,msg:'Route not implemented'});
  if(request.method!=='POST')return reply(405,{code:405,msg:'Method not allowed'});
  try{
   if(url.origin!==origin||url.search||request.headers.get('origin')!==origin||request.headers.get('x-dtab-client')!=='newtab-v1')fail(403);
   const token=readCookie(request.headers,cookieName);if(!token)fail(401);
   if(!validCSRF(request.headers.get('x-dtab-csrf'),token,csrfSecret))fail(403);
   const input=await readBody(request);let data;
   if(action==='create')data=await history.create(token,parseHistoryCreate(input));
   else if(action==='restore')data=await history.restore(token,parseHistoryRestore(input));
   else if(action==='list'){only(input,[]);data=await history.list(token);}
   else if(action==='receipt'){only(input,['requestId']);data=await history.receipt(token,uuid(input.requestId));}
   else{
    only(input,['snapshotId']);const preview=await history.preview(token,uuid(input.snapshotId)),s=preview.snapshot;
    // Preview describes scope; never send the full potentially large content
    // or old credentials/caches to the browser just to show a confirmation.
    data={snapshotId:preview.snapshotId,label:preview.label,reason:preview.reason,createdAt:preview.createdAt,expected:preview.expected,
     summary:{groups:s.desktop.navConfig.length,notes:s.notes.length,todos:s.apps.todo.length,todoFolders:s.apps.todoFolder.length}};
   }
   return reply(200,{code:200,data});
  }catch(error){const status=[400,401,403,404,409,413,415].includes(error.status)?error.status:502;
   return reply(status,{code:status,msg:status===409?'内容或操作状态已变化，请重新预览':status===404?'历史恢复点已不存在':'历史操作未完成，请核对后重试'});
  }
 };
}
