import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,randomUUID} from 'node:crypto'
import {prepareItab2331} from '../../../../tools/prepare-itab-2331.mjs'
import {assembleMakers} from '../scripts/assemble-makers.mjs'
import {sourceUrl,mirrorableUrl} from '../src/itab-icons.mjs'
import {publicPaths} from '../src/cloud-routes.mjs'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
test('verified 2.3.31 candidate preserves icons and headers with unavailable client pages',async()=>{
 const artifacts=fileURLToPath(new URL('../../../../artifacts/',import.meta.url))
 const work=await mkdtemp(path.join(artifacts,'makers-icons-test-'))
 try {
 const stage=await prepareItab2331('native-2331-icons-'+randomUUID())
 const native=JSON.parse(await readFile(path.join(stage.output,'native-delivery.json'),'utf8'))
 let reference
 for(const item of native.files){
  if(!/^public\/.*\.(?:js|mjs|css|html)$/.test(item.path))continue
  const bytes=await readFile(path.join(stage.output,item.path))
  const url=[...bytes.toString('utf8').matchAll(sourceUrl)].map(match=>match[0].replace(/^http:/,'https:')).find(value=>mirrorableUrl.test(value))
  if(url){reference={path:item.path,bytes,url};break}
 }
 assert.ok(reference,'reviewed original should contain a fixed mirrorable icon')
 const iconDirectory=path.join(work,'icons'),name=sha(reference.url).slice(0,32)+'.svg'
 const icon=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>')
 await mkdir(path.join(iconDirectory,'files'),{recursive:true})
 await writeFile(path.join(iconDirectory,'files',name),icon)
 await writeFile(path.join(iconDirectory,'manifest.json'),JSON.stringify({[reference.url]:name}))
 await writeFile(path.join(iconDirectory,'files','account.json'),'SYNTHETIC_PRIVATE_SENTINEL')
 const defaultsFile=path.join(work,'defaults.json')
 await writeFile(defaultsFile,JSON.stringify({navConfig:[],baseConfig:{},unionConfig:[]}))
 const output=path.join(work,'makers'),origin='http://127.0.0.1:18148'
 await assembleMakers({nativeStage:stage.output,defaultsFile,origin,output,iconDirectory,localCheck:true})
 const manifest=JSON.parse(await readFile(path.join(output,'assembly-manifest.json'),'utf8'))
 assert.equal(manifest.adminIncluded,false)
 assert.equal(manifest.adminFiles,0)
 assert.equal(await readFile(path.join(output,'public/admin/index.html'),'utf8'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>管理端</title><main>管理端暂不可用</main></html>')
 assert.equal(manifest.files.some(file=>file.path==='public/lightread/index.html'),true)
 assert.equal(manifest.files.some(file=>file.path==='public/memora/index.html'),true)
 assert.equal(manifest.files.some(file=>file.path.includes('SYNTHETIC_PRIVATE_SENTINEL')),false)
 assert.equal(manifest.icons.files,1)
 assert.equal(manifest.icons.rewrittenAfterNativeVerification,true)
 assert.equal(manifest.readyToDeploy,false)
 assert.deepEqual(await readFile(path.join(stage.output,reference.path)),reference.bytes)
 assert.ok((await readFile(path.join(output,reference.path))).includes(origin+'/aitab-assets/'+name))
 assert.deepEqual(await readFile(path.join(output,'public/aitab-assets',name)),icon)
 assert.equal(manifest.files.filter(file=>file.path.startsWith('public/aitab-assets/')).length,1)
 assert.deepEqual(await readFile(path.join(output,'public/index.html')),await readFile(path.join(output,'public/newtab.html')))
 assert.deepEqual(manifest.publicRoutes,[...publicPaths])
 for(const route of publicPaths)assert.ok(manifest.files.some(file=>file.path==='cloud-functions'+route+'.js'))
 const config=JSON.parse(await readFile(path.join(output,'edgeone.json'),'utf8'))
 assert.equal(config.headers[0].source,'/*')
 const securityHeaders=[
  {key:'X-Content-Type-Options',value:'nosniff'},
  {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
  {key:'X-Frame-Options',value:'SAMEORIGIN'},
  {key:'Strict-Transport-Security',value:'max-age=31536000'}
 ]
 assert.deepEqual(config.headers[0].headers,securityHeaders)
 async function browserModules(directory,prefix=''){
  const files=[]
  for(const item of await readdir(directory,{withFileTypes:true})){
   const route=prefix+'/'+item.name,file=path.join(directory,item.name)
   if(item.isDirectory())files.push(...await browserModules(file,route))
   else if(item.isFile()&&item.name.endsWith('.mjs'))files.push(route)
  }
  return files
 }
 const modules=(await browserModules(path.join(output,'public'))).sort()
 assert.ok(modules.includes('/ddli.cn/session-client.mjs'))
 assert.ok(!modules.some(module=>module.startsWith('/admin/modules/')))
 const moduleRules=config.headers.slice(1)
 assert.deepEqual(moduleRules.map(rule=>rule.source).sort(),modules,'exact module rules must cover all and only delivered browser modules')
 for(const rule of moduleRules){
  assert.deepEqual(rule.headers.filter(header=>header.key.toLowerCase()!=='content-type'),securityHeaders,rule.source)
  const mime=rule.headers.filter(header=>header.key.toLowerCase()==='content-type')
  assert.equal(mime.length,1,rule.source)
  assert.equal(mime[0].value,'text/javascript; charset=utf-8',rule.source)
 }
 for(const item of manifest.files){const bytes=await readFile(path.join(output,item.path));assert.equal(sha(bytes),item.sha256)}
 } finally {
  await rm(work,{recursive:true,force:true})
 }
})
