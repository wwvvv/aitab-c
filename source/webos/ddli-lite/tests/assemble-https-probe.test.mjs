import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {assembleHttpsProbe} from '../scripts/assemble-https-probe.mjs'
import {createServiceVerifier} from '../src/service-auth.mjs'
import {testPgPassword} from './test-pg-credentials.mjs'

const execute=promisify(execFile)
const token='isolated-probe-test-token-never-a-real-secret'
const serviceKey='c'.repeat(64)
const frontend='https://frontend.example.test',api='https://allowed-api.example.test'
const makeEnv=time=>({
 DDLI_PROBE_TOKEN:token,DDLI_PROBE_EXPIRES_AT:new Date(time+60000).toISOString(),
 DDLI_LITE_ORIGIN:frontend,DDLI_API_ORIGIN:api,DDLI_SERVICE_KEY:serviceKey
})
function request({method='POST',search='',authorization='Bearer '+token,body}={}){
 return new Request('https://independent-probe.example.test/check'+search,{
  method,headers:{authorization},...(body===undefined?{}:{body})
 })
}
async function freshOutput(t){
 const parent=await fs.mkdtemp(path.join(tmpdir(),'ddli-isolated-probe-test-'))
 t.after(()=>fs.rm(parent,{recursive:true,force:true}))
 return path.join(parent,'probe')
}
async function files(directory,prefix=''){
 const result=[]
 for(const entry of await fs.readdir(directory,{withFileTypes:true})){
  const relative=prefix+entry.name
  if(entry.isDirectory())result.push(...await files(path.join(directory,entry.name),relative+'/'))
  else result.push(relative)
 }
 return result.sort()
}
const entryUrl=output=>pathToFileURL(path.join(output,'cloud-functions/check.js')).href

test('the existing CLI builds an importable minimal probe without copying environment credentials or overwriting a destination',async t=>{
 const output=await freshOutput(t)
 const script=fileURLToPath(new URL('../scripts/assemble-https-probe.mjs',import.meta.url))
 const run=await execute(process.execPath,[script,output],{env:{
  ...process.env,DDLI_PROBE_TOKEN:token,DDLI_SERVICE_KEY:serviceKey,
  DDLI_LITE_DATABASE_URL:`postgresql://must-not-copy:${encodeURIComponent(testPgPassword)}@127.0.0.1/ddli_lite_unused`
 }})
 assert.deepEqual(JSON.parse(run.stdout),{prepared:true,deployed:false,containsCredentials:false})
 const names=await files(output)
 assert.deepEqual(names,[
  'cloud-functions/check.js','edgeone.json','package.json','public/index.html',
  'scripts/cloud-api-probe.mjs','src/app-center-stats-contract.mjs','src/cloud-routes.mjs',
  'src/component-transport.mjs','src/https-proxy.mjs','src/reader-contract.mjs','src/service-auth.mjs'
 ])
 for(const name of names){
  const text=await fs.readFile(path.join(output,name),'utf8')
  for(const secret of [token,serviceKey,'must-not-copy:private'])assert.equal(text.includes(secret),false)
 }
 const entry=await import(entryUrl(output))
 const shared=await import(pathToFileURL(path.join(output,'scripts/cloud-api-probe.mjs')).href)
 assert.equal(entry.createApiProbe,shared.createApiProbe)
 assert.equal(entry.onRequest,shared.onRequest)
 for(const name of names.filter(name=>name.startsWith('src/')||name.startsWith('scripts/'))){
  assert.deepEqual(await fs.readFile(path.join(output,name)),await fs.readFile(new URL('../'+name,import.meta.url)))
 }
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(output,'edgeone.json'),'utf8')).cloudFunctions.regions,
  {mainland:['ap-shanghai']})
 const entryBefore=await fs.readFile(path.join(output,'cloud-functions/check.js'))
 await assert.rejects(assembleHttpsProbe({output}),{code:'EEXIST'})
 assert.deepEqual(await fs.readFile(path.join(output,'cloud-functions/check.js')),entryBefore)
})

test('the assembled handler rejects invalid or expired tokens and requires a bodyless POST before any fetch',async t=>{
 const output=await freshOutput(t)
 await assembleHttpsProbe({output})
 const {createApiProbe}=await import(entryUrl(output))
 const time=Date.now(),env=makeEnv(time)
 let calls=0
 const handler=createApiProbe({now:()=>time,fetcher:async()=>{calls++;throw Error('unexpected network attempt')}})
 const cases=[
  {env:{},request:request(),status:404},
  {env:{...env,DDLI_PROBE_TOKEN:'short'},request:request(),status:404},
  {env,request:request({authorization:'Bearer incorrect'}),status:404},
  {env:{...env,DDLI_PROBE_EXPIRES_AT:new Date(time).toISOString()},request:request(),status:404},
  {env:{...env,DDLI_PROBE_EXPIRES_AT:new Date(time+3600001).toISOString()},request:request(),status:404},
  {env:{...env,DDLI_PROBE_EXPIRES_AT:'invalid'},request:request(),status:404},
  {env,request:request({method:'GET'}),status:400},
  {env,request:request({search:'?upstream=https://unapproved.example.test'}),status:400},
  {env,request:request({body:'{"upstream":"https://unapproved.example.test"}'}),status:400}
 ]
 for(const item of cases){
  const response=await handler({env:item.env,request:item.request})
  assert.equal(response.status,item.status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
 }
 assert.equal(calls,0)
})

test('the assembled onRequest signs an empty upstream GET to the configured allowed API and only returns diagnostic fields',async t=>{
 const output=await freshOutput(t)
 await assembleHttpsProbe({output})
 const env=makeEnv(Date.now()),verify=createServiceVerifier({key:serviceKey})
 // Install before import so onRequest captures this no-network fetcher. It is
 // also globalThis.fetch, exercising the real allowedUpstream identity check.
 const fetcher=t.mock.method(globalThis,'fetch',async(target,options)=>{
  assert.equal(target,api+'/ddli.cn/probe')
  assert.equal(options.method,'GET')
  assert.equal(options.redirect,'manual')
  assert.equal(options.body,undefined)
  assert.equal(options.headers.has('authorization'),false)
  assert.equal(verify({method:options.method,target:'/ddli.cn/probe',headers:options.headers,body:Buffer.alloc(0)}),true)
  return Response.json({
   pgMajor:18,schema:2,ssl:true,tls:'TLSv1.3',
   database:'must-not-be-exposed',connectionPassword:'must-not-be-exposed'
  })
 })
 const {onRequest}=await import(entryUrl(output))
 const response=await onRequest({
  env,request:request(),clientIp:'203.0.113.9',
  geo:{city:'private-value',latitude:1,'invalid key':'private-value'}
 })
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(await response.json(),{
  apiReachable:true,pgMajor:18,schema:2,ssl:true,tls:'TLSv1.3',
  platformContext:{clientIpPresent:true,geoKeys:['city','latitude']},
  cloudDeploymentVerified:false
 })
 assert.equal(fetcher.mock.calls.length,1)
 for(const upstream of ['http://allowed-api.example.test','https://allowed-api.example.test/path']){
  const rejected=await onRequest({env:{...env,DDLI_API_ORIGIN:upstream},request:request()})
  assert.equal(rejected.status,502)
 }
 assert.equal(fetcher.mock.calls.length,1)
})
