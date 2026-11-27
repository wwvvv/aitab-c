import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import vm from 'node:vm'
import {componentTransportModulePath,componentBarModulePath,componentContentModulePath,componentSettingsModulePath,
  adaptItabComponentTransport,adaptItabComponentBar,adaptItabComponentContent,adaptItabComponentSettings} from '../src/itab-2331-components.mjs'
const COMPONENT_MODULES=new Map([[componentTransportModulePath,adaptItabComponentTransport],[componentBarModulePath,adaptItabComponentBar],
  [componentContentModulePath,adaptItabComponentContent],[componentSettingsModulePath,adaptItabComponentSettings]])
const adaptedNativeComponents=(name,original)=>COMPONENT_MODULES.get(name)(Buffer.from(original)).toString()
const originalFile=name=>new URL('../../../vendor/itab-2.3.31'+name,import.meta.url)
import {fileURLToPath} from 'node:url'
import {buildItab2331Assets,createItab2331AssetHandler} from '../src/itab-2331.mjs'
import {resetModulePath,resetConfigModulePath} from '../src/itab-2331-reset.mjs'
import {accountModulePath,adaptItabAccountModule} from '../src/itab-2331-account.mjs'
import {createNativeBridge} from '../src/browser/native-bridge.mjs'
import {syncReadResult} from '../src/sync-protocol.mjs'

test('actual 2.3.31 assets expose component, published-template and reset APIs on both supported origins', async () => {
  const root=new URL('../../../../',import.meta.url)
  const inventory=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/original-inventory.json',root),'utf8'))
  const assets=await buildItab2331Assets({directory:fileURLToPath(new URL('source/vendor/itab-2.3.31',root)),inventory})
  const names=['session-client.mjs','native-bridge.mjs','startup.mjs','desktop-reset.mjs','save-scheduler.mjs']
  for(const name of names){
    const bytes=assets.get('/ddli.cn/'+name)
    assert.deepEqual(bytes,await readFile(new URL('../src/browser/'+name,import.meta.url)))
    const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:bytes,encoding:'utf8'})
    assert.equal(parsed.status,0,parsed.stderr)
  }
  for(const origin of ['http://127.0.0.1:18139','https://web.ddli.cn']){
    const handle=createItab2331AssetHandler(assets,origin)
    for(const path of [...names.map(name=>'/ddli.cn/'+name),resetModulePath,resetConfigModulePath]){
      const response=handle(new Request(origin+path));assert.equal(response.status,200)
      assert.equal(await response.text(),assets.get(path).toString())
      assert.equal(handle(new Request('https://wrong.example.invalid'+path)).status,403)
      assert.equal(handle(new Request(origin+path,{method:'POST'})).status,405)
    }
  }
  const load=bytes=>import('data:text/javascript;base64,'+bytes.toString('base64'))
  // A data: module cannot resolve the session client's relative transport import;
  // point that specifier at the delivered api-client module instead.
  const apiClientUrl='data:text/javascript;base64,'+assets.get('/ddli.cn/api-client.mjs').toString('base64')
  const sessionClient=assets.get('/ddli.cn/session-client.mjs').toString().replace("'./api-client.mjs'",JSON.stringify(apiClientUrl))
  const {createSessionClient}=await load(Buffer.from(sessionClient))
  const client=createSessionClient({fetchImpl:()=>assert.fail('construction must not request network')})
  for(const name of ['component','read','write','resetDesktop'])assert.equal(typeof client[name],'function')
  const bridge=createNativeBridge({client})
  for(const name of ['component','previewDesktop','resetDesktop'])assert.equal(typeof bridge[name],'function')
  // Run the exported startup function from the actual shipped asset, not a legacy fixture.
  const startup=assets.get('/ddli.cn/startup.mjs').toString()
  const at=startup.indexOf('export async function seedGuestTemplate(')
  assert.ok(at>=0)
  const {seedGuestTemplate}=await load(Buffer.from(startup.slice(at)))
  const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}
  let requests=0
  const fetchImpl=async(path,options)=>{
    requests++;assert.equal(path,'/catalog/desktop-template');assert.equal(options.redirect,'error')
    return Response.json({code:200,data:{navConfig:[{id:'published'}],baseConfig:{theme:'published'},unionConfig:[]}})
  }
  assert.equal(await seedGuestTemplate({storage,fetchImpl}),true)
  assert.equal(JSON.parse(values.get('navConfig'))[0].id,'published')
  values.set('navConfig','[{"id":"personal"}]')
  assert.equal(await seedGuestTemplate({storage,fetchImpl}),false)
  assert.equal(requests,1);assert.equal(JSON.parse(values.get('navConfig'))[0].id,'personal')
  const reset=await load(assets.get('/ddli.cn/desktop-reset.mjs'))
  assert.equal(typeof reset.createDesktopReset,'function');assert.equal(typeof reset.createGuestDesktopReset,'function')
})

