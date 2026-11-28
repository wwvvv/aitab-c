import {verifyAccessJwt} from './security/access.mjs';
import {handleRequest} from './runtime.mjs';
import {applyOriginGateway,entryErrorResponse} from './origin-gateway.mjs';
import {runtimeResponse} from './runtime/response.mjs';
import {runtimeOrigin} from './runtime/domain.mjs';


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
    // Only a dedicated published-public asset store may serve here. Never
    // fall back to platform ASSETS; private/preview delivery belongs to F3.
    return await runtimeResponse(request, env, async pathname => {
     if (!env.PUBLIC_RUNTIME_FILES || !/^\/(?!preview\/)[a-z0-9.-]+\/[a-z0-9._-]+\/[a-z0-9._/-]*$/i.test(pathname) || pathname.includes('..')) return null;
     const key = 'apps' + pathname + (pathname.endsWith('/') ? 'index.html' : '');
     const object = await env.PUBLIC_RUNTIME_FILES.get(key);
     return object && {body: object.body, type: object.httpMetadata?.contentType || 'application/octet-stream'};
    });
   }
   const gateway=applyOriginGateway(request,env);
   const requestEnv=gateway.site?{...env,APP_ORIGIN:gateway.site.publicOrigin}:env;
   const path=new URL(gateway.request.url).pathname;
   const raw=await handleRequest(gateway.request,requestEnv,ctx,gateway);
   const {site}=gateway;
   // The root entry document may expire the retired desktop cookie.
   const expiredLegacyCookie=raw.headers.get('Set-Cookie');
   const response=site&&raw.ok&&raw.headers.get('content-type')?.includes('text/html')&&['/','/newtab.html','/index.html','/app.html'].includes(path)
    ? new HTMLRewriter()
      .on('title',{element(e){e.setInnerContent(site.title);}})
      .on('meta[name="description"]',{element(e){e.setAttribute('content',site.description);}})
      .on('link[rel="icon"]',{element(e){e.setAttribute('href',site.icon);}})
      .on('head',{element(e){e.prepend(`<meta name="aitab-brand" content="${site.id}">`,{html:true});}})
      .transform(new Response(raw.body,{status:raw.status,headers:{'Content-Type':raw.headers.get('content-type'),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...(expiredLegacyCookie?{'Set-Cookie':expiredLegacyCookie}:{})}}))
    : raw;
   return response;
  }
  catch(error){return entryErrorResponse(error);}
 }
};
