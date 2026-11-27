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
  const identityApiUrl='data:text/javascript;base64,'+assets.get('/ddli.cn/identity-api.mjs').toString('base64')
  const sessionClient=assets.get('/ddli.cn/session-client.mjs').toString().replace("'./api-client.mjs'",JSON.stringify(apiClientUrl)).replace("'./identity-api.mjs'",JSON.stringify(identityApiUrl))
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
  const reset=await load(Buffer.from(assets.get('/ddli.cn/desktop-reset.mjs').toString().replace("'./identity-api.mjs'",JSON.stringify(identityApiUrl))))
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

test('2.3.31 adapted account mounts the real profile for two users across repeated renders and logouts', async () => {
  const original=await readFile(originalFile(accountModulePath))
  const adapted=adaptItabAccountModule(original).toString()
  const moduleUrl=text=>'data:text/javascript;base64,'+Buffer.from(text).toString('base64')
  const readBrowser=name=>readFile(new URL('../src/browser/'+name,import.meta.url),'utf8')
  const replaceSpecifier=(source,before,after)=>{const parts=source.split(before);assert.equal(parts.length,2,'shipped specifier moved: '+before);return parts.join(after)}
  // The adapted account page renders createProfileComponent(...) from the shipped
  // account-profile module. Load both through data: modules, so the component the
  // account renders is the real Profile definition rather than a hand-written double.
  const vueUrl=moduleUrl(`export const y=(tag,props,children)=>({tag,props:props??{},children});`)
  const userStoreUrl=moduleUrl(`export const u=()=>globalThis.__ddliUser;`)
  const elementUrl=moduleUrl(`export const L={confirm:(...args)=>globalThis.__ddliConfirm(...args)};export const e='ElButton',a='ElInput',_='ElUpload',n='ElPopover',h='ElDialog',f='ElForm',u='ElFormItem';`)
  const iconUrl=moduleUrl(`export const I='ElIcon',U='ElAvatar';`)
  const backupUrl=moduleUrl(`export default 'Backup';`)
  const tailwindUrl=moduleUrl(`export const c=(kind,name)=>name;`)
  const historyUrl=moduleUrl(`export async function logoutWithPendingSaves(){await globalThis.__ddliLogout();}`)
  const snapshotUrl=moduleUrl(await readBrowser('sync-snapshot-change.mjs'))
  const loginUrl=moduleUrl(replaceSpecifier(await readBrowser('login-selection.mjs'),"'./sync-snapshot-change.mjs'",JSON.stringify(snapshotUrl)))
  const identityApiUrl=moduleUrl(await readBrowser('identity-api.mjs'))
  const guardUrl=moduleUrl(replaceSpecifier(replaceSpecifier(await readBrowser('identity-guard.mjs'),"'./login-selection.mjs'",JSON.stringify(loginUrl)),"'./identity-api.mjs'",JSON.stringify(identityApiUrl)))
  // The profile module binds one guard instance; the bridge must bind that same
  // instance on login/logout, exactly as the production page does.
  const guardModule=await import(guardUrl)
  const profileUrl=moduleUrl(replaceSpecifier(replaceSpecifier(await readBrowser('account-profile.mjs'),"'./identity-guard.mjs'",JSON.stringify(guardUrl)),"'./identity-api.mjs'",JSON.stringify(identityApiUrl)))
  let accountSource=adapted
  for(const [specifier,url] of [["'/chunks/vendor-vue-Nq1w0RH7.js'",vueUrl],["'/chunks/stocksCache-Bg9B71aN.js'",userStoreUrl],
    ["'/chunks/vendor-element-plus-n6HoeMX0.js'",elementUrl],["'./IconUser-MljoVcLR.js'",iconUrl],["'./user-avatar-CbsLe7mM.js'",iconUrl],
    ["'./IconDots-mNt-V6JF.js'",iconUrl],["'./IconPencil-DFsPvpeh.js'",iconUrl],["'/ddli.cn/account-profile.mjs'",profileUrl],
    ["'./backup-BCGNMKgB.js'",backupUrl],["'./tailwind--D9w5F5t.js'",tailwindUrl],["'/ddli.cn/history-ui.mjs'",historyUrl]])
    accountSource=replaceSpecifier(accountSource,specifier,JSON.stringify(url))
  const {default:account,Profile}=await import(moduleUrl(accountSource+'\nexport {Profile};\n'))
  assert.equal(Profile.props.identity,String)
  for(const name of ['load','uploadAvatar','saveNickname','savePassword','deleteAccount'])assert.equal(typeof Profile.methods[name],'function')
  const nicknames=new Map([['fixture-a','账号甲'],['fixture-b','账号乙']])
  let current=null,session=null,reloads=0,confirmations=0,profileReads=0
  const bridge=createNativeBridge({guard:guardModule.identityGuard,client:{
    login:async username=>(current={userId:'id-'+username,username,nickname:nicknames.get(username)}),refresh:async()=>current,
    logout:async()=>{current=null},
    sync:async()=>syncReadResult({desktop:{schemaVersion:1,baseConfig:{},navConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:3,appsRevision:2,notesCursor:0,notesEnabled:false},timestamp:1}),
  }})
  const saved={fetch:globalThis.fetch,location:globalThis.location,user:globalThis.__ddliUser,confirm:globalThis.__ddliConfirm,logout:globalThis.__ddliLogout}
  try{
    globalThis.fetch=async(path,options)=>{
      assert.equal(path,'/api/v1/auth/session');assert.equal(options.redirect,'error');profileReads++
      return session?Response.json({data:{user:{id:session.userId,username:session.username,nickname:session.nickname},csrfToken:'csrf-fixture'}})
        :Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401})
    }
    globalThis.location={reload(){reloads++}}
    globalThis.__ddliConfirm=async()=>{confirmations++}
    globalThis.__ddliLogout=async()=>{await bridge.logout();session=null}
    const mountAccount=user=>{
      globalThis.__ddliUser=user
      const instance=Object.assign({},account.setup(),account.data())
      for(const [name,method] of Object.entries(account.methods))instance[name]=method.bind(instance)
      return instance
    }
    const mountProfile=identity=>{
      const profile={...Profile.data(),identity,$refs:{},$emit(){}}
      for(const [name,method] of Object.entries(Profile.methods))profile[name]=method.bind(profile)
      return profile
    }
    const mount=async identity=>{const profile=mountProfile(identity);Profile.mounted.call(profile);await new Promise(resolve=>setImmediate(resolve));return profile}
    const profileRows=tree=>tree.children[0].children.filter(child=>child?.props?.class==='ddli-profile-row')
    const nicknameRow=tree=>profileRows(tree).find(row=>row.children[0].children==='昵称：')
    const logoutButton=tree=>tree.children.find(child=>child?.props?.class==='setting-panel ddli-account-logout').children[0]
    const previous=[]
    for(const {username,nickname} of [{username:'fixture-a',nickname:'账号甲'},{username:'fixture-b',nickname:'账号乙'}]){
      await bridge.request('/user/login',{username,password:'synthetic'})
      const user=(await bridge.request('/user/info')).data
      assert.equal(user._id,'id-'+username);assert.equal(user.username,username);assert.equal(user.nickname,nickname)
      session={userId:user._id,username,nickname}
      const instance=mountAccount(user),profile=await mount(user._id)
      assert.equal(profile.error,'');assert.equal(profile.user.userId,user._id);assert.equal(profile.user.nickname,nickname)
      let accountTree,profileTree
      for(let count=0;count<3;count++){
        const next=account.render.call(instance)
        const nodes=next.children.filter(child=>child?.tag===Profile)
        assert.equal(nodes.length,1)
        assert.equal(nodes[0].props.identity,user._id);assert.equal(nodes[0].props.key,user._id)
        assert.equal(next.children.find(child=>child?.tag==='Backup').props.embedded,true)
        assert.equal(logoutButton(next).children(),'退出登录')
        const rendered=Profile.render.call(profile)
        assert.equal(nicknameRow(rendered).children[0].children,'昵称：')
        assert.equal(nicknameRow(rendered).children[1].children,nickname)
        assert.ok(!profileRows(rendered).some(row=>row.children[1]?.children===username),'有昵称时不另显用户名')
        for(const stale of previous)assert.ok(!JSON.stringify(rendered).includes(stale.nickname))
        if(accountTree)assert.equal(JSON.stringify(next),JSON.stringify(accountTree))
        if(profileTree)assert.equal(JSON.stringify(rendered),JSON.stringify(profileTree))
        accountTree=next;profileTree=rendered
      }
      for(const stale of previous){
        assert.ok(!JSON.stringify(accountTree).includes(stale.identity))
        assert.ok(!JSON.stringify(profileTree).includes(stale.nickname))
      }
      const before=reloads,confirmed=confirmations
      await instance.logout()
      assert.equal(instance.error,'');assert.equal(confirmations,confirmed+1);assert.equal(reloads,before+1)
      await assert.rejects(bridge.request('/user/info'),error=>error.status===401)
      assert.equal(account.render.call(mountAccount(null)),null)
      const after=await mount(user._id)
      assert.equal(after.user,null);assert.equal(after.error,'登录状态已变化，请刷新页面')
      previous.push({identity:user._id,username,nickname})
    }
    // Without a nickname the same shipped row falls back to the session username.
    // A page reload rebuilds the guard, so bind the session it will verify.
    guardModule.identityGuard.bind({userId:'id-fixture-a'})
    session={userId:'id-fixture-a',username:'fixture-a'}
    const fallback=await mount('id-fixture-a')
    assert.equal(fallback.error,'');assert.equal(nicknameRow(Profile.render.call(fallback)).children[1].children,'fixture-a')
    assert.equal(profileReads,5)
    assert.deepEqual(await readFile(originalFile(accountModulePath)),original)
  }finally{
    for(const [key,value] of [['fetch',saved.fetch],['location',saved.location],['__ddliUser',saved.user],['__ddliConfirm',saved.confirm],['__ddliLogout',saved.logout]])
      if(value===undefined)delete globalThis[key];else globalThis[key]=value
  }
})
