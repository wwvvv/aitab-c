import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {createMakersHandler} from '../src/makers-handler.mjs'
import {createHttpsProxy} from '../src/https-proxy.mjs'
import {startApiServer} from '../src/api-server.mjs'
import {createServiceVerifier,signServiceRequest} from '../src/service-auth.mjs'
import {componentRoute,requestBodyLimit,responseBodyLimit,FILE_RESPONSE_LIMIT,MULTIPART_REQUEST_LIMIT} from '../src/component-transport.mjs'
import {createComponentHandler} from '../src/component-handler.mjs'
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs'

const origin='https://site.example',upstream='https://tabapi.ddli.cn',key='a'.repeat(64)
const prefix='/dtab/components',filePath=prefix+'/files/'+randomUUID()
const initialDesktop={schemaVersion:1,navConfig:[],baseConfig:{},unionConfig:[]}
const env={DDLI_LITE_ORIGIN:origin,DDLI_SERVICE_KEY:key}
const headers={origin,'content-type':'multipart/form-data; boundary=byte-test','x-dtab-client':'newtab-v1','x-dtab-csrf':'fixture',cookie:'ddli_web_token=fixture'}
const multipart=Buffer.concat([Buffer.from('--byte-test\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),Buffer.alloc(600000,255),Buffer.from([0,255,128,13,10,254]),Buffer.from('\r\n--byte-test--\r\n')])
function wire(port,target,init={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port,path:target,method:init.method||'GET',headers:{...Object.fromEntries(new Headers(init.headers)),host:'tabapi.ddli.cn'}},res=>{
      const chunks=[];res.on('data',x=>chunks.push(x));res.on('error',reject)
      res.on('end',()=>{const h=new Headers();for(let i=0;i<res.rawHeaders.length;i+=2)h.append(res.rawHeaders[i],res.rawHeaders[i+1]);resolve(new Response([204,205,304].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:h}))})
    });req.on('error',reject);req.end(init.body)
  })
}
function maker(fetcher){return createMakersHandler({initialDesktop,fetcher})}
function request(path,init={}){return new Request('http://internal:9000'+path,init)}

test('exact shared routes, UUID handles and method contracts; budgets remain scoped',()=>{
  for(const name of ['status','subscriptions','orders','pdf/getCovertStatus'])assert.deepEqual(componentRoute(prefix+'/'+name).methods,['GET'])
  for(const name of ['subscribe','pay','uploadFile','downloadFile','records/getPage',...['pdfConversion','pdfConversionImage','imageToPdfConversion','wordConversion','excelConversion','pptConversion','mergeMorePdf','splitPdf','pdfEncrypt','pdfDecrypt','ocrImage'].map(x=>'pdf/'+x)])assert.deepEqual(componentRoute(prefix+'/'+name).methods,['POST'])
  assert.deepEqual(componentRoute(prefix+'/records/delete').methods,['DELETE'])
  assert.deepEqual(componentRoute(filePath).methods,['GET'])
  for(const path of [prefix,prefix+'/unknown',prefix+'/status/',prefix+'/pdf/anything',prefix+'/files/x',filePath+'/',prefix+'/%73tatus'])assert.equal(componentRoute(path),undefined)
  assert.equal(requestBodyLimit(prefix+'/uploadFile',new Headers(headers)),16*1024*1024)
  assert.equal(requestBodyLimit('/dtab/desktop',new Headers(headers)),510000)
  assert.equal(responseBodyLimit(filePath,new Response('{}',{headers:{'content-type':'application/json'}})),1048576)
})

