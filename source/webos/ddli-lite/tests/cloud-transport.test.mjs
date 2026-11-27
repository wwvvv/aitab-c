import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {apiMethods,publicPaths,transportMethods,requestBodyLimit,responseBodyLimit} from '../src/cloud-routes.mjs'
import {createPublic} from '../src/public.mjs'
import {createMakersHandler} from '../src/makers-handler.mjs'
import {createHttpsProxy} from '../src/https-proxy.mjs'
import {startApiServer} from '../src/api-server.mjs'
import {signServiceRequest} from '../src/service-auth.mjs'

const origin='https://site.fixture.invalid',upstream='https://api.fixture.invalid',key='a'.repeat(64)
const env={DDLI_LITE_ORIGIN:origin,DDLI_API_ORIGIN:upstream,DDLI_SERVICE_KEY:key}
const context=(path,init={})=>({env,request:new Request('http://internal:9000'+path,init)})
function wire(port,path,{method='GET',headers=new Headers(),body}={}){
  return new Promise((resolve,reject)=>{
    const h=new Headers(headers);if(!h.has('host'))h.set('host',new URL(upstream).host)
    const request=http.request({hostname:'127.0.0.1',port,path,method,headers:Object.fromEntries(h)},response=>{
      const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('error',reject)
      response.on('end',()=>{
        const out=new Headers()
        for(let i=0;i<response.rawHeaders.length;i+=2)out.append(response.rawHeaders[i],response.rawHeaders[i+1])
        resolve(new Response(method==='HEAD'||[204,205,304].includes(response.statusCode)?null:Buffer.concat(chunks),{status:response.statusCode,headers:out}))
      })
    })
    request.on('error',reject);request.end(body)
  })
}
function signed(path,method='GET',body=Buffer.alloc(0)){
  const headers=new Headers({origin})
  for(const [name,value] of Object.entries(signServiceRequest({key,method,target:path,headers,body})))headers.set(name,value)
  return {method,headers,body:method==='GET'||method==='HEAD'?undefined:body}
}

test('shared contract covers every public runtime route and strict current admin routes',()=>{
  const pub=createPublic({origin,wallpapers:{}})
  assert.deepEqual([...publicPaths].sort(),[...pub.paths].sort())
  for(const path of publicPaths)assert.deepEqual(transportMethods(path),path==='/stat/updateSearchEngien'?['POST']:['GET','HEAD'])
  for(const path of ['/dtab/site-settings','/dtab/site/help','/dtab/site/contact'])assert.deepEqual(apiMethods.get(path),['GET','HEAD'])
  for(const [path,methods]of [
    ['/dtab/admin/capabilities',['GET']],['/dtab/admin/backups',['GET']],
    ['/dtab/admin/backups/manual/site_2026-11-04.dump',['GET','DELETE']],
    ['/dtab/admin/backups/scheduled/site.1.dump',['GET','DELETE']],
    ['/dtab/admin/websites',['GET','POST']],['/dtab/admin/wallpapers',['GET','POST']],
    ['/dtab/admin/apps',['GET']],['/dtab/admin/users/member_1',['DELETE']],
    ['/dtab/admin/websites/A-b1',['PUT','DELETE']],
    ['/dtab/admin/wallpapers/A-b1',['PUT','DELETE']],['/dtab/admin/apps/widget-'+'a'.repeat(24),['PUT','DELETE']],['/dtab/admin/apps/web-'+'a'.repeat(24),['PUT','DELETE']]
  ])assert.deepEqual(transportMethods(path),methods)
  for(const path of ['/dtab/admin/websites/a_b','/dtab/admin/websites/'+'x'.repeat(41),
    '/dtab/admin/widgets','/dtab/admin/apps/widget-'+'A'.repeat(24),'/dtab/admin/apps/web-'+'a'.repeat(23),
    '/dtab/admin/backups/other/file.dump','/dtab/admin/backups/manual/../file.dump',
    '/dtab/admin/backups/manual/.dump','/dtab/admin/backups/manual/file.sql',
    '/dtab/admin/backups/manual/a%2Fb.dump','/dtab/admin/capabilities/extra'])assert.equal(transportMethods(path),undefined,path)
  assert.equal(requestBodyLimit('/stat/updateSearchEngien',new Headers()),1024)
  assert.equal(responseBodyLimit('/dtab/admin/backups/manual/site.dump',new Response('x',{headers:{'content-type':'application/octet-stream'}})),30*1024*1024)
  assert.equal(responseBodyLimit('/dtab/admin/backups/manual/site.dump',Response.json({})),1024*1024)
})