for (const [name] of COMPONENT_MODULES) test('pinned component adapter compiles: '+name, async () => {
  const original = await readFile(originalFile(name), 'utf8')
  const adapted = adaptedNativeComponents(name, original)
  assert.notEqual(adapted, original)
  assert.throws(() => adaptedNativeComponents(name, original+' '), /CHANGED/)
  const parsed = spawnSync(process.execPath, ['--check', '--input-type=module'], {input:adapted, encoding:'utf8'})
  assert.equal(parsed.status, 0, parsed.stderr)
  if (name.includes('Content-')) assert.ok(!adapted.includes('仅保留近30天数据'))
  if (name.includes('bar-')) {
    assert.ok(!adapted.includes('return!(K.value.times<=0)'))
    assert.ok(!adapted.includes('X.value=!0'))
    assert.ok(adapted.includes('operations:Array.isArray(a.operations)?a.operations:[]'))
  }
  if (name===componentTransportModulePath) {
    assert.ok(!adapted.includes('authorization=a'))
    const start=adapted.indexOf('const routes='), end=adapted.indexOf('const unavailable=',start)
    assert.ok(start>=0&&end>start)
    const calls=[],context={FormData,nativeBridge:{component:(route,options)=>{calls.push({route,options});return {code:200}}}}
    vm.runInNewContext(adapted.slice(start,end)+'globalThis.transport=m;', context)
    const multipart=new FormData();multipart.append('file', new Blob(['synthetic']), 'a.pdf')
    await context.transport.post('/api/pdfbox/splitPdf', multipart)
    assert.equal(calls[0].route, '/pdf/splitPdf')
    assert.equal(calls[0].options.body, multipart)
    const list=[{fileUrl:'upload:fixture'}]
    await context.transport.post('/api/pdfbox/mergeMorePdf',list)
    assert.equal(calls[1].options.body,list)
    const file=new Blob(['synthetic-pdf'])
    await context.transport.post('/api/pdfbox/pdfConversion',{file,type:'word',password:undefined},{headers:{'Content-Type':'multipart/form-data'}})
    assert.ok(calls[2].options.body instanceof FormData)
    assert.equal(calls[2].options.body.get('type'),'word')
    assert.equal(await calls[2].options.body.get('file').text(),'synthetic-pdf')
    assert.equal(calls[2].options.body.has('password'),false)
    await context.transport.get('/api/member/getMemberInfo')
    assert.equal(calls[3].route,'/subscriptions')
    await assert.rejects(context.transport.get('https://api.itab.link/api/private'),/未开放/)
    context.nativeBridge=null
    await assert.rejects(context.transport.get('/api/member/getMemberInfo'))
  }
})

