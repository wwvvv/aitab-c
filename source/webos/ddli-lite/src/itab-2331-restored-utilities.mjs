const speedPath='/chunks/Content-Bk-urk9K.js'
export const restoredUtilityChunkPaths=Object.freeze([speedPath])

// Patch only the shipped speed-test orchestration; the vendor file stays intact.
export function adaptRestoredUtilityChunk(path,bytes){
  if(path!==speedPath)throw Error('UTILITY_CHUNK_PATH')
  let source=bytes.toString()
  const start=source.indexOf('function z(){'),end=source.indexOf('const I={class:',start)
  const action=source.indexOf('async function F(){',end),watch=source.indexOf('return n(a,()=>',action)
  if(start<0||end<0||action<0||watch<0||source.indexOf('function z(){',start+1)!==-1)throw Error('UTILITY_CHUNK_CHANGED')
  source=source.slice(0,action)+'async function F(){if(a.value.running)return;A.value.forEach(e=>e.value="");a.value.running=!0;try{a.value.speed=ddliSpeedTest(A.value);await a.value.speed.promise;if(a.value.speed.error)l.error("公网测速失败，请检查网络或测速服务是否可用")}finally{a.value.running=!1}}'+source.slice(watch)
  source=source.slice(0,start)+source.slice(end)
  source=source.replace('"网络测速工具"','"网络测速工具（Cloudflare 公网测速；站点为 HTTP 请求耗时）"')
  const timing='m(e.value||"--")+" ms "'
  if(source.split(timing).length!==2)throw Error('UTILITY_CHUNK_CHANGED')
  source=source.replace(timing,'e.value===null?"不可达":Number.isFinite(e.value)?m(e.value)+" ms ":"-- ms "')
  return Buffer.from('import{startSpeedTest as ddliSpeedTest}from"/ddli.cn/restored-utility-speed.mjs";'+source)
}

// Anonymous, narrowly scoped forwarding to the original translation service.
// Never forward browser authentication headers or cookies.
export function createRestoredTranslateHandler({fetcher=fetch}={}){
  return async request=>{
    const url=new URL(request.url)
    if(url.pathname!=='/translate/text')return new Response(null,{status:404})
    if(request.method!=='GET')return new Response(null,{status:405})
    const keys=['from','to','text','method'],params=url.searchParams
    if([...params.keys()].some(k=>!keys.includes(k)&&k!=='lang')||keys.some(k=>params.getAll(k).length>1)||!params.get('text')||params.get('text').length>500||!params.get('to')||!params.get('method')||!keys.filter(k=>k!=='text').every(k=>!params.has(k)||/^[A-Za-z0-9_-]{1,40}$/.test(params.get(k))))return new Response(null,{status:400})
    const target=new URL('/translate/text','https://base.itab.link')
    for(const key of keys)if(params.has(key))target.searchParams.set(key,params.get(key))
    try{
      const upstream=await fetcher(target,{headers:{accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)})
      if(!upstream.ok)return new Response(null,{status:502})
      const value=await upstream.json()
      if(!value||typeof value!=='object'||typeof value.code!=='number'||(value.code===200&&typeof value.data?.text!=='string'))return new Response(null,{status:502})
      return Response.json(value,{headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
    }catch{return new Response(null,{status:502})}
  }
}
