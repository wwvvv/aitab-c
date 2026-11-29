import test from 'node:test'
import assert from 'node:assert/strict'
import { createPublic } from '../src/public.mjs'
test('public adapter requires the exact configured HTTPS or loopback origin',async()=>{
  const allowedOrigins=['http://localhost:19442','https://web.aitab.de'];
  for(const [origin,status]of [
    ['http://localhost:19442',200],['http://127.0.0.1:19442',503],
    ['https://web.aitab.de',200],['https://other.example',503],
    ['http://localhost:19443',503],
  ]) {
    const api=createPublic({origin,allowedOrigins,fetchImpl:async()=>new Response('<div data-url="/pic/pc/a.webp"></div>')})
    assert.equal((await api.handle(new Request(origin+'/compat/status'))).status,status)
    assert.equal((await api.handle(new Request(origin+'/wallpaper/alcy'))).status,status)
  }
  const origin='http://localhost:19442',api=createPublic({origin,allowedOrigins})
  const response=await api.handle(new Request(origin+'/stat/updateSearchEngien',{method:'POST',
    headers:{origin:'https://foreign.test','content-type':'application/json'},body:JSON.stringify({key:'baidu',useTotal:1})}))
  assert.equal(response.status,403)
})

test('unified 18149 widget catalog reaches public provider without account credentials',async()=>{
  const calls=[]
  const payload={code:200,data:[{_id:'fixture-pdf',component:'pdf',type:'widget'}],count:1,page:1,size:12,pages:1}
  const api=createPublic({origin:'http://127.0.0.1:18149',fetchImpl:async(url,options)=>{
    calls.push({url,options});return Response.json(payload)
  }})
  const response=await api.handle(new Request('http://127.0.0.1:18149/widget/list?category=widget&size=12&page=1',{
    headers:{cookie:'session=private-fixture',authorization:'Bearer private-fixture'}
  }))
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),payload)
  assert.equal(calls.length,1)
  assert.equal(calls[0].url,'https://base.itab.link/widget/list?category=widget&size=12&page=1')
  assert.deepEqual(calls[0].options.headers,{Accept:'application/json'})
  assert.equal(calls[0].options.credentials,'omit')
  assert.equal(calls[0].options.redirect,'error')
})
test('original public routes are explicit; identity never goes upstream',async()=>{
  const calls=[]
  const api=createPublic({origin:'http://127.0.0.1:18138',fetchImpl:async(url,options)=>{calls.push({url,options});return new Response('{}')}})
  for(const path of ['/wallpaper/list','/api/getWeather','/api/weather/city','/website/list'])assert.ok(api.paths.has(path))
  const response=await api.handle(new Request('http://127.0.0.1:18138/api/getWeather?city=101010100',{headers:{cookie:'fixture=never-forward',authorization:'Bearer fixture'}}))
  assert.equal(response.status,502)
  assert.ok(calls.length>0)
  assert.equal(new URL(calls[0].url).origin,'https://base.itab.link')
  assert.deepEqual(calls[0].options.headers,{Accept:'application/json'})
  assert.equal((await api.handle(new Request('http://127.0.0.1:18138/api/getWeather?token=x'))).status,400)
})
