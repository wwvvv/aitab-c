import {timingSafeEqual} from 'node:crypto'
import {createHttpsProxy} from '../src/https-proxy.mjs'
// Separate diagnostic candidate, never part of normal application route assembly.
export function createApiProbe({fetcher=fetch,now=Date.now}={}){
 return async context=>{
  const env=context.env||{},request=context.request
  const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
  const expires=Date.parse(env.DDLI_PROBE_EXPIRES_AT),secret=env.DDLI_PROBE_TOKEN,time=now()
  if(typeof secret!=='string'||secret.length<32||!Number.isFinite(expires)||expires<=time||expires-time>3600000)return reply(404,{error:'NOT_AVAILABLE'})
  const supplied=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+secret)
  if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reply(404,{error:'NOT_AVAILABLE'})
  if(request.method!=='POST'||new URL(request.url).search||request.body)return reply(400,{error:'EMPTY_POST_REQUIRED'})
  try{
   const proxy=createHttpsProxy({origin:env.DDLI_LITE_ORIGIN,upstream:env.DDLI_API_ORIGIN||'https://tabapi.ddli.cn',key:env.DDLI_SERVICE_KEY,allowedUpstream:env.DDLI_API_ORIGIN,fetcher,probe:true})
   const response=await proxy(new Request(env.DDLI_LITE_ORIGIN+'/ddli.cn/probe'))
   if(response.status!==200)return reply(502,{apiReachable:false,error:'API_PROBE_FAILED'})
   const data=await response.json()
   return reply(200,{apiReachable:true,pgMajor:data.pgMajor,schema:data.schema,ssl:data.ssl,tls:data.tls,platformContext:{clientIpPresent:typeof context.clientIp==='string',geoKeys:context.geo&&typeof context.geo==='object'?Object.keys(context.geo).filter(key=>/^[a-zA-Z_]{1,40}$/.test(key)).slice(0,20):[]},cloudDeploymentVerified:false})
  }catch{return reply(502,{apiReachable:false,error:'API_PROBE_FAILED'})}
 }
}
export const onRequest=createApiProbe()
