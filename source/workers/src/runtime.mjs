import {publicHealthzResponse,shouldExposeHealthzDetails} from './origin-gateway.mjs';
import {authorizePublicProxy,cachedPublicProxy} from './public-proxy-policy.mjs';

import {privacyPage} from './privacy.mjs';
import largeAssets from '../../../artifacts/workers/large-assets.json' with {type:'json'};
import {createTemplate,templatePaths} from '../../webos/ddli-lite/src/template.mjs';
import {createRestoredTranslateHandler} from '../../webos/ddli-lite/src/itab-2331-restored-utilities.mjs';
import {serveRuntimeAsset} from './runtime-assets.mjs';
import {createLiveAssets,isLiveAssetPath} from './aitab-assets-live.mjs';
import {mirroredAssetPath} from './icon-map.mjs';
import {createBingAssets,isBingAssetPath} from './bing-assets.mjs';
import {healthReport} from './health.mjs';
import {createPgApi} from './pg/router.mjs';
import {createPublicReads} from './public-reads.mjs';
import {createPublicCatalog} from './public-catalog.mjs';

import {serveCreatorMedia} from './pg/creator-media.mjs';
const templateCache=new WeakMap(),publicAdapters=new WeakMap(),publicCatalogs=new WeakMap();
const json=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:data},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function staticJson(env,path){
 const response=await env.ASSETS.fetch(new Request('https://assets.invalid/__worker/'+path));
 if(!response.ok)throw Error('STATIC_RUNTIME_ASSET_UNAVAILABLE');
 return response.json();
}
async function defaultTemplate(env){
 let value=templateCache.get(env.ASSETS);
 if(!value){value=createTemplate(await staticJson(env,'default-desktop.json'));templateCache.set(env.ASSETS,value);}
 return value;
}
const runtimeAssets=new Map(Object.entries(largeAssets).flatMap(([path,asset])=>[[path,asset],['/'+asset.key,asset]]));
function isWorkerDataPath(path){
 for(let i=0;i<3;i++){
  if(path.startsWith('/__worker/')||['/public-catalog.json','/default-desktop.json','/large-assets.json','/icon-map.json'].includes(path))return true;
  try{const decoded=decodeURIComponent(path);if(decoded===path)return false;path=decoded;}catch{return false;}
 }
 return path.startsWith('/__worker/');
}
async function publicFetch(input,options){
 const strict=options?.redirect==='error';
 const response=await fetch(input,strict?{...options,redirect:'manual'}:options);
 if(strict&&[301,302,303,307,308].includes(response.status)){await response.body?.cancel();throw TypeError('PUBLIC_REDIRECT_REJECTED');}
 return response;
}

// Legacy desktop cookies are stripped for remaining public requests.
const LEGACY_SESSION_COOKIE='ddli_web_token';
const legacyCookieExpired=(path,secure)=>`${LEGACY_SESSION_COOKIE}=; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=0${secure?' Secure':''}`;

function hasLegacySession(request){
 return (request.headers.get('Cookie')||'').split(';').some(part=>part.trim().split('=',1)[0]===LEGACY_SESSION_COOKIE);
}

function withoutLegacySession(request){
 const raw=request.headers.get('Cookie');
 if(!raw)return request;
 const parts=raw.split(';').map(part=>part.trim()).filter(Boolean);
 const kept=parts.filter(part=>part.slice(0,part.indexOf('=')).trim()!==LEGACY_SESSION_COOKIE);
 if(kept.length===parts.length)return request;
 const headers=new Headers(request.headers);
 if(kept.length)headers.set('Cookie',kept.join('; '));else headers.delete('Cookie');
 return new Request(request,{headers});
}