test('Makers to real loopback API reaches local public catalog/weather updates, HEAD and capabilities',async()=>{
  let version=1,calls=0
  const pub=createPublic({origin,fetchImpl:async()=>{throw Error('EXTERNAL_FETCH_FORBIDDEN')},
    websites:{listPublic:async()=>({code:200,data:{version}})},
    widgets:{listPublic:async()=>({code:200,data:{version}}),random:async()=>({code:200,data:{version}})},
    wallpapers:{categories:async()=>({code:200,data:{version}})},
    weather:{paths:new Set(['/api/getWeather']),get:async()=>({code:200,data:{version}})}})
  const runtime={config:{origin},handle:async request=>{
    calls++
    assert.equal(request.headers.get('authorization'),null)
    assert.equal([...request.headers.keys()].some(name=>name.includes('signature')||name.includes('nonce')),false)
    if(new URL(request.url).pathname==='/dtab/admin/capabilities')return Response.json({backups:{enabled:false,readOnly:true},notesV2:true,historyRestore:true})
    return pub.handle(request)
  }}
  const server=await startApiServer({runtime,key,apiOrigin:upstream,port:0})
  const handler=createMakersHandler({fetcher:(url,init)=>{
    assert.equal(new URL(url).origin,upstream);assert.equal(init.redirect,'manual')
    return wire(server.port,new URL(url).pathname+new URL(url).search,init)
  }})
  try{
    for(const path of ['/website/list','/widget/list','/wallpaper/main-category','/api/getWeather']){
      const response=await handler(context(path,{headers:{cookie:'ddli_web_token=fixture',authorization:'discard'}}))
      assert.equal(response.status,200,path);assert.equal((await response.json()).data.version,1)
    }
    version=2
    assert.equal((await (await handler(context('/website/list'))).json()).data.version,2)
    const head=await handler(context('/wallpaper/main-category',{method:'HEAD'}));assert.equal(head.status,200);assert.equal(await head.text(),'')
    assert.equal((await (await handler(context('/dtab/admin/capabilities'))).json()).backups.enabled,false)
    const stat=await handler(context('/stat/updateSearchEngien',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({key:'fixture',useTotal:1})}))
    assert.equal(stat.status,200);assert.equal((await stat.json()).data.collected,false)
    const before=calls
    assert.equal((await wire(server.port,'/website/list')).status,403)
    assert.equal((await wire(server.port,'/wallpaper/main-category',{...signed('/wallpaper/main-category'),headers:{host:'other.invalid'}})).status,403)
    assert.equal(calls,before)
  }finally{await server.close()}
})

