import {createPublic} from '../../webos/ddli-lite/src/public.mjs';
import {createWeather} from '../../webos/ddli-lite/src/weather.mjs';
import {localizeResponse} from './icon-map.mjs';
import {createPublicCatalog} from './public-catalog.mjs';

const externalCatalogPaths=new Set(['/wallhaven/category','/wallpaper/unsplash','/wallpaper/unsplash/category','/wallpaper/wallhaven']);

export function createPublicReads({origin,fetchImpl=globalThis.fetch,catalog,env}){
 const local=new URL(origin).hostname==='127.0.0.1';
 const adapterOrigin=local?'http://127.0.0.1:18139':origin;
 const api=createPublic({origin:adapterOrigin,fetchImpl,weather:createWeather({fetchImpl}),allowTestOrigin:local});
 return async request=>{
  const url=new URL(request.url);
  if(externalCatalogPaths.has(url.pathname))return Response.json({code:503,msg:'公开目录暂不可用'},{status:503,headers:{'Cache-Control':'no-store'}});
  if(catalog.paths.has(url.pathname)){
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
   try{return Response.json(await catalog.get(url.pathname,url.searchParams),{status:200,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }catch(error){
    const status=error?.status===400?400:500;
    return Response.json({code:status,msg:status===400?'目录查询参数无效':'目录暂不可用'},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }
  }
  if(!api.paths.has(url.pathname))return null;
  return localizeResponse(await api.handle(request),value=>value,false,false,env);
 };
}