// `/` is the only entry document that clears the retired desktop cookie.
function expireLegacySession(response,secure){
 if(!(response instanceof Response))return response;
 const headers=new Headers(response.headers);
 headers.append('Set-Cookie',legacyCookieExpired('/',secure));
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

export async function handleRequest(request,env,ctx,gateway={closed:true,authenticated:false}){
 const origin=env.APP_ORIGIN,base=new URL(origin),url=new URL(request.url),path=url.pathname;
 const allowLocal=base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname);
 if(base.origin!==origin||(!allowLocal&&base.protocol!=='https:')||typeof env.CSRF_SECRET!=='string'||env.CSRF_SECRET.length<32)throw Error('WORKER_CONFIGURATION_INVALID');
 const isCdn=!!env.PUBLIC_ASSET_ORIGIN&&url.origin===env.PUBLIC_ASSET_ORIGIN;
 if(url.origin!==origin&&!isCdn)return json(403,'请求来源不正确');
 // These retired APIs must return 404 before cookie processing or any handler.
 if(path==='/dtab'||path.startsWith('/dtab/')||path==='/ddli-ai/v1'||path.startsWith('/ddli-ai/v1/'))return json(404,'请求不存在');
 // From here on the request carries no legacy identity.
 const hadLegacySession=hasLegacySession(request);
 const cacheRequest=request;
 request=withoutLegacySession(request);
 const clearsLegacyCredential=path==='/';
 if(isLiveAssetPath(path)){
  const denied=await authorizePublicProxy(cacheRequest,env,base.origin);
  if(denied)return denied;
  return createLiveAssets({proxy:env.PUBLIC_PROXY,findMirror:target=>mirroredAssetPath(target,env)})(request);
 }
 if(isBingAssetPath(path)){
  const denied=await authorizePublicProxy(cacheRequest,env,base.origin);
  if(denied)return denied;
  return createBingAssets()(request);
 }
 // The bundled front end would post usage events to a third-party endpoint.
 // The build points them here, where they are acknowledged and dropped.
 if(path==='/ddli.cn/analytics/collect')return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 if(path==='/privacy'&&!isCdn)return privacyPage({local:allowLocal});
 if(isWorkerDataPath(path))return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
 if(runtimeAssets.has(url.pathname))return serveRuntimeAsset(request,env,ctx,runtimeAssets.get(url.pathname));
 if(path.startsWith('/ddli.cn/'))return env.ASSETS.fetch(new Request(url,request));
 if(path==='/healthz'){
  if(!shouldExposeHealthzDetails(gateway,allowLocal))return publicHealthzResponse();
  // Any failing layer returns 503 so callers never treat a dead PostgreSQL
  // backend as healthy.
  const report=await healthReport({env});
  return Response.json(
   {code:report.ok?200:503,data:{ok:report.ok,runtime:'workers',database:report.postgres.ok,storage:!!env.PUBLIC_FILES&&!!env.PRIVATE_FILES,layers:report}},
   {status:report.ok?200:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(isCdn)return json(403,'此来源仅支持公开资源');
 if(path.startsWith('/creator/media/')){
  const match=path.match(/^\/creator\/media\/([a-z][a-z0-9.-]{2,95})\/([^/]+)\/(icon|cover)\/([a-f0-9]{64})\.webp$/);
  if(!match||request.method!=='GET')return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
  return serveCreatorMedia(env,{appId:match[1],releaseId:match[2],slot:match[3],digest:match[4]});
 }
 // Platform API entries. Every response carries exact-origin CORS headers and
 // every mutating request must pass Origin + Sec-Fetch-Site + double-submit token.
 if(path.startsWith('/api/v1/')){
  const response=await createPgApi({env,csrfSecret:env.CSRF_SECRET})(request);
  if(path!=='/api/v1/auth/session'&&!/^\/api\/v1\/(?:files|uploads)(?:\/|$)/.test(path))return response;
  const headers=new Headers(response.headers);
  headers.set('Cache-Control','private, no-store');
  return new Response(response.body,{status:response.status,headers});
 }
 if(path==='/translate/text'){
  const denied=await authorizePublicProxy(cacheRequest,env,base.origin);
  if(denied)return denied;
  return createRestoredTranslateHandler({fetcher:publicFetch})(request);
 }
 if(templatePaths.has(path))return (await defaultTemplate(env)).handle(request);
 // Keep public weather/Bing/native reads alive without constructing legacy D1 services.
 let adapters=publicAdapters.get(env.ASSETS);
 if(!adapters){adapters=new Map();publicAdapters.set(env.ASSETS,adapters);}
 let adapter=adapters.get(origin);
 if(!adapter){
  let catalog=publicCatalogs.get(env.ASSETS);
  if(!catalog){catalog=createPublicCatalog(env);publicCatalogs.set(env.ASSETS,catalog);}
  adapter=createPublicReads({origin,fetchImpl:publicFetch,catalog,env});adapters.set(origin,adapter);
 }
 if(adapter.paths.has(path)){
  const denied=await authorizePublicProxy(cacheRequest,env,base.origin);
  if(denied)return denied;
  const result=await cachedPublicProxy(cacheRequest,env,()=>adapter(request));
  if(result)return result;
 }
 if(path==='/admin')return Response.redirect(origin+'/admin/',308);
 if(path==='/admin/')url.pathname='/admin/index.html';
 else if(path.startsWith('/admin/')&&path!=='/admin/index.html')return json(404,'请求不存在');
 const embeddedApp=/^\/(lightread|memora)(\/.*)?$/.exec(path);
 let embeddedDocument=false;
 if(embeddedApp){
  const [,app,tail]=embeddedApp;
  if(!tail)return Response.redirect(origin+`/${app}/${url.search}`,308);
  if(request.method!=='GET'&&request.method!=='HEAD')return json(405,'请求方法不正确');
  if(tail==='/'||tail==='/index.html'){
   url.pathname=`/${app}/index.html`;
   embeddedDocument=true;
  }else if(app==='memora'&&!/^\/(?:_nuxt\/|fonts\/|[^/]+$)/.test(tail)||/\.html?$/i.test(tail))return json(404,'请求不存在');
 }
 if(path==='/creator')return Response.redirect(origin+'/creator/',308);
 if(path==='/creator/')url.pathname='/creator/index.html';
 else if(/^\/creator\/(?:home|agreement|preview\/[A-Za-z0-9_-]+|apps\/[a-z0-9.-]+\/(?:upload|status|releases\/[A-Za-z0-9._-]+))$/.test(path))url.pathname='/creator/index.html';
 if(path==='/')url.pathname='/newtab.html';
 const assetRequest=new Request(url,request);
 const desktopDocument=['/newtab.html','/index.html','/app.html'].includes(url.pathname);
 const creatorDocument=url.pathname==='/creator/index.html';
 if(desktopDocument||creatorDocument||embeddedDocument){
  assetRequest.headers.delete('If-None-Match');
  assetRequest.headers.delete('If-Modified-Since');
 }
 let served=await env.ASSETS.fetch(assetRequest);
 if((desktopDocument||creatorDocument||embeddedDocument)&&served.ok){
  const headers=new Headers(served.headers);
  headers.delete('ETag');headers.delete('Last-Modified');headers.set('Cache-Control',creatorDocument||embeddedDocument?'private, no-store':'private, no-cache');
  served=new Response(served.body,{status:served.status,headers});
 }else if(served.status===200&&(/^\/(?:chunks|aitab-assets|webfont)\/sha256-[a-f0-9]{64}\.(?:js|webp|woff2?)$/.test(path)||/^\/creator\/assets\/sha256-[a-f0-9]{64}\.(?:js|css|svg|woff2?)$/.test(path))){
  const headers=new Headers(served.headers);
  headers.set('Cache-Control','public, max-age=31536000, immutable');
  served=new Response(served.body,{status:served.status,headers});
 }else if(path==='/lightread/sw.js'){
  const headers=new Headers(served.headers);
  headers.set('Cache-Control','no-store');
  served=new Response(served.body,{status:served.status,headers});
 }else if(path.startsWith('/creator/assets/')){
  const headers=new Headers(served.headers);
  headers.set('Cache-Control','no-cache');
  served=new Response(served.body,{status:served.status,headers});
 }
 return clearsLegacyCredential?expireLegacySession(served,base.protocol==='https:'):served;
}