test('wrapped retired request uses the native URL and never forwards',async()=>{
  let calls=0
  const handler=maker(async()=>{calls++;return new Response()})
  const result=await handler({env,request:{url:origin+'/compat/status',nativeRequest:request(prefix+'/uploadFile',{method:'POST',headers,body:multipart})}})
  assert.equal(result.status,404);assert.equal(result.headers.has('set-cookie'),false);assert.equal(calls,0)
})
for(const seam of ['native','plain-stream','plain-bytes','plain-arrayBuffer'])test(`${seam} multipart is signed byte-identically, CSRF and cookie retained`,async()=>{
  const verify=createServiceVerifier({key});let calls=0
  const handler=maker(async(url,init)=>{
    calls++;assert.equal(url,upstream+prefix+'/uploadFile');assert.deepEqual(init.body,multipart)
    assert.equal(init.headers.get('origin'),origin);assert.equal(init.headers.get('x-dtab-csrf'),'fixture');assert.equal(init.headers.get('cookie'),'ddli_web_token=fixture')
    assert.equal(verify({method:init.method,target:prefix+'/uploadFile',headers:init.headers,body:init.body}),true)
    return Response.json({code:200})
  })
  let input=request(prefix+'/uploadFile',{method:'POST',headers,body:multipart})
  if(seam==='plain-stream')input={url:input.url,method:input.method,headers:input.headers,body:input.body,text:()=>{throw Error('TEXT_FORBIDDEN')}}
  if(seam==='plain-bytes')input={url:input.url,method:input.method,headers:input.headers,body:multipart}
  if(seam==='plain-arrayBuffer')input={url:input.url,method:input.method,headers:input.headers,arrayBuffer:async()=>multipart}
  assert.equal((await handler({env,request:input})).status,200);assert.equal(calls,1)
})

test('Makers -> signed proxy -> loopback API preserves multipart and attachment, sanitizes headers',async()=>{
  let calls=0
  const payload=Buffer.alloc(1048577,255)
  const runtime={config:{origin},handle:async req=>{
    calls++;assert.equal(req.headers.get('origin'),origin)
    if(req.method==='POST'){
      assert.deepEqual(Buffer.from(await req.arrayBuffer()),multipart)
      assert.equal(req.headers.get('x-dtab-csrf'),'fixture')
      return Response.json({code:200})
    }
    return new Response(payload,{headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="a.pdf"','cache-control':'public','location':'https://vendor.invalid','x-vendor':'discard'}})
  }}
  const server=await startApiServer({runtime,key,apiOrigin:upstream,port:0})
  try{
    const handler=maker((url,init)=>{assert.equal(new URL(url).origin,upstream);return wire(server.port,new URL(url).pathname,init)})
    assert.equal((await handler({env,request:request(prefix+'/uploadFile',{method:'POST',headers,body:multipart})})).status,200)
    const response=await handler({env,request:request(filePath,{headers:{origin}})})
    assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),payload)
    assert.equal(response.headers.get('content-disposition'),'attachment; filename="a.pdf"')
    assert.equal(response.headers.get('content-type'),'application/pdf');assert.equal(response.headers.get('cache-control'),'no-store')
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('location'),null);assert.equal(response.headers.get('x-vendor'),null)
    assert.equal((await wire(server.port,prefix+'/status')).status,403)
    for(const path of [prefix+'/unknown',prefix+'/%73tatus',prefix+'/files/bad',prefix+'/pdf/../status'])assert.equal((await wire(server.port,path)).status,404)
    assert.equal(calls,2)
  }finally{await server.close()}
})

test('component origins, methods, unknown/encoded paths and missing binary read seams fail closed',async()=>{
  let calls=0;const handler=maker(async()=>{calls++;return Response.json({})})
  for(const h of [{},{origin:'https://foreign.invalid'},{origin:''}])assert.equal((await handler({env,request:request(prefix+'/subscribe',{method:'POST',headers:h,body:'{}'})})).status,403)
  assert.equal((await handler({env,request:request(prefix+'/status',{headers:{origin:'https://foreign.invalid'}})})).status,403)
  for(const path of [prefix+'/unknown',prefix+'/files/bad',prefix+'/%73tatus',prefix+'/pdf/evil'])assert.equal((await handler({env,request:request(path)})).status,404)
  assert.equal((await handler({env,request:request(filePath,{method:'HEAD'})})).status,405)
  assert.equal((await handler({env,request:{url:'http://internal'+prefix+'/uploadFile',method:'POST',headers,text:async()=>{throw Error('MUST_NOT_READ_TEXT')}}})).status,503)
  assert.equal(calls,0)
})

