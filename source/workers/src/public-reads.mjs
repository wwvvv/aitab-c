import {createPublic} from '../../webos/ddli-lite/src/public.mjs';
import {createWeather} from '../../webos/ddli-lite/src/weather.mjs';
import {localizeText} from './icon-map.mjs';

const externalCatalogPaths=new Set(['/wallhaven/category','/wallpaper/unsplash','/wallpaper/unsplash/category','/wallpaper/wallhaven']);

// Public display payloads may put image URLs in arrays or arbitrary nested keys.
function publicJson(value,proxy) {
 return JSON.stringify(value,(_key,item)=>{
  if(typeof item!=='string')return item;
  if(item.startsWith('https://t.alcy.cc/pic/'))item=item.replace('https://t.alcy.cc/pic/','/aitab-assets/live/alcy/');
  if(proxy?.files)item=item.replaceAll(proxy.files+'/', '/aitab-assets/live/');
  item=localizeText(item);
  if(proxy?.params?.variant)item=item.replaceAll('?'+proxy.params.variant+'=','?variant=');
  return item.replace(/(?:https?:)?\/\/(?:[a-z0-9-]+\.)*itab\.link(?:\/+|(?=$))/gi,'/');
 });
}

function location(cf){
 const valid=(v,max)=>v!==undefined&&v!==null&&String(v).trim()!==''&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=max;
 if(!cf?.city||!valid(cf.latitude,90)||!valid(cf.longitude,180))return null;
 return {name:cf.city,adm2:cf.city,adm1:cf.region||'',country:cf.country||'',tz:cf.timezone||'',lat:String(cf.latitude),lon:String(cf.longitude),coords:`${cf.longitude},${cf.latitude}`};
}

export function createPublicReads({origin,fetchImpl=globalThis.fetch,catalog,env}){
 const proxy=env.PUBLIC_PROXY;
 const api=createPublic({origin,allowedOrigins:env.CORS_USER_ORIGINS??[],providerOrigin:proxy?.api??'',fetchImpl,weather:createWeather({fetchImpl})});
 const handle=async request=>{
  const url=new URL(request.url);
  if(url.pathname==='/api/getLocation'){
   const headers={'Content-Type':'application/json','Cache-Control':'private, no-store'};
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{...headers,Allow:'GET, HEAD'}});
   return new Response(request.method==='HEAD'?null:JSON.stringify({code:200,data:location(request.cf)}),{headers});
  }
  if(url.pathname==='/stock/quotes'&&proxy?.params?.symbols&&url.searchParams.has('symbols')){
   url.searchParams.set(proxy.params.symbols,url.searchParams.get('symbols'));url.searchParams.delete('symbols');
   request=new Request(url,request);
  }
  if(externalCatalogPaths.has(url.pathname))return Response.json({code:503,msg:'公开目录暂不可用'},{status:503,headers:{'Cache-Control':'no-store'}});
  if(catalog.paths.has(url.pathname)){
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
   try{return new Response(request.method==='HEAD'?null:publicJson(await catalog.get(url.pathname,url.searchParams),proxy),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }catch(error){
    const status=error?.status===400?400:500;
    return Response.json({code:status,msg:status===400?'目录查询参数无效':'目录暂不可用'},{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   }
  }
  if(!api.paths.has(url.pathname))return null;
  const response=await api.handle(request);
  if(!response.ok||!response.body||!response.headers.get('content-type')?.includes('json'))return response;
  return new Response(publicJson(await response.json(),proxy),{status:response.status,headers:response.headers});
 };
 handle.paths=new Set([...api.paths,...catalog.paths,...externalCatalogPaths]);
 return handle;
}
