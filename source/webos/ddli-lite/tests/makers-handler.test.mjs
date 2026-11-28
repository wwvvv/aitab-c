import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {createMakersHandler} from '../src/makers-handler.mjs'
import {createServiceVerifier} from '../src/service-auth.mjs'
import {assembleMakers} from '../scripts/assemble-makers.mjs'
import {verifyOfficial} from '../scripts/verify-official.mjs'

const origin='https://site.example.invalid',key='a'.repeat(64)
const env=()=>({DDLI_LITE_ORIGIN:origin,DDLI_SERVICE_KEY:key})
const initialDesktop={schemaVersion:1,navConfig:[],baseConfig:{},unionConfig:[]}
const context=(route,init={},environment=env())=>({env:environment,request:new Request('http://internal:9000'+route,init)})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

test('makers rejects retired API prefixes before calling upstream',async()=>{
  let calls=0
  const handler=createMakersHandler({initialDesktop,fetcher:async()=>{calls++;return Response.json({code:200})}})
  for(const route of ['/dtab/desktop','/dtab/auth/session','/dtab/assets','/ddli-ai/v1/status','/ddli-ai/v1/chat/completions']){
    const response=await handler(context(route))
    assert.equal(response.status,404)
    assert.equal(response.headers.get('cache-control'),'no-store')
  }
  assert.equal(calls,0)
})


test('foreign and missing write Origins never reach upstream; paths do not select host',async()=>{
  let calls=0
  const handler=createMakersHandler({initialDesktop,fetcher:async()=>{calls++;return new Response('{}')}})
  for(const route of ['/catalog/desktop-template','/compat/status'])
    assert.equal((await handler(context(route,{headers:{origin:'https://evil.invalid'}}))).status,403)
  for(const headers of [{origin:''},{origin:'https://evil.invalid'}])
    assert.equal((await handler(context('/compat/status',{method:'POST',headers,body:'{}'}))).status,403)
  for(const headers of [{},{origin}])
    assert.equal((await handler(context('/compat/status',{method:'POST',headers,body:'{}'}))).status,405)
  assert.equal((await handler(context('/stat/updateSearchEngien',{method:'POST',body:'{}'}))).status,403)
  for(const route of ['/dtab/auth/session','/dtab/auth/login','/ddli-ai/v1/status'])
    assert.equal((await handler(context(route,{method:'POST',headers:{origin},body:'{}'}))).status,404)
  for(const route of ['/unknown','/ddli.cn/probe','//evil.invalid/dtab/auth/session'])
    assert.equal((await handler(context(route))).status,404)
  assert.equal(calls,0)
})


test('current template routes use signed upstream and retired API routes do not',async()=>{
  const calls=[],verifier=createServiceVerifier({key})
  const handler=createMakersHandler({initialDesktop,fetcher:async(url,init)=>{
    calls.push(url)
    const target=new URL(url).pathname+new URL(url).search
    assert.equal(verifier({method:init.method,target,headers:init.headers,body:Buffer.alloc(0)}),true)
    return Response.json({code:200,data:{version:'fixture'}})
  }})
  assert.equal((await handler(context('/catalog/desktop-template'))).status,200)
  for(const route of ['/dtab/desktop','/dtab/reader/books','/ddli-ai/v1/status']){
    assert.equal((await handler(context(route))).status,404)
  }
  assert.deepEqual(calls,['https://tabapi.ddli.cn/catalog/desktop-template'])
})

test('bad startup configuration can recover, but configuration drift latches closed',async()=>{
  for(const bad of [{}, {...env(),DDLI_LITE_ORIGIN:'http://site.example.invalid'}, {...env(),DDLI_LITE_ORIGIN:origin+'/'}, {...env(),DDLI_SERVICE_KEY:'invalid'}]){
    const handler=createMakersHandler({initialDesktop,fetcher:async()=>Response.json({code:200})})
    assert.equal((await handler(context('/compat/status',{},bad))).status,503)
    assert.equal((await handler(context('/compat/status'))).status,200)
  }
  for(const changed of [{...env(),DDLI_SERVICE_KEY:'b'.repeat(64)},{...env(),DDLI_LITE_ORIGIN:'https://other.invalid'},{}]){
    const handler=createMakersHandler({initialDesktop,fetcher:async()=>Response.json({code:200})})
    assert.equal((await handler(context('/compat/status'))).status,200)
    assert.equal((await handler(context('/compat/status',{},changed))).status,503)
    assert.equal((await handler(context('/compat/status'))).status,503)
  }
})

