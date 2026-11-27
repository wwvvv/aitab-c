import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile,stat} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {readIconDelivery} from '../scripts/icon-delivery.mjs'
import {assembleVpsApi} from '../scripts/assemble-vps-api.mjs'
const root=fileURLToPath(new URL('../../../../artifacts/',import.meta.url))
const origin='https://delivery.example.invalid',url='https://files.itab.link/fixture/icon.svg'
const name=createHash('sha256').update(url).digest('hex').slice(0,32)+'.svg'
const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>')
async function fixture(){
 const work=await mkdtemp(path.join(root,'icon-delivery-test-')),directory=path.join(work,'icons')
 await mkdir(path.join(directory,'files'),{recursive:true})
 await writeFile(path.join(directory,'manifest.json'),JSON.stringify({[url]:name}))
 await writeFile(path.join(directory,'files',name),svg)
 return {work,directory}
}
test('audited icons rewrite static and JSON, preserving source and desktop round trips',async()=>{
 const {directory}=await fixture(),icons=await readIconDelivery(directory,origin)
 const original=new Map([['main.js',Buffer.from('const icon="'+url+'?v=2"')]])
 assert.ok(icons.mirror.rewriteAssets(original).get('main.js').includes(origin+'/aitab-assets/'+name+'?v=2'))
 assert.ok(original.get('main.js').includes(url))
 const response=await icons.mirror.localizeResponse(new Response(JSON.stringify({icon:url}),{headers:{'content-type':'application/json'}}))
 assert.equal((await response.json()).icon,origin+'/aitab-assets/'+name)
 const request=await icons.mirror.delocalizeRequest(new Request(origin+'/dtab/desktop',{method:'PUT',body:JSON.stringify({icon:origin+'/aitab-assets/'+name})}))
 assert.equal((await request.json()).icon,url)
 assert.equal(icons.summary.files,1)
})
test('API includes audited icons and explicit directory, excluding unrelated private files',async()=>{
 const {work,directory}=await fixture()
 await writeFile(path.join(directory,'files','private.json'),'SYNTHETIC_PRIVATE_SENTINEL')
 await writeFile(path.join(directory,'private-config.json'),'SYNTHETIC_PRIVATE_SENTINEL')
 const output=path.join(work,'api')
 await assembleVpsApi({output,iconDirectory:directory})
 const manifest=JSON.parse(await readFile(path.join(output,'assembly-manifest.json'),'utf8'))
 assert.equal(manifest.icons.directory,'itab-icons')
 assert.equal(manifest.icons.configurationKey,'DDLI_ICON_DIRECTORY')
 assert.equal(manifest.icons.files,1)
 assert.deepEqual(await readFile(path.join(output,'itab-icons/files',name)),svg)
 assert.deepEqual(JSON.parse(await readFile(path.join(output,'itab-icons/manifest.json'),'utf8')),{[url]:name})
 assert.equal(manifest.files.filter(file=>file.path.startsWith('itab-icons/')).length,2)
 const docker=await readFile(path.join(output,'Dockerfile'),'utf8')
 assert.match(docker,/^COPY itab-icons \.\/itab-icons$/m)
 assert.match(docker,/^COPY tools \.\/tools$/m)
 assert.ok(manifest.generatedFiles.includes('Dockerfile'))
 await assert.rejects(stat(path.join(output,'itab-icons/private-config.json')),{code:'ENOENT'})
 assert.equal(manifest.readyToDeploy,false)
})
test('icon traversal, unrelated URLs and active SVG fail before output creation',async()=>{
 for(const [manifest,body,reason]of [
  [{[url]:'../private.json'},svg,'ICON_MANIFEST_INVALID'],
  [{'https://private.example.invalid/icon.svg':name},svg,'ICON_MANIFEST_INVALID'],
  [{[url]:name},Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),'ICON_CONTENT_INVALID']
 ]){
  const {work,directory}=await fixture(),output=path.join(work,'api')
  await writeFile(path.join(directory,'manifest.json'),JSON.stringify(manifest))
  await writeFile(path.join(directory,'files',name),body)
  await assert.rejects(assembleVpsApi({output,iconDirectory:directory}),{message:reason})
  await assert.rejects(stat(output),{code:'ENOENT'})
 }
})
test('reviewed ASCII-space icon stays local with its original filename and URL round trip',async()=>{
 const {directory}=await fixture(),spaced='https://files.itab.link/icons/x-design.com .svg'
 const spacedName=createHash('sha256').update(spaced).digest('hex').slice(0,32)+'.svg'
 await writeFile(path.join(directory,'manifest.json'),JSON.stringify({[spaced]:spacedName}))
 await writeFile(path.join(directory,'files',spacedName),svg)
 const {mirror}=await readIconDelivery(directory,origin),local=origin+'/aitab-assets/'+spacedName
 for(const value of [spaced,spaced.replace('https:','http:'),spaced.replace(' ','%20')])
  assert.equal(JSON.parse(mirror.localize(JSON.stringify({icon:value}))).icon,local)
 assert.equal(JSON.parse(mirror.localize(JSON.stringify({icon:spaced+'?size=40'}))).icon,local+'?size=40')
 assert.equal(JSON.parse(mirror.localize(JSON.stringify({icon:spaced+'.unreviewed'}))).icon,spaced+'.unreviewed')
 assert.equal(JSON.parse(mirror.delocalize(JSON.stringify({icon:local}))).icon,spaced)
 await writeFile(path.join(directory,'manifest.json'),JSON.stringify({[spaced.replace(' ','\t')]:spacedName}))
 await assert.rejects(readIconDelivery(directory,origin),{message:'ICON_MANIFEST_INVALID'})
})