test('actual native polling ends loading on rejected, failed and completed requests', async () => {
  const name=componentContentModulePath
  const original=await readFile(originalFile(name),'utf8')
  const adapted=adaptedNativeComponents(name,original), at=adapted.indexOf('const e=await Promise.resolve().then(()=>hl(t.id))')
  assert.ok(at>=0)
  const start=adapted.lastIndexOf('async function c(){',at), end=adapted.indexOf('return H(()=>t.id',at)
  assert.ok(start>=0&&end>at)
  for(const mode of ['rejected','failed','completed','pending']) {
    const events=[], state={}, progress={value:0},result={value:''}
    let scheduled=0
    const context={t:{id:'fixture',state},p:null,i:progress,s:result,clearTimeout(){},setTimeout(){scheduled++;return 1},
      n:(...event)=>events.push(event),hl:()=>{
        if(mode==='rejected')throw Error('Fixture transport failure')
        return Promise.resolve(mode==='failed'?{code:422}:{code:200,data:mode==='pending'?0:{
          postConversionAddress:'result:opaque-fixture',sourceFileName:'synthetic.pdf',content:'synthetic.docx'}})
      }}
    vm.runInNewContext(adapted.slice(start,end)+'globalThis.poll=c;',context)
    await context.poll()
    if(mode==='pending') {assert.equal(state.loading,true);assert.equal(scheduled,1);assert.equal(events.length,0)}
    else {
      assert.equal(state.loading,false);assert.equal(scheduled,0);assert.equal(events[0][0],'end')
      assert.equal(progress.value,mode==='completed'?1:2)
      assert.equal(state.error,mode!=='completed')
      if(mode==='completed')assert.equal(state.fileName,'synthetic.docx')
    }
  }
})

test('2.3.31 native account row renders one current username on repeated renders and account remount', async () => {
  const original=await readFile(originalFile(accountModulePath))
  const source=adaptItabAccountModule(original).toString()
  const start=source.indexOf('zl=ve('),end=source.indexOf('Fl={class:',start)
  assert.ok(start>=0&&end>start)
  let current=null
  const bridge=createNativeBridge({client:{
    login:async username=>(current={userId:'id-'+username,username}),refresh:async()=>current,
    logout:async()=>{current=null},
    sync:async()=>syncReadResult({desktop:{schemaVersion:1,baseConfig:{},navConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:3,appsRevision:2,notesCursor:0,notesEnabled:false},timestamp:1}),
  }})
  const node=(tag,props,children)=>({tag,props,children})
  for(const username of ['fixture-a','fixture-b']) {
    await bridge.request('/user/login',{username,password:'synthetic'})
    let loaded
    // Execute the actual pinned component setup/render with minimal Vue primitive doubles.
    // Remount matches the account page lifecycle after logout/login, not live tab switching.
    // The injected quota row binds the user store id: k=createBlock, C=unref,
    // ddliQuota is the module-scope chip component defined just above zl=ve({.
    const ddliQuota={__name:'ddliQuota'}
    const ddliTools={__name:'ddliTools'}
    const unref=value=>value&&typeof value==='object'&&'value' in value?value.value:value
    const context={ve:value=>value,v:()=>({value:{username:'stale-cache',_id:'fixture-user-'+username}}),x:value=>({value}),
      Z:()=>{loaded=bridge.request('/user/info');return loaded},u:{},d:{},n:{},w(){},
      K:node,b:node,z:value=>value,F:value=>value==null?'':String(value),
      k:(tag,props,children)=>node(tag,props,children??[]),C:unref,ddliQuota,ddliTools,
      il:{class:'userinfo'},ml:{class:'row'},vl:{class:'username'},xl:{class:'row'}}
    vm.runInNewContext('globalThis.component='+source.slice(start+3,end).replace(/,$/,'')+';',context)
    const render=context.component.setup({})
    await loaded
    for(let count=0;count<3;count++) {
      const tree=render({},[])
      const rows=tree.children.filter(row=>row.children[0]===' 用户名： ')
      assert.equal(rows.length,1)
      assert.equal(rows[0].children[1].tag,'p')
      assert.equal(rows[0].children[1].children,username)
      const quota=tree.children.find(row=>row.tag===ddliQuota)
      assert.equal(quota?.props.identity,'fixture-user-'+username)
      const tools=tree.children.find(row=>row.tag===ddliTools)
      assert.equal(tools?.props.identity,'fixture-user-'+username)
      assert.ok(!JSON.stringify(tree).includes('stale-cache'))
      if(username==='fixture-b')assert.ok(!JSON.stringify(tree).includes('fixture-a'))
    }
    await bridge.logout()
    await assert.rejects(bridge.request('/user/info'),error=>error.status===401)
  }
  assert.deepEqual(await readFile(originalFile(accountModulePath)),original)
})
