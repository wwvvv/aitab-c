import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {createHttpsProxy} from '../src/https-proxy.mjs'
import {cloudConfig} from './makers-region-config.mjs'

const makersKeys=['DDLI_LITE_ORIGIN','DDLI_SERVICE_KEY','DDLI_API_ORIGIN']
export function validateMakersConfig(env){
 if(!env||typeof env!=='object'||Array.isArray(env)||Object.keys(env).some(key=>!makersKeys.includes(key)))throw Error('MAKERS_CONFIG_INVALID')
 if(Object.values(env).some(value=>typeof value!=='string'||/REPLACE|example\.invalid/i.test(value)))throw Error('PLACEHOLDER_CONFIG')
 const upstream=env.DDLI_API_ORIGIN||'https://tabapi.ddli.cn'
 createHttpsProxy({upstream,allowedUpstream:env.DDLI_API_ORIGIN,origin:env.DDLI_LITE_ORIGIN,key:env.DDLI_SERVICE_KEY,writes:true})
 return {origin:env.DDLI_LITE_ORIGIN,apiOrigin:upstream}
}
// Offline inspection reports only what the local candidate proves.
export function checkMakersReadiness({env,edgeone,manifest}){
 const blockers=[]
 try{validateMakersConfig(env)}catch{blockers.push('RUNTIME_CONFIG_NOT_READY')}
 if(manifest?.localCheck!==false)blockers.push('NOT_CLOUD_CANDIDATE')
 if(manifest?.origin!==env?.DDLI_LITE_ORIGIN)blockers.push('CANDIDATE_ORIGIN_MISMATCH')
 if(edgeone?.nodeVersion!=='22.11.0'||edgeone?.cloudFunctions?.maxDuration!==30)blockers.push('BUILD_RUNTIME_CONFIG_MISMATCH')
 if(edgeone?.outputDirectory!=='public')blockers.push('STATIC_OUTPUT_MISMATCH')
 if(edgeone?.cloudFunctions?.includeFiles||edgeone?.cloudFunctions?.nodejs?.includeFiles)blockers.push('EXTRA_FILES_REQUIRE_SECRET_REVIEW')
 // Pinned CLI 1.6.40 normalizes the documented legacy shape into this shape.
 if(edgeone?.mainlandRegions||edgeone?.overseasRegions||edgeone?.cloudFunctions?.mainlandRegions||edgeone?.cloudFunctions?.overseasRegions)blockers.push('NON_CANONICAL_REGION_CONFIG')
 try{
  const regions=edgeone?.cloudFunctions?.regions
  if(regions){
   if(Object.keys(regions).some(key=>!['mainland','overseas'].includes(key))||Object.values(regions).some(value=>!Array.isArray(value)||value.length!==1))throw Error()
   cloudConfig({mainlandRegion:regions.mainland?.[0],overseasRegion:regions.overseas?.[0]})
  }
 }catch{blockers.push('INVALID_FUNCTION_REGION')}
 blockers.push('PROJECT_AND_ACCELERATION_REGION_UNCONFIRMED','MAKERS_TO_API_HTTPS_NOT_EXECUTED',
  'API_DATABASE_TLS_AND_MIGRATIONS_NOT_VERIFIED','API_EXTERNAL_SOURCES_NOT_EXECUTED',
  'CLOUD_ROUTES_AND_BROWSER_NOT_EXECUTED','DEPLOYMENT_NOT_AUTHORIZED')
 return {offlineInspectionCompleted:true,architecture:'makers-https-api-loopback-pg18',readyToDeploy:false,blockers,writesPerformed:false,cloudDeployed:false}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const args=process.argv.slice(2)
  if(args.length!==4||args[0]!=='--config'||args[2]!=='--candidate')throw Error()
  const json=async file=>JSON.parse(await readFile(file,'utf8'))
  const env=await json(path.resolve(args[1])),root=path.resolve(args[3])
  const result=checkMakersReadiness({env,edgeone:await json(path.join(root,'edgeone.json')),manifest:await json(path.join(root,'assembly-manifest.json'))})
  console.log(JSON.stringify(result,null,2));process.exitCode=2
 }catch{console.log(JSON.stringify({offlineInspectionCompleted:false,readyToDeploy:false,reason:'INVALID_INPUT',cloudDeployed:false}));process.exitCode=2}
}
