import {signServiceRequest,serviceForwardHeaders} from './service-auth.mjs'
import {transportMethods,canonicalTransportPath,requestBodyLimit,responseBodyLimit,requestTimeoutMs} from './cloud-routes.mjs'
import {transportResponseHeaders,siteRedirectHeaders} from './component-transport.mjs'
export {apiMethods,transportMethods} from './cloud-routes.mjs'

export async function boundedBytes(stream,limit,signal){
  if(!stream)return Buffer.alloc(0)
  const reader=stream.getReader();let length=0;const chunks=[]
  const abort=()=>{void reader.cancel().catch(()=>{})};signal?.addEventListener('abort',abort,{once:true})
  try{for(;;){if(signal?.aborted)throw Error('ABORTED');const {done,value}=await reader.read();if(signal?.aborted)throw Error('ABORTED');if(done)break;length+=value.byteLength;if(length>limit){await reader.cancel();throw Error('BODY_LIMIT')}chunks.push(value)}return Buffer.concat(chunks)}finally{signal?.removeEventListener('abort',abort)}
}
const fail=status=>new Response(null,{status,headers:{'cache-control':'no-store'}})
export function createHttpsProxy({upstream,allowedUpstream,origin,key,fetcher=fetch,writes=false,probe=false}){
  if(fetcher===globalThis.fetch&&upstream!=='https://tabapi.ddli.cn'&&upstream!==allowedUpstream)throw Error('UPSTREAM_FIXED')
  for(const value of [upstream,origin]){const u=new URL(value);if(u.origin!==value||u.protocol!=='https:'||u.username||u.password)throw Error('HTTPS_ORIGIN_REQUIRED')}
  if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('SERVICE_KEY_INVALID')
  return async request=>{
    const url=new URL(request.url),methods=canonicalTransportPath(request.url)&&transportMethods(url.pathname)
    if(url.origin!==origin)return fail(403)
    if(!methods||url.pathname==='/ddli.cn/probe'&&!probe)return fail(404)
    if(!methods.includes(request.method))return fail(405)
    if(request.headers.has('origin')&&request.headers.get('origin')!==origin)return fail(403)
    if(!['GET','HEAD'].includes(request.method)&&(!writes||request.headers.get('origin')!==origin))return fail(403)
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),requestTimeoutMs(url.pathname))
    const abort=()=>controller.abort();request.signal?.addEventListener('abort',abort,{once:true})
    try{
      if(request.signal?.aborted)throw Error('ABORTED')
      const body=await boundedBytes(request.body,requestBodyLimit(url.pathname,request.headers),controller.signal),headers=new Headers()
      for(const name of serviceForwardHeaders){const value=request.headers.get(name);if(value)headers.set(name,value)}
      const target=url.pathname+url.search
      for(const [name,value]of Object.entries(signServiceRequest({key,method:request.method,target,headers,body})))headers.set(name,value)
      const response=await fetcher(upstream+target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:body,redirect:'manual',signal:controller.signal})
      if(response.status>=300&&response.status<400){
        await response.body?.cancel()
        return new Response(null,{status:302,headers:siteRedirectHeaders(url.pathname,request.method,response)})
      }
      const data=await boundedBytes(response.body,responseBodyLimit(url.pathname,response),controller.signal),out=transportResponseHeaders(response)
      return new Response(request.method==='HEAD'||[204,205,304].includes(response.status)?null:data,{status:response.status,headers:out})
    }catch{return fail(502)}finally{clearTimeout(timer);request.signal?.removeEventListener('abort',abort)}
  }
}
