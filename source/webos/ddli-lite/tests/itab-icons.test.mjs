import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {classifyIcon,createIconMirror,iconPrefix} from '../src/itab-icons.mjs'

const origin='https://tab.example'
const name='a'.repeat(32)+'.png'
const mirrored='https://files.itab.link/icons/a.png'
const other='https://files.itab.link/icons/b.png'
const png=Buffer.from('89504e470d0a1a0a','hex')
const make=(manifest={[mirrored]:name},directory='unused')=>createIconMirror({manifest,directory,origin})

test('icon classification trusts content and rejects active SVG',()=>{
 assert.equal(classifyIcon(png),'png')
 assert.equal(classifyIcon(Buffer.from('<html>not an image</html>')),null)
 assert.equal(classifyIcon(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>')),'svg')
 assert.equal(classifyIcon(Buffer.from('<svg xmlns:xlink="x"><use xlink:href="#a"/></svg>')),'svg')
 for(const svg of ['<svg><script>1</script></svg>','<svg onload="1"></svg>','<svg><a href="javascript:1"/></svg>','<svg><image href="https://x.test/a.png"/></svg>','<svg><foreignObject/></svg>'])
  assert.equal(classifyIcon(Buffer.from(svg)),null,svg)
 assert.equal(classifyIcon(Buffer.alloc(0)),null)
})

test('only mirrored icons are mapped, absolute for native http checks',async()=>{
 const response=await make().localizeResponse(Response.json({a:mirrored,b:other,c:'https://files.itab.link/wallpaper/w.jpeg?x-oss-process=image'},{status:200,headers:{'X-Test':'1'}}))
 const value=await response.json()
 assert.equal(value.a,origin+iconPrefix+name)
 assert.equal(value.b,other)
 assert.match(value.c,/^https:\/\/files\.itab\.link\/wallpaper/)
 assert.equal(response.headers.get('x-test'),'1')
})

test('rewritten responses drop the stale content length',async()=>{
 const original=Response.json({a:mirrored})
 const length=String(Buffer.byteLength(JSON.stringify({a:mirrored})))
 const response=await make().localizeResponse(new Response(JSON.stringify({a:mirrored}),{headers:{'Content-Type':'application/json','Content-Length':length}}))
 assert.equal(response.headers.get('content-length'),null)
 assert.ok(original)
})

test('non JSON and failed responses keep their status',async()=>{
 const binary=new Response('x',{headers:{'Content-Type':'image/png'}})
 assert.equal(await make().localizeResponse(binary),binary)
 assert.equal((await make().localizeResponse(Response.json({code:401},{status:401}))).status,401)
})

test('a saved desktop returns to the original icon URLs',async()=>{
 const icons=make()
 const local=origin+iconPrefix+name
 const body=JSON.stringify({icon:local,keep:other,unknown:origin+iconPrefix+'b'.repeat(32)+'.png',note:'x'+local+'y'})
 const request=new Request(origin+'/dtab/desktop',{method:'PUT',headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))},body})
 const saved=await (await icons.delocalizeRequest(request)).json()
 assert.equal(saved.icon,mirrored)
 assert.equal(saved.keep,other)
 assert.equal(saved.unknown,origin+iconPrefix+'b'.repeat(32)+'.png')
 assert.equal(saved.note,'x'+mirrored+'y')
 for(const [method,url] of [['GET','/dtab/desktop'],['PUT','/dtab/apps'],['POST','/dtab/desktop/reset']]){
  const untouched=new Request(origin+url,{method,body:method==='GET'?undefined:body})
  assert.equal(await icons.delocalizeRequest(untouched),untouched)
 }
 assert.equal(icons.delocalize('no icons here'),'no icons here')
})

test('manifest cannot name a path outside the mirror or share a file',()=>{
 for(const value of ['../x.png','a.png','a'.repeat(32)+'.html'])
  assert.throws(()=>make({[mirrored]:value}),/ICON_MANIFEST_INVALID/)
 assert.throws(()=>make({[mirrored]:name,[other]:name}),/ICON_MANIFEST_INVALID/)
})

test('serves only manifest files with immutable caching',async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'ddli-icons-'))
 try{
  await mkdir(path.join(directory,'files'));await writeFile(path.join(directory,'files',name),png)
  const icons=make({[mirrored]:name},directory)
  const response=await icons.handle(new Request(origin+iconPrefix+name))
  assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png')
  assert.match(response.headers.get('cache-control'),/immutable/);assert.deepEqual(Buffer.from(await response.arrayBuffer()),png)
  assert.equal((await icons.handle(new Request(origin+iconPrefix+'b'.repeat(32)+'.png'))).status,404)
  assert.equal((await icons.handle(new Request(origin+iconPrefix+name,{method:'POST'}))).status,405)
 }finally{await rm(directory,{recursive:true,force:true})}
})

test('front-end source is rewritten from memory, only for mirrored whole addresses',()=>{
 const resized=mirrored+'?x-oss-process=image/resize,limit_1,w_40';
 const icons=make({[mirrored]:name,[other+'?x=1']:'b'.repeat(32)+'.png'})
 const js=`const a="${mirrored}",b='http://files.itab.link/icons/a.png',c=\`https://files.itab.link/itab/\${id}.png\`,d="${resized}",e="${other}",f="https://files.itab.link/",g=/^https?:\/\/files\.itab\.link/;`
 const css='.x{background:url(https://files.itab.link/icons/a.png)}'
 const assets=new Map([['/chunks/a.js',Buffer.from(js)],['/a.css',Buffer.from(css)],['/a.png',Buffer.from(js)],['/untouched.js',Buffer.from('1')]])
 const out=icons.rewriteAssets(assets)
 const local=origin+iconPrefix+name
 const text=out.get('/chunks/a.js').toString()
 assert.ok(text.includes(`a="${local}"`)&&text.includes(`b='${local}'`),'plain and http addresses map')
 assert.ok(text.includes(`d="${local}?x-oss-process=image/resize,limit_1,w_40"`),'resize query is kept after the local address')
 assert.ok(text.includes('files.itab.link/itab/${id}.png'),'run-time addresses stay')
 assert.ok(text.includes(`e="${other}"`)&&text.includes('f="https://files.itab.link/"'),'unmirrored and bare hosts stay')
 assert.ok(text.includes('files\.itab\.link'),'regular expressions stay')
 assert.equal(out.get('/a.css').toString(),`.x{background:url(${local})}`)
 assert.equal(out.get('/a.png'),assets.get('/a.png'),'binary files are never rewritten')
 assert.equal(out.get('/untouched.js'),assets.get('/untouched.js'))
 assert.equal(assets.get('/chunks/a.js').toString(),js,'input map is not modified')
})

test('a mirrored resize variant maps to its own file',async()=>{
 const key=other+'?x=1',file='c'.repeat(32)+'.png'
 const value=await (await make({[other]:name,[key]:file}).localizeResponse(Response.json({a:key,b:other+'?y=2',c:other}))).json()
 assert.equal(value.a,origin+iconPrefix+file)
 assert.equal(value.b,origin+iconPrefix+name+'?y=2')
 assert.equal(value.c,origin+iconPrefix+name)
})
