import test from 'node:test'
import assert from 'node:assert/strict'
import {createAlcyWallpapers} from '../src/alcy-wallpapers.mjs'
import {createPublic} from '../src/public.mjs'

const html=`<div class="image-container" data-url="/pic/pc/z.webp"></div>
<div class="image-container" data-url="/pic/pc/a.jpg"></div>
<div data-url="/pic/pc/a.jpg"></div><div data-url="/pic/fj/other.webp"></div>
<div data-url="https://evil.example/pic/pc/no.webp"></div><div data-url="/pic/pc/%2e%2e%2fsecret.webp"></div>`
const req=query=>new Request('https://example.com/wallpaper/alcy'+query)

test('public route uses sorted, deduplicated catalog and caches across handlers',async()=>{
  let calls=0
  const fetchImpl=async(url,options)=>{calls++;assert.equal(url,'https://t.alcy.cc/img?category=pc');assert.equal(options.redirect,'manual');return new Response(html)}
  const first=createPublic({origin:'https://example.com',fetchImpl})
  assert.ok(first.paths.has('/wallpaper/alcy'))
  const a=await first.handle(req('?size=1')), b=await createPublic({origin:'https://example.com',fetchImpl}).handle(req('?page=2&size=1'))
  const one=await a.json(),two=await b.json()
  assert.equal(calls,1);assert.equal(one.count,2);assert.equal(one.pages,2);assert.equal(one.data[0].raw,'https://t.alcy.cc/pic/pc/a.jpg')
  assert.equal(one.data[0].thumb,one.data[0].raw+'?w=480');assert.match(one.data[0]._id,/^[a-f0-9]{24}$/)
  assert.equal(two.data[0].raw,'https://t.alcy.cc/pic/pc/z.webp');assert.notEqual(two.data[0]._id,one.data[0]._id)
})

test('invalid requests never contact upstream',async()=>{
  let calls=0;const handler=createPublic({origin:'https://example.com',fetchImpl:async()=>{calls++;throw Error()}}).handle
  for(const query of ['?category=https://evil.example','?category=acg','?page=0','?size=101','?page=1&page=2','?url=x'])assert.equal((await handler(req(query))).status,400)
  assert.equal((await handler(new Request('https://example.com/wallpaper/alcy',{method:'POST'}))).status,405)
  assert.equal(calls,0)
})

test('failed, redirecting, oversized and malformed upstream responses are errors, not fake images',async()=>{
  const responses=[()=>new Response(null,{status:302,headers:{location:'https://evil.example'}}),()=>new Response('x',{headers:{'content-length':'2000001'}}),()=>new Response('<html>no images</html>'),()=>new Response(html)]
  let calls=0;const handler=createPublic({origin:'https://example.com',fetchImpl:async()=>responses[calls++]()}).handle
  for(let i=0;i<3;i++)assert.equal((await handler(req(''))).status,502)
  assert.equal((await handler(req(''))).status,200);assert.equal(calls,4)
})

test('cached lists expire and remain stable when upstream order changes',async()=>{
  let now=0,calls=0;const handler=createAlcyWallpapers({clock:()=>now,fetchImpl:async()=>{calls++;return new Response(calls===1?html:html.split('\n').reverse().join('\n'))}})
  const first=await handler.get(new URLSearchParams());now=600001
  const second=await handler.get(new URLSearchParams());assert.deepEqual(second,first);assert.equal(calls,2)
})
