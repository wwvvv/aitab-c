import {timingSafeEqual} from 'node:crypto'
import {Socket} from 'node:net'
import {preflight} from './remote-pg-check.mjs'
import {CONFIG_KEYS} from '../src/config.mjs'
// Deliberately outside cloud-functions and excluded from application assembly.
// Target cannot be supplied by a visitor. No credentials are sent by TCP probe.
const targets={ipv4:'1.15.106.203',ipv6:'2402:4e00:c032:6700:9220:55f6:d650:0'}
export function tcpProbe(host){return new Promise(resolve=>{
 const socket=new Socket();let finished=false
 const finish=result=>{if(finished)return;finished=true;socket.destroy();resolve(result)}
 socket.setTimeout(3000);socket.once('timeout',()=>finish({connected:false,reason:'TIMEOUT'}))
 socket.once('error',e=>finish({connected:false,reason:['ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ETIMEDOUT'].includes(e.code)?e.code:'TCP_FAILED'}))
 socket.connect({host,port:15439},()=>finish({connected:true}))
})}
async function observeIpv4(){for(const host of ['https://4.ipw.cn','https://myip.ipip.net']){try{const r=await fetch(host,{signal:AbortSignal.timeout(2500)});const text=(await r.text()).slice(0,1024);const ip=text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/)?.[0];if(ip)return ip}catch{}}return null}
export function createEgressProbe({tcp=tcpProbe,check=preflight,now=Date.now,observe=observeIpv4}={}){
 return async context=>{
  const env=context.env||{},request=context.request
  const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
  const secret=env.DDLI_PROBE_TOKEN,expires=Date.parse(env.DDLI_PROBE_EXPIRES_AT),time=now()
  const supplied=request.headers.get('authorization')||''
  if(typeof secret!=='string'||secret.length<32||!Number.isFinite(expires)||expires<=time||expires-time>3600000)return reply(404,{error:'NOT_AVAILABLE'})
  const expected=Buffer.from('Bearer '+secret),actual=Buffer.from(supplied)
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return reply(404,{error:'NOT_AVAILABLE'})
  const query=new URL(request.url).searchParams
  if(request.method!=='POST'||[...query.keys()].some(k=>!['eo_token','eo_time'].includes(k))||Number(request.headers.get('content-length')||0)>0||request.headers.has('transfer-encoding'))return reply(400,{error:'EMPTY_POST_REQUIRED'})
  const observedHttpsIpv4=await observe()
  const network={};for(const [family,host] of Object.entries(targets))network[family]=await tcp(host)
  let database={passed:false,reason:'TLS_NOT_REQUESTED'}
  if(env.DDLI_PROBE_TLS==='1'){
   const config=Object.fromEntries(CONFIG_KEYS.filter(k=>env[k]!==undefined).map(k=>[k,env[k]]))
   if(env.DDLI_PROBE_CA_0&&env.DDLI_PROBE_CA_1)config.DDLI_LITE_DB_CA=Buffer.from(Array.from({length:6},(_,i)=>env['DDLI_PROBE_CA_'+i]||'').join(''),'base64').toString('utf8')
   try{const url=new URL(config.DDLI_LITE_DATABASE_URL);if(!Object.values(targets).includes(url.hostname.replace(/^\[|\]$/g,''))||url.port!=='15439')throw Error();database=await check(config,{databaseOnly:true})}
   catch{database={passed:false,reason:'PROBE_CONFIG_INVALID'}}
  }
  const region=typeof context.server?.region==='string'&&/^[a-z0-9-]{1,40}$/.test(context.server.region)?context.server.region:'unknown'
  return reply(200,{network,database,region,observedHttpsIpv4,cloudDeploymentVerified:false,egressAddressStabilityVerified:false})
 }
}
export const onRequest=createEgressProbe()