test('unsupported cookie runtime and oversize/malformed requests fail closed',async()=>{
  const handler=createMakersHandler({initialDesktop,fetcher:async()=>Response.json({code:200})})
  const descriptor=Object.getOwnPropertyDescriptor(Headers.prototype,'getSetCookie')
  try{
    Object.defineProperty(Headers.prototype,'getSetCookie',{value:undefined,configurable:true})
    assert.equal((await handler(context('/compat/status'))).status,503)
  }finally{Object.defineProperty(Headers.prototype,'getSetCookie',descriptor)}
  assert.equal((await handler(context('/compat/status'))).status,200)
  assert.equal((await handler({env:env(),request:{url:'invalid'}})).status,503)
  assert.equal((await handler(context('/dtab/auth/login',{method:'POST',headers:{origin},body:'x'.repeat(510001)}))).status,404)
})

test('fresh assembly contains HTTPS sources, exact manifest hashes and executable entry, no PG runtime',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'ddli-makers-slice-'))
  t.after(()=>rm(root,{recursive:true,force:true})) // Only this exact test-owned directory.
  const stage=path.join(root,'stage'),output=path.join(root,'candidate')
  await mkdir(stage)
  const files=[],requests=[]
  const put=async(relative,value)=>{
    const bytes=Buffer.from(value),file=path.join(stage,relative)
    await mkdir(path.dirname(file),{recursive:true});await writeFile(file,bytes)
    files.push({path:relative,bytes:bytes.length,sha256:sha(bytes)});return bytes
  }
  for(let i=0;i<590;i++){
    const url=i===0?'/index.html':`/assets/${i}.txt`,bytes=await put('public'+url,i===0?'fixture':String(i))
    requests.push({url,status:200,type:'text/plain',bytes:bytes.length,sha256:sha(bytes)})
  }
  await put('src/generated/makers-native.json',JSON.stringify({schemaVersion:1,origin,index:'fixture',desktopBoot:'desktop',appBoot:'app'}))
  await writeFile(path.join(stage,'native-delivery.json'),JSON.stringify({schemaVersion:1,passed:true,origin,staticFiles:590,bootVariants:2,files,requests}))
  const defaultsFile=path.join(root,'defaults.json');await writeFile(defaultsFile,JSON.stringify(initialDesktop))
  await assembleMakers({nativeStage:stage,defaultsFile,origin,output})
  const manifest=JSON.parse(await readFile(path.join(output,'assembly-manifest.json')))
  for(const file of manifest.files){
    const bytes=await readFile(path.join(output,file.path))
    assert.equal(bytes.length,file.bytes);assert.equal(sha(bytes),file.sha256)
  }
  for(const name of ['makers-handler','https-proxy','service-auth','cloud-routes','component-transport'])assert.ok(manifest.files.some(f=>f.path===`webos/ddli-lite/src/${name}.mjs`))
  assert.equal(manifest.files.some(f=>/src\/(runtime|auth-handler|documents)\.mjs/.test(f.path)),false)
  const entry=path.join(output,'webos/ddli-lite/generated/entry.mjs')
  const originalFetch=globalThis.fetch,calls=[]
  try{
    globalThis.fetch=async(url,init)=>{
      calls.push(url);assert.ok(['https://tabapi.ddli.cn/compat/status','https://tabapi.ddli.cn/catalog/desktop-template'].includes(url))
      assert.equal(init.method,'GET')
      return Response.json({code:200,data:{version:'fixture-upstream'}})
    }
    const {onRequest}=await import(pathToFileURL(entry).href)
    assert.equal((await onRequest(context('/compat/status'))).status,200)
    const response=await onRequest(context('/catalog/desktop-template'))
    assert.equal(response.status,200);assert.equal((await response.json()).data.version,'fixture-upstream')
    assert.equal(calls.length,2)
  }finally{globalThis.fetch=originalFetch}
  await writeFile(entry,'// drift')
  await assert.rejects(verifyOfficial(output),/ASSEMBLY_BYTES_CHANGED/)
})
