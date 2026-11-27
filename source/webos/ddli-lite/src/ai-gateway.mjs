import {signServiceRequest,serviceForwardHeaders} from './service-auth.mjs'

const failure=(status,code)=>Response.json({error:{message:code,type:'ddli_ai_error',code}},{status,headers:{'cache-control':'no-store'}})
export function createAiGateway({serviceFetch=fetch,callService,allowLocal=false}={}){
 return async context=>{
  const request=context.request,env=context.env||{},headers=new Headers(request.headers)
  const origin=env.DDLI_LITE_ORIGIN,api=env.DDLI_API_ORIGIN||'https://tabapi.ddli.cn'
  const validOrigin=value=>{try{const u=new URL(value);return u.origin===value&&!u.username&&!u.password&&(u.protocol==='https:'||allowLocal&&u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname))}catch{return false}}
  if(!validOrigin(origin)||!validOrigin(api)||!callService&&!/^[a-f0-9]{64}$/.test(env.DDLI_SERVICE_KEY||''))return failure(503,'AI_SERVICE_CONFIG_INVALID')
  const url=new URL(request.url,origin),method=request.method||'POST'
  if(url.origin!==origin||url.search||url.hash||!['/ddli-ai/v1/status','/ddli-ai/v1/chat/completions'].includes(url.pathname))return failure(404,'AI_ROUTE_NOT_FOUND')
  if(headers.get('origin')&&headers.get('origin')!==origin||headers.get('sec-fetch-site')==='cross-site')return failure(403,'AI_ORIGIN_REJECTED')
  if(method!==(url.pathname.endsWith('/status')?'GET':'POST'))return failure(405,'AI_METHOD_NOT_ALLOWED')
  if(method==='POST')return failure(503,'AI_APP_NOT_ENABLED')
  const forwarded=new Headers()
  for(const name of serviceForwardHeaders){const value=headers.get(name);if(value)forwarded.set(name,value)}
  forwarded.set('origin',origin)
  try{
   let response
   if(callService)response=await callService(new Request(origin+'/dtab/ai/status',{headers:forwarded,signal:request.signal}))
   else{
    for(const [name,value] of Object.entries(signServiceRequest({key:env.DDLI_SERVICE_KEY,method:'GET',target:'/dtab/ai/status',headers:forwarded,body:Buffer.alloc(0)})))forwarded.set(name,value)
    const timeout=AbortSignal.timeout(12000),signal=request.signal?AbortSignal.any([request.signal,timeout]):timeout
    response=await serviceFetch(api+'/dtab/ai/status',{method:'GET',headers:forwarded,redirect:'manual',signal})
   }
   if(!response.ok)return response
   await response.body?.cancel()
   return Response.json({code:200,data:{enabled:false,reason:'AI_APP_NOT_ENABLED'}},{headers:{'cache-control':'no-store'}})
  }catch{return failure(503,'AI_SERVICE_UNAVAILABLE')}
 }
}