test('plain UTF-8 JSON signs the exact encoded bytes and active cookies cannot escape /dtab',async()=>{
  const body=JSON.stringify({fileUrl:'result:'+randomUUID(),fileName:'中文文件.pdf'}),verify=createServiceVerifier({key})
  const handler=maker(async(url,init)=>{
    assert.deepEqual(init.body,Buffer.from(body,'utf8'))
    assert.equal(verify({method:'POST',target:prefix+'/downloadFile',headers:init.headers,body:init.body}),true)
    return Response.json({code:404},{status:404})
  })
  assert.equal((await handler({env,request:{url:'http://internal'+prefix+'/downloadFile',method:'POST',headers:{origin,'content-type':'application/json'},text:async()=>body}})).status,404)
  for(const cookie of ['ddli_web_token=active; Path=/','ddli_web_token=active; Path=/elsewhere','ddli_web_token=active']){
    const proxy=createHttpsProxy({origin,upstream,key,fetcher:async()=>new Response('{}',{headers:{'set-cookie':cookie}})})
    assert.equal((await proxy(new Request(origin+'/dtab/auth/session'))).status,502)
  }
})

test('bounded requests keep old document limit and allow multipart envelope only on exact file routes',async()=>{
  let calls=0;const handler=maker(async()=>{calls++;return Response.json({})})
  for(const [path,size,type,status]of [[prefix+'/uploadFile',MULTIPART_REQUEST_LIMIT,headers['content-type'],200],[prefix+'/uploadFile',MULTIPART_REQUEST_LIMIT+1,headers['content-type'],413],['/dtab/desktop',510001,headers['content-type'],413],[prefix+'/subscribe',510001,'application/json',413]]){
    assert.equal((await handler({env,request:request(path,{method:path==='/dtab/desktop'?'PUT':'POST',headers:{origin,'content-type':type},body:Buffer.alloc(size)})})).status,status)
  }
  assert.equal(calls,1)
})

test('response caps: 30 MiB files, 1 MiB JSON/errors and legacy documents; redirect/vendor cookie closed',async()=>{
  for(const [path,size,type,status,want]of [[filePath,FILE_RESPONSE_LIMIT,'application/pdf',200,200],[filePath,FILE_RESPONSE_LIMIT+1,'application/pdf',200,502],[filePath,1048577,'application/json',200,502],[filePath,1048577,'application/pdf',500,502],['/dtab/desktop',1048577,'application/pdf',200,502]]){
    const proxy=createHttpsProxy({origin,upstream,key,fetcher:async()=>new Response(Buffer.alloc(size),{status,headers:{'content-type':type}})})
    assert.equal((await proxy(new Request(origin+path))).status,want)
  }
  for(const response of [new Response(null,{status:302,headers:{location:'https://vendor.invalid'}}),new Response('{}',{headers:{'set-cookie':'vendor=x; Path=/'}})]){
    const handler=maker(async()=>response)
    assert.equal((await handler({env,request:request(filePath)})).status,502)
  }
  const handler=maker(async()=>{throw Error('UPSTREAM_FAILED')})
  assert.equal((await handler({env,request:request(prefix+'/status')})).status,502)
})

