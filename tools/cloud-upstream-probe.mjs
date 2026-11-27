import path from 'node:path'
import {pathToFileURL} from 'node:url'
export const upstreamProbeTargets=Object.freeze([
 {name:'forecast',url:'https://api.open-meteo.com/v1/forecast?latitude=39.9&longitude=116.4&current=temperature_2m',format:'json'},
 {name:'air-quality',url:'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=39.9&longitude=116.4&current=pm2_5',format:'json'},
 {name:'city-search',url:'https://geocoding-api.open-meteo.com/v1/search?name=Beijing&count=1&language=zh',format:'json'},
 {name:'itab-location',url:'https://base.itab.link/api/getLocation?lang=cn',format:'json'},
 {name:'itab-weather-icon',url:'https://files.itab.link/itab/weather/icon/100-fill.svg',format:'image'},
])
export async function probeUpstreams({fetcher=fetch}={}){
 const checks=await Promise.all(upstreamProbeTargets.map(async target=>{
  const start=Date.now()
  try{
   const response=await fetcher(target.url,{redirect:'error',signal:AbortSignal.timeout(7000),headers:{Accept:target.format==='json'?'application/json':'image/*'}})
   const reader=response.body?.getReader(),chunks=[];let bytes=0
   if(!reader)throw Error()
   try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>65536){await reader.cancel();throw Error()}chunks.push(part.value)}}finally{reader.releaseLock()}
   const body=Buffer.concat(chunks),type=response.headers.get('content-type')||''
   const valid=target.format==='json'?Boolean(JSON.parse(body.toString('utf8'))&&/json/i.test(type)):/^image\//i.test(type)&&bytes>0
   return {name:target.name,passed:response.ok&&valid,status:response.status,bytes,elapsedMs:Date.now()-start}
  }catch{return {name:target.name,passed:false,reason:'UPSTREAM_UNREACHABLE_OR_INVALID',elapsedMs:Date.now()-start}}
 }))
 return {checkedAt:new Date().toISOString(),passed:checks.every(check=>check.passed),checks,scope:'current-process-network-only',cloudVerified:false}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=='--run'){console.error('EXPLICIT_RUN_REQUIRED');process.exitCode=2}
 else{const report=await probeUpstreams();console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1}
}
