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

for(const plain of [false,true])test(`internal ${plain?'plain-like':'real'} Request preserves body, CSRF, cookies and signed CAS payload`,async()=>{
  const verifier=createServiceVerifier({key}),body='{"baseVersion":7,"navConfig":[]}'
  const handler=createMakersHandler({initialDesktop,fetcher:async(url,init)=>{
    assert.equal(url,'https://tabapi.ddli.cn/dtab/desktop?v=7')
    assert.equal(init.headers.get('origin'),origin)
    assert.equal(init.headers.get('x-dtab-csrf'),'fixture')
    assert.equal(init.headers.get('cookie'),'ddli_web_token=fixture')
    assert.equal(init.body.toString(),body)
    assert.equal(verifier({method:init.method,target:'/dtab/desktop?v=7',headers:init.headers,body:init.body}),true)
    return new Response('{"code":409}',{status:409})
  }})
  const c=context('/dtab/desktop?v=7',{method:'PUT',body,headers:{origin,'x-dtab-csrf':'fixture',cookie:'ddli_web_token=fixture'}})
  if(plain)c.request={url:c.request.url,method:'PUT',headers:c.request.headers,text:async()=>body}
  assert.equal((await handler(c)).status,409)
})

test('POST plain stream body and anonymous 401 / multiple Set-Cookie survive normalization',async()=>{
  let calls=0
  const handler=createMakersHandler({initialDesktop,fetcher:async(url,init)=>{
    calls++
    if(init.method==='POST')assert.equal(init.body.toString(),'{}')
    const headers=new Headers({'content-type':'application/json'})
    headers.append('set-cookie','ddli_web_token=; Max-Age=0; Path=/dtab; HttpOnly; Secure')
    headers.append('set-cookie','ddli_web_token=; Max-Age=0; Path=/; HttpOnly; Secure')
    return new Response('{"code":401}',{status:401,headers})
  }})
  for(const route of ['/dtab/auth/session','/dtab/auth/login']){
    const c=context(route,route.endsWith('login')?{method:'POST',headers:{origin},body:'{}'}:{})
    if(c.request.method==='POST')c.request={url:c.request.url,method:c.request.method,headers:c.request.headers,body:c.request.body}
    const response=await handler(c)
    assert.equal(response.status,401);assert.equal(response.headers.getSetCookie().length,2)
    assert.deepEqual(await response.json(),{code:401})
  }
  assert.equal(calls,2)
})

test('foreign and missing write Origins never reach upstream; paths do not select host',async()=>{
  let calls=0
  const handler=createMakersHandler({initialDesktop,fetcher:async()=>{calls++;return new Response('{}')}})
  for(const route of ['/dtab/auth/session','/catalog/desktop-template','/compat/status'])
    assert.equal((await handler(context(route,{headers:{origin:'https://evil.invalid'}}))).status,403)
  for(const headers of [{},{origin:''},{origin:'https://evil.invalid'}])
    assert.equal((await handler(context('/dtab/auth/login',{method:'POST',headers,body:'{}'}))).status,403)
  for(const route of ['/unknown','/ddli.cn/probe','//evil.invalid/dtab/auth/session'])
    assert.equal((await handler(context(route))).status,404)
  assert.equal(calls,0)
})

test('compat status and published template routes use the signed independent API',async()=>{
  const calls=[],verifier=createServiceVerifier({key})
  let version='2'
  const handler=createMakersHandler({initialDesktop,fetcher:async(url,init)=>{
    calls.push(url)
    const target=new URL(url).pathname+new URL(url).search
    assert.equal(verifier({method:init.method,target,headers:init.headers,body:Buffer.alloc(0)}),true)
    assert.equal(init.body,undefined)
    return target.includes('templateVersion=1')?Response.json({code:404},{status:404}):Response.json({code:200,data:{version}})
  }})
  assert.equal((await handler(context('/compat/status'))).status,200);assert.equal(calls.length,1)
  for(const route of ['/catalog/desktop-template','/aitab/defaultNavConfig','/aitab/defaultBaseConfig','/aitab/defaultUnionConfig']){
    const response=await handler(context(route));assert.equal(response.status,200)
    assert.equal((await response.json()).data.version,'2')
  }
  version='3';assert.equal((await (await handler(context('/catalog/desktop-template'))).json()).data.version,'3')
  assert.equal((await handler(context('/catalog/desktop-template?templateVersion=1'))).status,404)
  assert.equal(calls.at(-1),'https://tabapi.ddli.cn/catalog/desktop-template?templateVersion=1')
})

test('template transport failures never fall back to stale packaged defaults; HEAD is read-only',async()=>{
  for(const mode of ['offline','redirect','unavailable','head']){
    let calls=0
    const handler=createMakersHandler({initialDesktop,fetcher:async(url,init)=>{
      calls++;assert.equal(url,'https://tabapi.ddli.cn/catalog/desktop-template')
      if(mode==='offline')throw Error('offline')
      if(mode==='redirect')return new Response(null,{status:302,headers:{location:'https://other.invalid'}})
      if(mode==='unavailable')return Response.json({code:503},{status:503})
      assert.equal(init.method,'HEAD');assert.equal(init.body,undefined);return new Response(null,{status:200})
    }})
    const response=await handler(context('/catalog/desktop-template',mode==='head'?{method:'HEAD'}:{}))
    assert.equal(response.status,mode==='head'?200:mode==='unavailable'?503:502)
    if(mode==='head')assert.equal(await response.text(),'')
    assert.equal(calls,1)
    assert.equal((await handler(context('/catalog/desktop-template',{method:'POST',headers:{origin},body:'{}'}))).status,405)
    assert.equal(calls,1)
  }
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
  assert.equal((await handler(context('/dtab/auth/login',{method:'POST',headers:{origin},body:'x'.repeat(510001)}))).status,413)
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
