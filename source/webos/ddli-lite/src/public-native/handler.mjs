// Web Request/Response adapter shared by unit tests and generated Next handlers.
// Public read requests never inherit browser cookies, tokens or forwarding headers.
export function createPublicHandler({native,origin,target,managementMode='payload',providerMode='native',maxConcurrent=32,allowTestOrigin=false}) {
  if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>64)throw Error('PUBLIC_CONCURRENCY_CONFIGURATION')
  const wallpaperStats=new Set(['/wallpaper/use','/wallpaper/video/use'])
  const paths=new Set([...native.paths,'/compat/status',...wallpaperStats,'/stat/updateSearchEngien'])
  let configured=false
  try {const url=new URL(origin);configured=url.origin===origin&&!url.username&&!url.password&&(url.protocol==='https:'||origin==='http://127.0.0.1:18138'||origin==='http://127.0.0.1:18148'||origin==='http://127.0.0.1:18149'||allowTestOrigin===true&&origin==='http://127.0.0.1:18139')} catch {}
  let active=0
  return async request=>{
    const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'}
    const reply=(status,data,extra={})=>new Response(request.method==='HEAD'?null:JSON.stringify(data),{status,headers:{...headers,...extra}})
    const failure=(status,msg)=>reply(status,{code:status,msg})
    if(target!=='makers')return failure(404,'Public adapter is not enabled')
    if(!configured||managementMode!=='payload'||providerMode!=='native')return failure(503,'Public adapter configuration unavailable')
    let url
    try{url=new URL(request.url)}catch{return failure(400,'Invalid public request')}
    const path=url.pathname
    if(!paths.has(path))return failure(404,'Unknown public route')
    if(path==='/stat/updateSearchEngien'){
      if(request.method!=='POST')return failure(405,'POST required')
      if(request.headers.get('origin')!==origin)return failure(403,'Origin rejected')
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return failure(415,'JSON required')
      if(Number(request.headers.get('content-length'))>1024)return failure(413,'Body too large')
      let value;const reader=request.body?.getReader(),chunks=[];let size=0
      if(!reader)return failure(400,'Invalid JSON')
      try{
        while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>1024){await reader.cancel();return failure(413,'Body too large')}chunks.push(part.value)}
        value=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      }catch{return failure(400,'Invalid JSON')}finally{reader.releaseLock()}
      if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length!==2||typeof value.key!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(value.key)||value.useTotal!==1)return failure(400,'Invalid search engine statistic')
      return reply(200,{code:200,msg:'Telemetry disabled',data:{collected:false}},{'X-DTAB-Telemetry':'disabled'})
    }
    // Same as the prior native->Public hop: identities are discarded, not sent
    // upstream. A logged-in administrator may have a same-origin root cookie.
    const requestHeaders={}
    for(const key of ['content-length','transfer-encoding'])if(request.headers.has(key))requestHeaders[key]=request.headers.get(key)
    const rejected=native.validateRequest({url:url.pathname+url.search,method:request.method,headers:requestHeaders},paths)
    if(rejected)return failure(rejected,'Public read-only request rejected')
    if(path==='/compat/status')return reply(200,{code:200,msg:'ok',data:{mode:'makers-public',identity:false,database:false,sourceMode:'native',writes:false}})
    if(wallpaperStats.has(path)){
      if(!native.validWallpaperTelemetryQuery(url.searchParams))return failure(400,'Invalid wallpaper statistic')
      return reply(200,{code:200,msg:'Telemetry disabled',data:{collected:false}},{'X-DTAB-Telemetry':'disabled'})
    }
    if(active>=maxConcurrent)return reply(429,{code:429,msg:'Public service busy'},{'Retry-After':'1'})
    active++
    try {
      const payload=await native.get(path,url.searchParams)
      if(Buffer.byteLength(JSON.stringify(payload))>800_000)throw Error('PUBLIC_RESPONSE_BOUND')
      return reply(200,payload)
    }catch(error){
      if(['DTAB_STOCK_KLINE_QUERY','DTAB_NATIVE_EXCHANGE_QUERY'].includes(error?.code))return failure(400,'Invalid native public query')
      return failure(502,path==='/wallpaper/alcy'?'图片库暂时不可用':'Original iTab public data provider unavailable')
    }finally{active--}
  }
}

