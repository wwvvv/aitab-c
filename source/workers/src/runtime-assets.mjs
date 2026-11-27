import {publicOrigins} from './public-origins.mjs';
export async function serveRuntimeAsset(request,env,ctx,asset){
 const allowed=publicOrigins(env.APP_ORIGIN),origin=request.headers.get('origin'),referer=request.headers.get('referer');
 if(referer){let source;try{source=new URL(referer).origin;}catch{return new Response(null,{status:403});}if(!allowed.has(source))return new Response(null,{status:403});}
 const cors=response=>{const headers=new Headers(response.headers);if(allowed.has(origin)){headers.set('Access-Control-Allow-Origin',origin);headers.set('Vary','Origin');}return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});};
 if(request.method==='OPTIONS')return allowed.has(origin)?cors(new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, HEAD','Access-Control-Allow-Headers':'Range, If-None-Match, If-Modified-Since','Access-Control-Max-Age':'3600'}})):new Response(null,{status:403});
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD, OPTIONS'}});
 const cache=globalThis.caches?.default,key=new Request(new URL(request.url).origin+'/__runtime-cache/'+asset.sha256),conditional=request.headers.has('range')||request.headers.has('if-none-match')||request.headers.has('if-modified-since');
 const cacheable=request.method==='GET'&&!conditional&&!new URL(request.url).search&&!request.headers.has('authorization')&&!request.headers.has('cookie');
 let response=cacheable&&cache?await cache.match(key):null;
 if(!response){
  const object=await env.PUBLIC_FILES.get(asset.key,{range:request.headers,onlyIf:request.headers});
  if(!object)return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
  const headers=new Headers({'Content-Type':asset.type,'ETag':object.httpEtag,'Cache-Control':'public,max-age=3600','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'});
  if(!('body'in object))return cors(new Response(null,{status:request.headers.has('if-none-match')?304:412,headers}));
  let status=200;
  if(request.headers.has('range')&&object.range){status=206;headers.set('Content-Range',`bytes ${object.range.offset}-${object.range.offset+object.range.length-1}/${object.size}`);headers.set('Content-Length',String(object.range.length));}else headers.set('Content-Length',String(object.size));
  response=new Response(object.body,{status,headers});
  if(cacheable&&cache&&status===200)ctx.waitUntil(cache.put(key,response.clone()));
 }
 return cors(response);
}
