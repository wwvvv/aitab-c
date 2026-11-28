import {verifyAccessJwt} from './security/access.mjs';
import {handleRequest} from './runtime.mjs';
import {applyOriginGateway,entryErrorResponse} from './origin-gateway.mjs';
import {injectPackageSdk,runtimeResponse} from './runtime/response.mjs';
import {readPublicPackage} from './runtime/published.mjs';
import {runtimeOrigin} from './runtime/domain.mjs';
import {PG_SMOKE_PATH,pgSmokeResponse} from './pg/smoke.mjs';


export default {
 async fetch(request,env,ctx){
  try{
   const incoming = new URL(request.url);
   if (incoming.hostname === 'aitab-s5.os-063.workers.dev' || env.ACCESS_JWKS_URL !== undefined) {
    try {
     const jwks = new URL(env.ACCESS_JWKS_URL);
     if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com\/cdn-cgi\/access\/certs$/.test(jwks.href)) throw Error();
     await verifyAccessJwt({request, env: {ACCESS_TEAM_DOMAIN: jwks.hostname, ACCESS_AUD_TAG: env.ACCESS_AUD_TAG}});
    } catch {
     return new Response('Forbidden', {status: 403, headers: {'Cache-Control':'no-store'}});
    }
   }
   if (incoming.hostname === 'app.aitab.de' || (env.APP_RUNTIME_DOMAIN && incoming.origin === new URL(env.APP_RUNTIME_DOMAIN).origin)) {
    if (incoming.origin !== runtimeOrigin(env)) throw Error('Runtime host misconfigured');
    if(incoming.pathname.startsWith('/run/')) return new Response(null,{status:403,headers:{'Cache-Control':'private, no-store'}});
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
  catch(error){return entryErrorResponse(error);}
 }
};
