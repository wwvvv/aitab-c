import {verifyAccessJwt} from './security/access.mjs';
import openWorker from './open.mjs';
import {handleRequest} from './runtime.mjs';
import {applyOriginGateway,entryErrorResponse} from './origin-gateway.mjs';
import {injectPackageSdk,runtimeResponse} from './runtime/response.mjs';
import {readPublicPackage} from './runtime/published.mjs';
import {runtimeHeaders,runtimeOrigin,WEB_ENTRY_ORIGIN} from './runtime/domain.mjs';
import {PG_SMOKE_PATH,pgSmokeResponse} from './pg/smoke.mjs';

// Error responses contain no package bytes. Keep them isolated even when the
// runtime origin configuration itself is the reason the request failed.
const runtimeErrorHeaders={...runtimeHeaders({APP_ORIGIN:WEB_ENTRY_ORIGIN,APP_RUNTIME_DOMAIN:'https://app.aitab.de'}),'Cache-Control':'private, no-store'};

export default {
 async fetch(request,env,ctx){
  let isRuntime=false;
  try{
   const incoming = new URL(request.url);
   isRuntime=incoming.hostname==='app.aitab.de';
   if(!isRuntime&&env.APP_RUNTIME_DOMAIN)isRuntime=incoming.origin===new URL(env.APP_RUNTIME_DOMAIN).origin;
   if (env.ACCESS_JWKS_URL !== undefined) return new Response(null,{status:403,headers:isRuntime?runtimeErrorHeaders:{'Cache-Control':'no-store'}});
   if (incoming.hostname === 'aitab-s5.os-063.workers.dev') {
    try {
     await verifyAccessJwt({request,env});
    } catch {
     return new Response('Forbidden', {status:403,headers:isRuntime?runtimeErrorHeaders:{'Cache-Control':'no-store'}});
    }
   }
   const management=/^\/(?:dashboard|open\/api\/v1)(?:\/|$)/.test(incoming.pathname);
   if(incoming.origin==='https://open.aitab.de'){
    if(incoming.pathname==='/')return Response.redirect(new URL('/dashboard/',incoming),302);
    if(management)return openWorker.fetch(request,env);
    return new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
   }
   if(management)return new Response(null,{status:404,headers:isRuntime?runtimeErrorHeaders:{'Cache-Control':'no-store'}});
   if (isRuntime) {
    if (incoming.origin !== runtimeOrigin(env)) throw Error('Runtime host misconfigured');
    if(incoming.pathname.startsWith('/run/')) return new Response(null,{status:403,headers:runtimeErrorHeaders});
    return await runtimeResponse(request,env,async pathname=>{
     const asset=await readPublicPackage(env,pathname);
     return request.method==='HEAD' ? asset : injectPackageSdk(asset);
    });
   }
   const gateway=applyOriginGateway(request,env);
   const requestEnv=gateway.site?{...env,APP_ORIGIN:gateway.site.publicOrigin}:env;
   const path=new URL(gateway.request.url).pathname;
   if(path===PG_SMOKE_PATH)return await pgSmokeResponse(gateway.request,env);
   const raw=await handleRequest(gateway.request,requestEnv,ctx,gateway);
   const {site}=gateway;
   const desktop=raw.ok&&raw.headers.get('content-type')?.includes('text/html')&&['/','/newtab.html','/index.html','/app.html'].includes(path);
   // The root entry document may expire the retired desktop cookie.
   const expiredLegacyCookie=raw.headers.get('Set-Cookie');
   const response=site&&desktop
    ? new HTMLRewriter()
      .on('title',{element(e){e.setInnerContent(site.title);}})
      .on('meta[name="description"]',{element(e){e.setAttribute('content',site.description);}})
      .on('link[rel="icon"]',{element(e){e.setAttribute('href',site.icon);}})
      .on('head',{element(e){e.prepend(`<meta name="aitab-brand" content="${site.id}">`,{html:true});}})
      .transform(new Response(raw.body,{status:raw.status,headers:{'Content-Type':raw.headers.get('content-type'),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...(expiredLegacyCookie?{'Set-Cookie':expiredLegacyCookie}:{})}}))
    : raw;
   if(!desktop||!env.APP_RUNTIME_DOMAIN)return response;
   const target=new URL(runtimeOrigin(requestEnv)),host=new URL(requestEnv.APP_ORIGIN);
   const local=u=>u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname);
   if(!(target.origin==='https://app.aitab.de'||(local(host)&&local(target))))return response;
   return new HTMLRewriter().on('meta[http-equiv]',{element(el){
    if(el.getAttribute('http-equiv')?.toLowerCase()!=='content-security-policy')return;
    const policy=el.getAttribute('content')||'';
    el.setAttribute('content',policy.replace(/(^|;)(\s*frame-src\s+'self')(?=\s|;|$)/i,(_m,start,src)=>start+src+' '+target.origin));
   }}).transform(response);
  }
  catch(error){
   const response=entryErrorResponse(error);
   if(isRuntime)for(const [key,value] of Object.entries(runtimeErrorHeaders))response.headers.set(key,value);
   return response;
  }
 }
};
