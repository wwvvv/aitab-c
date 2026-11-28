import {publicHealthzResponse,shouldExposeHealthzDetails} from './origin-gateway.mjs';
import {privacyPage} from './privacy.mjs';
import largeAssets from '../../../artifacts/workers/large-assets.json' with {type: 'json'};
import initialDesktop from '../../../artifacts/workers/default-desktop.json' with {type:'json'};
import {createTemplate,templatePaths} from '../../webos/ddli-lite/src/template.mjs';
import {createRestoredTranslateHandler} from '../../webos/ddli-lite/src/itab-2331-restored-utilities.mjs';
import {serveRuntimeAsset} from './runtime-assets.mjs';
import {createLiveAssets,isLiveAssetPath} from './aitab-assets-live.mjs';
import {createBingAssets,isBingAssetPath} from './bing-assets.mjs';
import {healthReport} from './health.mjs';
import {createPgApi} from './pg/router.mjs';
import {createAdminApi} from './pg/admin-router.mjs';
import {createPublicReads} from './public-reads.mjs';

const json=(status,data)=>Response.json(status===200?{code:200,data}:{code:status,msg:data},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const defaultTemplate=createTemplate(initialDesktop);
const publicAdapters=new Map();
async function publicFetch(input,options){
 const strict=options?.redirect==='error';
 const response=await fetch(input,strict?{...options,redirect:'manual'}:options);
 if(strict&&[301,302,303,307,308].includes(response.status)){await response.body?.cancel();throw TypeError('PUBLIC_REDIRECT_REJECTED');}
 return response;
}

// Legacy desktop cookies are stripped for remaining public requests.
const LEGACY_SESSION_COOKIE='ddli_web_token';
const legacyCookieExpired=(path,secure)=>`${LEGACY_SESSION_COOKIE}=; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=0${secure?' Secure':''}`;

// A present old cookie is removed before surviving handlers; all others remain.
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

const runtimeAssets=new Map(Object.entries(largeAssets).flatMap(([path,asset])=>[[path,asset],['/'+asset.key,asset]]));
export async function handleRequest(request,env,ctx,gateway={closed:true,authenticated:false}){
 const origin=env.APP_ORIGIN,base=new URL(origin),url=new URL(request.url),path=url.pathname;
 const allowLocal=base.protocol==='http:'&&['127.0.0.1','localhost'].includes(base.hostname);
 if(base.origin!==origin||(!allowLocal&&base.protocol!=='https:')||typeof env.CSRF_SECRET!=='string'||env.CSRF_SECRET.length<32)throw Error('WORKER_CONFIGURATION_INVALID');
 const isCdn=!!env.PUBLIC_ASSET_ORIGIN&&url.origin===env.PUBLIC_ASSET_ORIGIN;
 if(url.origin!==origin&&!isCdn)return json(403,'请求来源不正确');
 // These retired APIs must return 404 before cookie processing or any handler.
 if(path==='/dtab'||path.startsWith('/dtab/')||path==='/ddli-ai/v1'||path.startsWith('/ddli-ai/v1/'))return json(404,'请求不存在');
 // From here on the request carries no legacy identity. Anything below may still
 // serve anonymous public reads, but no protected legacy route can resolve it.
 request=withoutLegacySession(request);
 const clearsLegacyCredential=path==='/';
 if(isLiveAssetPath(path))return createLiveAssets()(request);
 if(isBingAssetPath(path))return createBingAssets()(request);
 // The bundled front end would post usage events to a third-party endpoint.
 // The build points them here, where they are acknowledged and dropped.
 if(path==='/ddli.cn/analytics/collect')return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 if(path==='/privacy'&&!isCdn)return privacyPage({local:allowLocal});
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
 // Platform API entries. Every response carries exact-origin CORS headers and
 // every mutating request must pass Origin + Sec-Fetch-Site + double-submit token.
 // The management surface is separate: Access verification runs before RBAC.
 if(path.startsWith('/open/api/v1/')){
  return createAdminApi({env,csrfSecret:env.CSRF_SECRET})(request);
 }
 if(path.startsWith('/api/v1/')){
  return createPgApi({env,csrfSecret:env.CSRF_SECRET})(request);
 }
 if(path==='/translate/text')return createRestoredTranslateHandler({fetcher:publicFetch})(request);
 if(templatePaths.has(path))return defaultTemplate.handle(request);
 // Keep public weather/Bing/native reads alive without constructing legacy D1 services.
 let adapter=publicAdapters.get(origin);
 if(!adapter){adapter=createPublicReads({origin,fetchImpl:publicFetch});publicAdapters.set(origin,adapter);}
 const publicRead=await adapter(request);
 if(publicRead)return publicRead;
 const retiredClient=/^\/(admin|memora|lightread)(\/.*)?$/.exec(path);
 if(retiredClient){
  const tail=retiredClient[2]||'';
  if(tail==='')return Response.redirect(origin+`/${retiredClient[1]}/`,308);
  if(tail==='/')url.pathname=`/${retiredClient[1]}/index.html`;
  else if(tail!=='/index.html')return json(404,'请求不存在');
 }
 if(path==='/')url.pathname='/newtab.html';
 const served=await env.ASSETS.fetch(new Request(url,request));
 return clearsLegacyCredential?expireLegacySession(served,base.protocol==='https:'):served;
}
