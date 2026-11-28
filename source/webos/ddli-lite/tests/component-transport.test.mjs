import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createMakersHandler} from '../src/makers-handler.mjs'
import {createHttpsProxy} from '../src/https-proxy.mjs'
import {componentRoute,requestBodyLimit,responseBodyLimit,FILE_RESPONSE_LIMIT,MULTIPART_REQUEST_LIMIT} from '../src/component-transport.mjs'

const origin='https://site.example',upstream='https://tabapi.ddli.cn',key='a'.repeat(64)
const prefix='/dtab/components',filePath=prefix+'/files/'+randomUUID()
const initialDesktop={schemaVersion:1,navConfig:[],baseConfig:{},unionConfig:[]}
const env={DDLI_LITE_ORIGIN:origin,DDLI_SERVICE_KEY:key}
const headers={origin,'content-type':'multipart/form-data; boundary=byte-test','x-dtab-client':'newtab-v1','x-dtab-csrf':'fixture',cookie:'ddli_web_token=fixture'}
const multipart=Buffer.concat([Buffer.from('--byte-test\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n'),Buffer.alloc(600000,255),Buffer.from([0,255,128,13,10,254]),Buffer.from('\r\n--byte-test--\r\n')])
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
for(const seam of ['native','plain-stream','plain-bytes','plain-arrayBuffer'])test(`retired upload refuses ${seam} without forwarding`,async()=>{
  let calls=0
  const handler=maker(async()=>{calls++;return Response.json({})})
  let input=request(prefix+'/uploadFile',{method:'POST',headers,body:multipart})
  if(seam==='plain-stream')input={url:input.url,method:input.method,headers:input.headers,body:input.body,text:()=>{throw Error('TEXT_FORBIDDEN')}}
  if(seam==='plain-bytes')input={url:input.url,method:input.method,headers:input.headers,body:multipart}
  if(seam==='plain-arrayBuffer')input={url:input.url,method:input.method,headers:input.headers,arrayBuffer:async()=>multipart}
  const result=await handler({env,request:input})
  assert.equal(result.status,404);assert.equal(result.headers.has('set-cookie'),false);assert.equal(calls,0)
})

test('active cookies cannot escape the historical proxy scope',async()=>{
  for(const cookie of ['ddli_web_token=active; Path=/','ddli_web_token=active; Path=/elsewhere','ddli_web_token=active']){
    const proxy=createHttpsProxy({origin,upstream,key,fetcher:async()=>new Response('{}',{headers:{'set-cookie':cookie}})})
    assert.equal((await proxy(new Request(origin+'/dtab/auth/session'))).status,502)
  }
})