test('local readiness is exact, read-only and fails closed on database failure; audit events are sanitized',async()=>{
  let available=true,handled=0;const logs=[],queries=[]
  const runtime={config:{origin},pool:{query:async sql=>{queries.push(sql);if(!available)throw Error('credential=must-not-log');return {rows:[{'?column?':1}]}}},handle:async()=>{handled++;return Response.json({ok:true})}}
  const server=await startApiServer({runtime,key,apiOrigin:upstream,port:0,logger:event=>logs.push(event)})
  const local={host:'127.0.0.1:'+server.port}
  try{
    const good=await wire(server.port,'/healthz',{headers:local});assert.equal(good.status,200);assert.deepEqual(await good.json(),{ready:true})
    const head=await wire(server.port,'/healthz',{method:'HEAD',headers:local});assert.equal(head.status,200);assert.equal(await head.text(),'')
    assert.equal((await wire(server.port,'/healthz')).status,403)
    assert.equal((await wire(server.port,'/healthz',{method:'POST',headers:local})).status,405)
    assert.equal((await wire(server.port,'/healthz?token=must-not-log',{headers:local})).status,403)
    available=false
    const down=await wire(server.port,'/healthz',{headers:local});assert.equal(down.status,503);assert.deepEqual(await down.json(),{ready:false})
    assert.equal((await wire(server.port,'/dtab/admin/capabilities')).status,403)
    assert.equal(handled,0);assert.deepEqual(queries,['SELECT 1','SELECT 1','SELECT 1'])
    assert.ok(logs.length>=7)
    for(const entry of logs){assert.deepEqual(Object.keys(entry).sort(),['durationMs','event','method','status']);assert.ok(entry.durationMs>=0)}
    assert.equal(JSON.stringify(logs).includes('must-not-log'),false)
  }finally{await server.close()}
})

test('site help/contact 302 crosses both transports without credentials, bodies, cookies or signature headers',async()=>{
  let location='https://help.fixture.invalid/guide',status=302
  const runtime={config:{origin},handle:async()=>new Response('private response must be dropped',{status,headers:{
    location,'set-cookie':'vendor=private; Path=/','x-dtab-service-signature':'private','authorization':'private'
  }})}
  const server=await startApiServer({runtime,key,apiOrigin:upstream,port:0})
  const handler=createMakersHandler({fetcher:(url,init)=>wire(server.port,new URL(url).pathname,init)})
  try{
    for(const path of ['/dtab/site/help','/dtab/site/contact']){
      const response=await handler(context(path))
      assert.equal(response.status,302);assert.equal(response.headers.get('location'),location)
      assert.equal(response.headers.get('referrer-policy'),'no-referrer');assert.equal(await response.text(),'')
      assert.equal(response.headers.getSetCookie().length,0);assert.equal(response.headers.get('authorization'),null);assert.equal(response.headers.get('x-dtab-service-signature'),null)
    }
    for(const bad of ['/relative','javascript:alert(1)','https://user:password@help.fixture.invalid/']){
      location=bad;assert.equal((await handler(context('/dtab/site/help'))).status,502)
    }
    location='https://help.fixture.invalid/guide'
    status=307;assert.equal((await handler(context('/dtab/site/help'))).status,502)
    status=302;assert.equal((await handler(context('/dtab/auth/session'))).status,502)
    // Check the HTTPS proxy independently as well as the API's redirect guard.
    const proxy=createHttpsProxy({upstream,origin,key,fetcher:async()=>new Response(null,{status:302,headers:{location:'//other.invalid'}})})
    assert.equal((await proxy(new Request(origin+'/dtab/site/help'))).status,502)
  }finally{await server.close()}
})

test('explicit API override is HTTPS only, fixed per active Makers instance, and default proxy destination stays fixed',async()=>{
  assert.throws(()=>createHttpsProxy({upstream,origin,key}),/UPSTREAM_FIXED/)
  assert.doesNotThrow(()=>createHttpsProxy({upstream,allowedUpstream:upstream,origin,key}))
  let calls=0
  const handler=createMakersHandler({fetcher:async url=>{calls++;assert.equal(new URL(url).origin,upstream);return Response.json({code:200})}})
  assert.equal((await handler({...context('/compat/status'),env:{...env,DDLI_API_ORIGIN:'http://api.fixture.invalid'}})).status,503)
  assert.equal((await handler(context('/compat/status'))).status,200)
  assert.equal((await handler({...context('/compat/status'),env:{...env,DDLI_API_ORIGIN:'https://changed.invalid'}})).status,503)
  assert.equal((await handler(context('/compat/status'))).status,503);assert.equal(calls,1)
})
