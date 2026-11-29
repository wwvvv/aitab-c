const CACHE_MIN=60;
const CACHE_MAX=300;
const CACHEABLE=new Map([
 ['/api/getWeather',new Set(['coords','lang','unit'])],
 ['/api/weather/24',new Set(['coords','lang','unit'])],
 ['/api/weather/city',new Set(['location','lang'])],
 ['/api/top/list',new Set(['id','size','lang'])],
 ['/api/bing',new Set(['lang'])],
 ['/yiyan/random',new Set()],['/yiyan/info',new Set(['lang','date'])],
 ['/calendar/getHoliday',new Set(['lang','year'])],
 ['/todayShici',new Set(['lang'])],
 ['/wallpaper/category',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallpaper/random',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallpaper/unsplash',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallpaper/unsplash/category',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallpaper/wallhaven',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallhaven/category',new Set(['source','category','categoryId','type','lang','page','search','sort','order','width','height','color'])],
 ['/wallpaper/main-category',new Set()],
]);
const bypassHeaders=['Cookie','Authorization','Access','Cf-Access-Jwt-Assertion','Cf-Access-Client-Id','Cf-Access-Client-Secret'];

export async function authorizePublicProxy(request,env,origin){
 if(request.headers.get('Sec-Fetch-Site')!=='same-origin')return denied(403);
 const supplied=request.headers.get('Origin'),referer=request.headers.get('Referer');
 if(!supplied&&!referer)return denied(403);
 const allowed=env.CORS_USER_ORIGINS;
 if(!Array.isArray(allowed)||!allowed.includes(origin))return denied(403);
 if(supplied&&(!exactOrigin(supplied)||supplied!==origin))return denied(403);
 if(referer){try{if(new URL(referer).origin!==origin)return denied(403)}catch{return denied(403)}}
 if(!['GET','HEAD','POST'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD, POST','Cache-Control':'no-store'}});
 const ip=request.headers.get('CF-Connecting-IP');
 if(!ip||ip.length>64||/[\s,]/.test(ip)||!env.PUBLIC_PROXY_LIMITER?.limit)return denied(503);
 const result=await env.PUBLIC_PROXY_LIMITER.limit({key:ip});
 if(result?.success!==true)return new Response(null,{status:429,headers:{'Cache-Control':'no-store','Retry-After':'10'}});
 return null;
}
function denied(status){return new Response(null,{status,headers:{'Cache-Control':'no-store'}})}
function exactOrigin(value){try{const parsed=new URL(value);return parsed.origin===value;}catch{return false}}
function cacheKey(request,policy){
 const source=new URL(request.url),allowed=policy?.get(source.pathname);
 if(!allowed)return null;
 const seen=new Set();
 for(const key of source.searchParams.keys()){if(!allowed.has(key)||seen.has(key))return null;seen.add(key)}
 const key=new URL(source.origin+source.pathname);
 for(const [name,value] of [...source.searchParams].sort(([a,av],[b,bv])=>a.localeCompare(b)||av.localeCompare(bv)))key.searchParams.append(name,value);
 return new Request(key,{method:'GET'});
}
export async function cachedPublicProxy(request,env,fetcher,policy=CACHEABLE){
 if(policy==='never'||request.method!=='GET'||bypassHeaders.some(name=>request.headers.has(name)))return fetcher();
 const key=cacheKey(request,policy),cache=globalThis.caches?.default;
 if(!key||!cache)return fetcher();
 const cached=await cache.match(key);
 if(cached){const headers=new Headers(cached.headers);headers.set('Cache-Control','private, no-store');return new Response(cached.body,{headers})}
 const response=await fetcher();
 if(!response||response.status!==200||!response.ok||!response.body)return response;
 const ttl=Math.min(CACHE_MAX,Math.max(CACHE_MIN,Number(env.PUBLIC_PROXY_CACHE_TTL)||120));
 const headers=new Headers(response.headers);
 if(headers.has('Set-Cookie')||/\bprivate\b/i.test(headers.get('Cache-Control')||''))return response;
 if(/\bjson\b/i.test(headers.get('Content-Type')||'')){
  let body;
  try{body=await response.clone().json()}catch{return response}
  if(body?.code!==undefined&&body.code!==200)return response;
  if([body,body?.data,body?.list,body?.data?.list].some(list=>Array.isArray(list)&&list.length===0))return response;
  if(new URL(key.url).pathname==='/api/top/list'&&!(body?.code===200&&Array.isArray(body.data)))return response;
 }
 headers.set('Cache-Control',`public, max-age=${ttl}`);
 const stored=new Response(response.clone().body,{status:response.status,statusText:response.statusText,headers});
 await cache.put(key,stored);return response;
}
