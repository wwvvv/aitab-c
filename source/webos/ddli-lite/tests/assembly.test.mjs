import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {assembleMakers} from '../scripts/assemble-makers.mjs'
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
async function fixture(t,origin){
  const root=await mkdtemp(path.join(tmpdir(),'ddli-lite-assembly-'))
  t.after(()=>rm(root,{recursive:true,force:true})) // Exact test-created directory.
  const stage=path.join(root,'stage');await mkdir(stage)
  const files=[],requests=[]
  async function file(relative,value){
    const bytes=Buffer.from(value),full=path.join(stage,relative)
    await mkdir(path.dirname(full),{recursive:true});await writeFile(full,bytes)
    files.push({path:relative,bytes:bytes.length,sha256:sha(bytes)})
    return bytes
  }
  for(let i=0;i<590;i++){
    const url=i===0?'/index.html':`/assets/fixture-${i}.txt`,value=i===0?'<html>fixture</html>':String(i)
    const bytes=await file('public'+url,value)
    requests.push({url,status:200,type:i===0?'text/html':'text/plain',bytes:bytes.length,sha256:sha(bytes)})
  }
  await file('src/generated/makers-native.json',JSON.stringify({schemaVersion:1,origin,index:'<html>fixture</html>',desktopBoot:"import { installNativeStorage } from '/__dtab_native_storage.mjs'\n// desktop fixture",appBoot:'app fixture'}))
  await writeFile(path.join(stage,'native-delivery.json'),JSON.stringify({schemaVersion:1,passed:true,origin,staticFiles:590,bootVariants:2,files,requests}))
  const defaultsFile=path.join(root,'public-defaults.json')
  await writeFile(defaultsFile,JSON.stringify({navConfig:[],baseConfig:{},unionConfig:[]}))
  return {root,stage,defaultsFile}
}
test('assembler rejects HTTP unless explicitly local-check',async t=>{
  const f=await fixture(t,'http://127.0.0.1:18138')
  await assert.rejects(assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin:'http://127.0.0.1:18138',output:path.join(f.root,'bad')}),/HTTPS_ORIGIN_REQUIRED/)
})
test('bounded candidate includes generated defaults and isolated runtime, not environment or history',async t=>{
  const origin='https://itab.example.invalid',f=await fixture(t,origin)
  const output=path.join(f.root,'candidate')
  const result=await assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin,output})
  assert.equal(result.readyToDeploy,false)
  const manifest=JSON.parse(await readFile(path.join(output,'assembly-manifest.json'),'utf8'))
  assert.equal(manifest.staticFiles,590);assert.equal(manifest.platformRoutesVerified,false)
  const entry=await readFile(path.join(output,'webos/ddli-lite/generated/entry.mjs'),'utf8')
  assert.match(entry,/createMakersHandler\(\{initialDesktop\}\)/)
  const encoded=path.join(output,'webos/ddli-lite/generated/native.mjs')
  assert.ok(!(await readFile(encoded,'utf8')).includes('import { installNativeStorage }'))
  const decoded=(await import(pathToFileURL(encoded).href)).default
  assert.equal(decoded.desktopBoot,"import { installNativeStorage } from '/__dtab_native_storage.mjs'\n// desktop fixture")
  // '.env.example' is the placeholder-only AI gateway template; real env files stay banned.
  assert.equal(manifest.files.some(item=>/(?:^|\/)\.env(?!\.example)(?:$|\.)|node_modules|artifacts|schema\.sql/.test(item.path)),false)
  assert.equal(manifest.files.some(item=>item.path==='cloud-functions/dtab/[[default]].js'),false)
  assert.equal(manifest.files.some(item=>item.path==='cloud-functions/catalog/desktop-template.js'),true)
  assert.equal(manifest.files.some(item=>item.path==='cloud-functions/aitab/[[default]].js'),true)
  assert.equal(manifest.files.some(item=>item.path==='webos/ddli-lite/src/template.mjs'),true)
  const defaults=JSON.parse(await readFile(f.defaultsFile,'utf8'))
  const defaultHandler=await readFile(path.join(output,'cloud-functions/aitab/[[default]].js'),'utf8')
  assert.match(defaultHandler,/generated\/entry\.mjs/)
  const generated=(await import(pathToFileURL(path.join(output,'webos/ddli-lite/generated/defaults.mjs')).href)).default
  for(const [key,value] of Object.entries(defaults))assert.deepEqual(generated[key],value,key)
  const names=new Set(manifest.files.map(item=>item.path))
  for(const item of manifest.files){
    const bytes=await readFile(path.join(output,item.path));assert.equal(sha(bytes),item.sha256)
    if(/\.(?:mjs|js)$/.test(item.path)){
      for(const match of bytes.toString('utf8').matchAll(/^(?:import|export)\s+[^\r\n]*?from\s*['"](\.[^'"]+)['"]/gm)){
        const relative=path.relative(output,path.resolve(output,path.dirname(item.path),match[1])).split(path.sep).join('/')
        assert.ok(names.has(relative),'Missing relative module: '+relative)
      }
    }
  }
  await assert.rejects(assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin,output}),e=>e.code==='EEXIST')
})
test('local-check artifact refuses cloud build and generated execution',async t=>{
  const origin='http://127.0.0.1:18138',f=await fixture(t,origin),output=path.join(f.root,'candidate')
  const result=await assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin,output,localCheck:true})
  assert.equal(result.localCheck,true)
  assert.match(await readFile(path.join(output,'webos/ddli-lite/generated/entry.mjs'),'utf8'),/Local qualification artifact/)
  const run=spawnSync(process.execPath,['assert-candidate.mjs'],{cwd:output,encoding:'utf8'})
  assert.notEqual(run.status,0);assert.match(run.stderr,/LOCAL_ARTIFACT_NOT_DEPLOYABLE/)
})
test('mismatched stage Origin fails before output is created',async t=>{
  const f=await fixture(t,'https://one.example.invalid')
  await assert.rejects(assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin:'https://two.example.invalid',output:path.join(f.root,'bad')}))
})

 test('platform build and function runtime configuration are distinct',async t=>{
  const f=await fixture(t,'https://itab.example.invalid'),output=path.join(f.root,'candidate')
  await assembleMakers({nativeStage:f.stage,defaultsFile:f.defaultsFile,origin:'https://itab.example.invalid',output})
  const config=JSON.parse(await readFile(path.join(output,'edgeone.json'),'utf8'))
  assert.equal(config.nodeVersion,'22.11.0')
  assert.equal(config.cloudFunctions.maxDuration,30)
  assert.equal(config.cloudFunctions.nodejs,undefined)
  const pkg=JSON.parse(await readFile(path.join(output,'package.json'),'utf8'))
  const lock=JSON.parse(await readFile(path.join(output,'package-lock.json'),'utf8'))
  assert.equal(pkg.engines.node,'>=20');assert.deepEqual(lock.packages[''].engines,pkg.engines)
 })
