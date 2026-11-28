import {createHttpsProxy,boundedBytes} from './https-proxy.mjs'
import {canonicalTransportPath,requestBodyLimit} from './cloud-routes.mjs'

const defaultUpstream='https://tabapi.ddli.cn'
const fail=status=>new Response(null,{status,headers:{'cache-control':'no-store'}})
export async function normalizeMakersRequest(input,origin){
  input=input.nativeRequest||input
  const incoming=new URL(input.url)
  if(!['http:','https:'].includes(incoming.protocol)||incoming.username||incoming.password)throw Error('REQUEST_URL_INVALID')
  if(!canonicalTransportPath(input.url))throw Error('REQUEST_PATH_INVALID')
  const method=input.method||'GET',headers=new Headers(input.headers)
  const init={method,headers,signal:input.signal}
  if(!['GET','HEAD'].includes(method)){
    const limit=requestBodyLimit(incoming.pathname,headers)
    if(input.body?.getReader)init.body=await boundedBytes(input.body,limit,input.signal)
    else if(input.body instanceof ArrayBuffer||ArrayBuffer.isView(input.body)){
      init.body=input.body instanceof ArrayBuffer?Buffer.from(input.body):Buffer.from(input.body.buffer,input.body.byteOffset,input.body.byteLength)
    }else if(typeof input.arrayBuffer==='function')init.body=Buffer.from(await input.arrayBuffer())
    else{
      const type=headers.get('content-type')||''
      if(type&&!/^(?:text\/[^;]+|application\/(?:json|[\w.+-]+\+json|x-www-form-urlencoded))(?:;|$)/i.test(type))throw Error('BINARY_READER_UNAVAILABLE')
      if(typeof input.text!=='function')throw Error('BINARY_READER_UNAVAILABLE')
      init.body=Buffer.from(await input.text())
    }
    if(init.body.length>limit)throw Error('BODY_LIMIT')
  }
  return new Request(origin+incoming.pathname+incoming.search,init)
}
export function createMakersHandler({fetcher=globalThis.fetch}={}){
  let active,drifted=false
  return async context=>{
    try{
      const input=context.request.nativeRequest??context.request
      const incoming=new URL(input.url)
      if(incoming.pathname.startsWith('/dtab/')||incoming.pathname.startsWith('/ddli-ai/'))return fail(404)
      if(typeof Headers.prototype.getSetCookie!=='function')return fail(503)
      const origin=context.env?.DDLI_LITE_ORIGIN,key=context.env?.DDLI_SERVICE_KEY
      const configuredUpstream=context.env?.DDLI_API_ORIGIN,upstream=configuredUpstream??defaultUpstream
      if(active&&(active.origin!==origin||active.key!==key||active.upstream!==upstream))drifted=true
      if(drifted)return fail(503)
      if(!active)active={origin,key,upstream,proxy:createHttpsProxy({origin,key,upstream,allowedUpstream:configuredUpstream,fetcher,writes:true})}
      const request=await normalizeMakersRequest(input,origin)
      if(request.headers.has('origin')&&request.headers.get('origin')!==origin)return fail(403)
      return await active.proxy(request)
    }catch(error){return fail(error?.message==='BODY_LIMIT'?413:error?.message==='REQUEST_PATH_INVALID'?404:503)}
  }
}