test('independent API enforces response/request limits and preserves CAS errors with multiple cookies',async()=>{
  let calls=0,mode='cas'
  const runtime={config:{origin},handle:async()=>{
    calls++
    if(mode==='large')return new Response(Buffer.alloc(1048577),{headers:{'content-type':'application/json'}})
    if(mode==='vendor')return new Response('{}',{headers:{'set-cookie':'vendor=x'}})
    const h=new Headers({'content-type':'application/json'})
    h.append('set-cookie','ddli_web_token=fixture; Path=/dtab; HttpOnly; Secure')
    h.append('set-cookie','ddli_web_token=; Path=/; Max-Age=0; HttpOnly; Secure')
    return new Response('{"code":409}',{status:409,headers:h})
  }}
  const server=await startApiServer({runtime,key,apiOrigin:upstream,port:0})
  const send=async(body=Buffer.from('{}'))=>{
    const h=new Headers({origin,'content-type':'application/json'})
    for(const [k,v]of Object.entries(signServiceRequest({key,method:'PUT',target:'/dtab/desktop',headers:h,body})))h.set(k,v)
    return wire(server.port,'/dtab/desktop',{method:'PUT',headers:h,body})
  }
  try{
    const response=await send();assert.equal(response.status,409);assert.deepEqual(await response.json(),{code:409});assert.equal(response.headers.getSetCookie().length,2)
    mode='large';assert.equal((await send()).status,503)
    mode='vendor';assert.equal((await send()).status,503)
    assert.equal((await send(Buffer.alloc(510001))).status,503);assert.equal(calls,3)
  }finally{await server.close()}
})

test('canonical handler through all transport layers: sessions rechecked, CSRF denied, queued fixture download',async()=>{
  const token='a'.repeat(32),csrfSecret='fixture-only-'.repeat(4);let enabled=true,checks=0
  const canonical=createComponentHandler({origin,csrfSecret,operations:['pdf-to-word'],
    auth:{session:async value=>{checks++;return enabled&&value===token?{user:{id:'fixture-user'}}:undefined}},
    convert:async()=>({bytes:new Uint8Array([0,255,128,10]),filename:'fixture.docx',contentType:'application/octet-stream'})})
  const server=await startApiServer({runtime:{config:{origin},handle:canonical},key,apiOrigin:upstream,port:0})
  const handler=maker((url,init)=>wire(server.port,new URL(url).pathname+new URL(url).search,init))
  const send=(path,method='GET',body,extra={})=>handler({env,request:request(prefix+path,{method,body,headers:{origin,cookie:`ddli_web_token=${token}`,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),...extra}})})
  try{
    for(const path of ['/status','/subscriptions','/orders'])assert.equal((await send(path)).status,200)
    assert.equal(checks,3)
    assert.equal((await send('/subscribe','POST','{}',{'content-type':'application/json','x-dtab-csrf':'bad'})).status,403)
    assert.equal((await send('/subscribe','POST','{}',{'content-type':'application/json'})).status,501)
    const form=new FormData();form.set('type','word');form.set('file',new Blob(['fixture only']),'input.pdf')
    const submitted=await send('/pdf/pdfConversion','POST',form);assert.equal(submitted.status,200)
    const id=(await submitted.json()).data
    let record
    for(let n=0;n<20;n++){
      const result=await (await send('/pdf/getCovertStatus?taskId='+id)).json()
      if(result.data!==0){record=result.data;break}
      await new Promise(resolve=>setTimeout(resolve,2))
    }
    assert.equal(record.status,1)
    assert.equal(record.type,1)
    const downloadPath=(await (await send('/downloadFile','POST',JSON.stringify({fileUrl:record.postConversionAddress}),{'content-type':'application/json'})).json()).data
    assert.ok(componentRoute(downloadPath)?.file)
    const downloaded=await send(downloadPath.slice(prefix.length));assert.equal(downloaded.status,200)
    assert.deepEqual([...new Uint8Array(await downloaded.arrayBuffer())],[0,255,128,10])
    assert.match(downloaded.headers.get('content-disposition'),/^attachment;/)
    enabled=false;const before=checks
    assert.equal((await send(downloadPath.slice(prefix.length))).status,401)
    assert.equal((await send('/subscriptions')).status,401);assert.equal(checks,before+2)
  }finally{await server.close();await canonical.close()}
})
