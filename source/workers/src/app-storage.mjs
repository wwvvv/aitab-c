import {randomBytes} from 'node:crypto';
import {session,guardedBatch,fail} from './security.mjs';
import {readCookie,validCSRF} from '../../webos/ddli-api/src/lib/contracts.mjs';

const apps=new Set(['gallery','ai-image']);
const channels=new Set(['telegram','discord','huggingface','webdav','s3','cfr2']);
const encoder=new TextEncoder();
const json=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:data},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const view=row=>({revision:row.revision,enabled:!!row.enabled,origin:row.origin,channel:row.channel,channelName:row.channel_name,tokenConfigured:!!row.token_ciphertext});

export function createAppStorage({db,env={}}){
 function master(){
  const value=env.APP_STORAGE_KEY;
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw fail(503,'扩展存储密钥未配置');
  const bytes=Buffer.from(value,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==value)throw fail(503,'扩展存储密钥无效');
  return bytes;
 }
 async function key(appId){
  const material=await crypto.subtle.importKey('raw',master(),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode(appId),info:encoder.encode('aitab-app-storage-v1')},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }
 async function encrypt(appId,token){
  const iv=randomBytes(12),cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(appId)},await key(appId),encoder.encode(token));
  return JSON.stringify({version:1,iv:iv.toString('base64url'),ciphertext:Buffer.from(cipher).toString('base64url')});
 }
 async function decrypt(appId,value){
  try{
   const payload=JSON.parse(value);
   if(payload.version!==1||typeof payload.iv!=='string'||typeof payload.ciphertext!=='string')throw Error();
   const iv=Buffer.from(payload.iv,'base64url'),cipher=Buffer.from(payload.ciphertext,'base64url');
   if(iv.length!==12||cipher.length<17)throw Error();
   return new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(appId)},await key(appId),cipher));
  }catch(error){if(error.status===503)throw error;throw fail(503,'扩展存储凭证无法解密');}
 }
 function validOrigin(value){
  if(value==='')return true;
  try{
   const url=new URL(value),app=new URL(env.APP_ORIGIN);
   const local=app.protocol==='http:'&&['localhost','127.0.0.1'].includes(app.hostname);
   return value===url.origin&&!url.username&&!url.password&&(url.protocol==='https:'||local&&url.protocol==='http:'&&['imgbed','localhost','127.0.0.1'].includes(url.hostname));
  }catch{return false;}
 }
 async function body(request){
  if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))throw fail(415);
  const reader=request.body?.getReader();if(!reader)throw fail(400);
  const chunks=[];let size=0;
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16384){await reader.cancel();throw fail(413);}chunks.push(value);}
   const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
   return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch(error){if(error.status)throw error;throw fail(400);}finally{reader.releaseLock();}
 }
 async function resolve(appId){
  if(!apps.has(appId))throw fail(404);
  const row=await db.prepare('SELECT * FROM app_storage_settings WHERE app_id=?').bind(appId).first();
  if(!row)throw fail(503,'扩展存储配置不可用');
  if(!row.enabled)return null;
  if(!row.origin||!validOrigin(row.origin)||!channels.has(row.channel)||!row.token_ciphertext)throw fail(503,'扩展存储配置无效');
  return {enabled:true,origin:row.origin,channel:row.channel,channelName:row.channel_name,token:await decrypt(appId,row.token_ciphertext)};
 }
 async function handle(request){
  try{
   const url=new URL(request.url),match=/^\/dtab\/admin\/app-storage\/(gallery|ai-image)$/.exec(url.pathname);
   if(!match||url.search||url.hash)throw fail(404);
   if(!['GET','PUT'].includes(request.method))throw fail(405);
   const requestOrigin=request.headers.get('origin');
   if(url.origin!==env.APP_ORIGIN||requestOrigin&&requestOrigin!==env.APP_ORIGIN||request.method==='PUT'&&requestOrigin!==env.APP_ORIGIN||request.headers.get('sec-fetch-site')==='cross-site'||request.headers.get('x-dtab-client')!=='newtab-v1')throw fail(403);
   const token=readCookie(request.headers,'ddli_web_token');
   await session(db,token,{admin:true});
   if(request.method==='PUT'&&!validCSRF(request.headers.get('x-dtab-csrf'),token,env.CSRF_SECRET))throw fail(403);
   const appId=match[1];
   if(request.method==='GET'){
    const [result]=await guardedBatch(db,token,[db.prepare('SELECT * FROM app_storage_settings WHERE app_id=?').bind(appId)],{admin:true});
    if(!result.results.length)throw fail(503,'扩展存储配置不可用');
    return json(200,view(result.results[0]));
   }
   const input=await body(request);
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['expectedRevision','enabled','origin','channel','channelName','token','clearToken'].includes(k))||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||typeof input.enabled!=='boolean'||typeof input.origin!=='string'||input.origin.length>2048||!validOrigin(input.origin)||!channels.has(input.channel)||typeof input.channelName!=='string'||input.channelName.length>255||/[\x00-\x1f\x7f]/.test(input.channelName)||input.token!==undefined&&(typeof input.token!=='string'||input.token.length>4096||/[\x00-\x20\x7f]/.test(input.token))||input.clearToken!==undefined&&typeof input.clearToken!=='boolean'||input.clearToken&&input.token)throw fail(400,'扩展存储配置无效');
   const [currentResult]=await guardedBatch(db,token,[db.prepare('SELECT * FROM app_storage_settings WHERE app_id=?').bind(appId)],{admin:true});
   const current=currentResult.results[0];if(!current)throw fail(503,'扩展存储配置不可用');
   if(current.revision!==input.expectedRevision)throw fail(409,'配置已更改');
   let ciphertext=input.clearToken?null:current.token_ciphertext;
   if(input.token)ciphertext=await encrypt(appId,input.token);
   if(input.enabled){
    if(!input.origin||!ciphertext)throw fail(400,'启用时必须设置地址和 Token');
    await decrypt(appId,ciphertext);
   }
   const [result]=await guardedBatch(db,token,[db.prepare('UPDATE app_storage_settings SET enabled=?,origin=?,channel=?,channel_name=?,token_ciphertext=?,revision=revision+1 WHERE app_id=? AND revision=? RETURNING *').bind(Number(input.enabled),input.origin,input.channel,input.channelName,ciphertext,appId,input.expectedRevision)],{admin:true});
   if(!result.results.length)throw fail(409,'配置已更改');
   return json(200,view(result.results[0]));
  }catch(error){const status=[400,401,403,404,405,409,413,415,503].includes(error?.status)?error.status:500;return json(status,status===500?'扩展存储请求失败':error.message);}
 }
 return {handle,resolve};
}
