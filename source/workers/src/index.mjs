import {handleRequest} from './runtime.mjs';
import {applyOriginGateway,entryErrorResponse} from './origin-gateway.mjs';
import {localizeResponse} from './icon-map.mjs';
import {templatePaths} from '../../webos/ddli-lite/src/template.mjs';
import {runtimeResponse} from './runtime/response.mjs';
import {runtimeOrigin} from './runtime/domain.mjs';

// Only display endpoints enter the JSON media mapper. File routes (including
// JSON files with no attachment header) and personal note data never enter it.
const displayPaths=new Set([...templatePaths,'/dtab/app-center/catalog','/dtab/admin/apps','/dtab/admin/settings',
 '/dtab/auth/session','/widget/list','/widget/random','/api/bing','/bing/list','/website/list',
 '/aitab/todayMovie','/aitab/todayEnglish','/api/getWeather','/api/weather/24','/tomato/audio/list','/vgn/list',
 '/wallpaper/list','/wallpaper/random','/wallpaper/alcy','/wallpaper/unsplash','/wallpaper/wallhaven','/wallpaper/video/list']);
const mediaUrlPaths=new Set(['/api/bing','/wallpaper/video/list','/tomato/audio/list','/vgn/list']);
const desktopData=value=>value.data?.desktop;
const displayData=value=>value;

export default {
 async fetch(request,env,ctx){
  try{
   const incoming = new URL(request.url);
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
   // The entry documents carry one header the rewrite must not drop: the expiry
   // of the retired desktop cookie.
   const expiredLegacyCookie=raw.headers.get('Set-Cookie');
   const response=site&&raw.ok&&raw.headers.get('content-type')?.includes('text/html')&&['/','/newtab.html','/index.html','/app.html'].includes(path)
    ? new HTMLRewriter()
      .on('title',{element(e){e.setInnerContent(site.title);}})
      .on('meta[name="description"]',{element(e){e.setAttribute('content',site.description);}})
      .on('link[rel="icon"]',{element(e){e.setAttribute('href',site.icon);}})
      .on('head',{element(e){e.prepend(`<meta name="aitab-brand" content="${site.id}">`,{html:true});}})
      .transform(new Response(raw.body,{status:raw.status,headers:{'Content-Type':raw.headers.get('content-type'),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...(expiredLegacyCookie?{'Set-Cookie':expiredLegacyCookie}:{})}}))
    : raw;
   if(path==='/dtab/sync'||path==='/dtab/desktop')return await localizeResponse(response,desktopData);
   if(request.method==='GET'&&displayPaths.has(path))return await localizeResponse(response,displayData,mediaUrlPaths.has(path),path==='/wallpaper/random');
   return response;
  }
  catch(error){return entryErrorResponse(error);}
 }
};
