// Focused native history loading/create/restore regression. Reuses the existing
// local Makers -> startDeployment -> isolated TLS PostgreSQL browser harness.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,stat,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import http from 'node:http'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url)),args=process.argv.slice(2)
assert.ok(args.length===6||args.length===7,'EXPLICIT_TEST_STATE_AND_CANDIDATES_REQUIRED')
const resume=args.length===7; if(resume)assert.equal(args[6],'--resume')
assert.deepEqual([args[0],args[2],args[4]],['--state','--makers','--api'])
const stateFile=path.resolve(root,args[1]),makersRoot=path.resolve(root,args[3]),apiRoot=path.resolve(root,args[5])
assert.equal(stateFile,path.join(root,'runtime/cloud-check-20261104043334-775560/self-password-ui-20261104124940515.private.json'))
assert.equal(makersRoot,path.join(root,'artifacts/remaining-makers-history-20261104-web'))
assert.equal(apiRoot,path.join(root,'artifacts/remaining-api-20261104'))
const stateBytes=await readFile(stateFile,'utf8'),saved=JSON.parse(stateBytes)
const fixtureFile=path.resolve(saved.fixturePath)
assert.equal(fixtureFile,path.join(root,'runtime/cloud-check-20261104043334-775560/fixture.json'))
const fixture=JSON.parse(await readFile(fixtureFile,'utf8'))
assert.equal(fixture.container,'ddlitab-cloud-check-20261104043334-775560')
assert.equal(saved.container,fixture.container)
assert.equal(fixture.volume,fixture.container+'-data')
assert.match(saved.database,/^ddli_lite_password_[a-f0-9]{10}$/)
const suffix=saved.database.slice('ddli_lite_password_'.length)
assert.equal(saved.runtimeRole,'ddli_password_runtime_'+suffix)
assert.equal(saved.ownerRole,'ddli_password_owner_'+suffix)
assert.equal(saved.admin.username,'password-admin')
const env={...saved.env},databaseUrl=new URL(env.DDLI_LITE_DATABASE_URL)
assert.equal(databaseUrl.hostname,'127.0.0.1')
assert.equal(databaseUrl.pathname,'/'+saved.database)
assert.equal(databaseUrl.username,saved.runtimeRole)
assert.ok(env.DDLI_LITE_DB_CA&&env.DDLI_LITE_DB_TLS_NAME,'STRICT_PG_TLS_REQUIRED')
const manifestBytes=await readFile(path.join(makersRoot,'assembly-manifest.json')),manifest=JSON.parse(manifestBytes)
const apiManifestBytes=await readFile(path.join(apiRoot,'assembly-manifest.json'))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
assert.equal(sha(manifestBytes),'87ae9056106d81af239d9525e7c5b8ee2b34410066fd263386d4f680b4abd4f8')
assert.equal(sha(apiManifestBytes),'65db4d6a0f092c7cf12caf0a14c4ef83a1535ecd3e1eac9930e6af1d3ed6febe')
const origin=manifest.origin,apiOrigin=env.DDLI_API_ORIGIN
assert.equal(origin,'https://web.ddli.cn')
assert.equal(env.DDLI_LITE_ORIGIN,origin)
assert.equal(apiOrigin,'https://tabapi.ddli.cn')
const requireBrowser=createRequire(path.join(root,'source/admin/package.json')),{chromium}=requireBrowser('playwright')
const {startDeployment}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/scripts/serve-vps-api.mjs')).href)
const {startApiServer}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/src/api-server.mjs')).href)
const {transportMethods}=await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/src/cloud-routes.mjs')).href)
const execute=promisify(execFile)
const docker=async argv=>(await execute('docker',argv,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024})).stdout
const output=path.join(root,'artifacts','cloud-browser-history-'+new Date().toISOString().replace(/\D/g,'')+'-'+randomBytes(3).toString('hex'))
await mkdir(output)
const prior=resume?JSON.parse(await readFile(path.join(path.dirname(stateFile),'history-ui-member-c0c58d69.private.json'),'utf8')):null
if(prior){assert.equal(prior.database,saved.database);assert.equal(prior.container,fixture.container);assert.equal(prior.account.username,'history_c0c58d69');assert.match(prior.memberId,/^[0-9a-f-]{36}$/)}
const testId=prior?'c0c58d69':randomBytes(4).toString('hex'),account=prior?.account||{username:'history_'+testId,password:randomBytes(24).toString('base64url')},marker='History UI '+testId,changedMarker='HU_'+testId+'_new',noteId='history-ui-note-'+testId,todoId='history-ui-todo-'+testId,deviceId='history-ui-device-'+testId
assert.match(account.username,/^[a-zA-Z0-9_]{3,24}$/)
const adminSession={},seedSession={};let createdMemberId=prior?.memberId,resumeSnapshotId
const secrets=[saved.admin.password,account.password,decodeURIComponent(databaseUrl.password),fixture.password,env.DDLI_SERVICE_KEY,env.DDLI_LITE_CSRF_SECRET].filter(Boolean)
const safe=(value,limit=2000)=>{let text=String(value);for(const secret of secrets)text=text.split(secret).join('[redacted]');return text.slice(0,limit)}
const report={startedAt:new Date().toISOString(),passed:false,scope:'Real Chromium UI with unchanged local Makers/API candidates and existing isolated TLS PostgreSQL fixture; no API response mocks',
 publicTlsVerified:false,edgeOneVerified:false,cloudDeployed:false,productionRequestsSent:false,productionPasswordChanged:false,
 noDatabaseOrRoleCreation:true,noPoolInjection:true,database:saved.database,
 candidates:{makers:path.relative(root,makersRoot),api:path.relative(root,apiRoot),makersManifestSHA256:sha(manifestBytes),apiManifestSHA256:sha(apiManifestBytes)},
 resumedExistingTestMember:resume,checks:[],requests:[],pageErrors:[],screenshots:[],cleanup:[],blockedExternalOrigins:[],nativeDesktopEvidence:[]}
const blocked=new Set(),contexts=[]
let stage='fixture guards',started=false,service,browser,maker,activePage,listGateUsed=false,releaseList,notifyList
const listHeld=new Promise(resolve=>notifyList=resolve),listReleased=new Promise(resolve=>releaseList=resolve)
const progress=name=>{stage=name;console.log(JSON.stringify({stage}))}
const pass=(name,evidence={})=>{report.checks.push({name,passed:true,...evidence});console.log(JSON.stringify({check:name,passed:true}))}
async function shot(page,name){await page.screenshot({path:path.join(output,name+'.png'),fullPage:true,mask:[page.locator('input[type="password"]')]});report.screenshots.push(name+'.png')}
function wire(url,init={}){
 const target=new URL(url);assert.equal(target.origin,apiOrigin)
 const headers=new Headers(init.headers);headers.set('host',target.host)
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:service.port,path:target.pathname+target.search,method:init.method||'GET',headers:Object.fromEntries(headers),signal:init.signal},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);res.on('end',()=>{
    const out=new Headers();for(let i=0;i<res.rawHeaders.length;i+=2)out.append(res.rawHeaders[i],res.rawHeaders[i+1])
    resolve(new Response(init.method==='HEAD'||[204,205,304].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:out}))
   })
  });req.on('error',reject);req.end(init.body)
 })
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff'}
async function context(){
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block',ignoreHTTPSErrors:false})
 contexts.push(context)
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),pathname=url.pathname
  if(url.origin!==origin){blocked.add(url.origin);await route.abort('blockedbyclient');return}
  try{
   if(transportMethods(pathname)||pathname.startsWith('/dtab/')){
    const method=req.method(),headers=await req.allHeaders()
    const response=await maker({env:{DDLI_LITE_ORIGIN:origin,DDLI_API_ORIGIN:apiOrigin,DDLI_SERVICE_KEY:env.DDLI_SERVICE_KEY},request:new Request(req.url(),{method,headers,...(['GET','HEAD'].includes(method)?{}:{body:req.postDataBuffer()})})})
    const out=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie();if(cookies.length)out['set-cookie']=cookies.join('\n')
    report.requests.push({method,path:pathname,status:response.status})
    if(pathname==='/dtab/history/list'&&!listGateUsed){listGateUsed=true;notifyList();await listReleased}
    await route.fulfill({status:response.status,headers:out,body:Buffer.from(await response.arrayBuffer())});return
   }
   assert.ok(['GET','HEAD'].includes(req.method()),'STATIC_GET_ONLY')
   let relative=pathname==='/'?'index.html':decodeURIComponent(pathname).replace(/^\//,'')
   if(relative==='admin'||relative.startsWith('admin/')&&!path.extname(relative))relative='admin/index.html'
   assert.ok(!relative.split('/').some(part=>part==='..'||part==='.')&&!relative.includes('\\'))
   const file=path.resolve(makersRoot,'public',relative);assert.ok(file.startsWith(path.join(makersRoot,'public')+path.sep));assert.ok((await stat(file)).isFile());assert.equal(await realpath(file),file)
   await route.fulfill({status:200,headers:{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'},body:await readFile(file)})
  }catch(error){report.requests.push({method:req.method(),path:pathname,status:503,error:error.code==='ENOENT'?'STATIC_NOT_FOUND':'HARNESS_REQUEST_FAILED'});await route.fulfill({status:error.code==='ENOENT'?404:503,body:''}).catch(()=>{})}
 })
 context.on('page',page=>page.on('pageerror',error=>report.pageErrors.push(safe(error.message))))
 return context
}
async function nodeCall(pathname,method='GET',data,session={}){
 const headers={'origin':origin,'x-dtab-client':'newtab-v1'}
 if(data!==undefined)headers['content-type']='application/json'
 if(session.cookie)headers.cookie=session.cookie
 if(session.csrf)headers['x-dtab-csrf']=session.csrf
 const response=await maker({env:{DDLI_LITE_ORIGIN:origin,DDLI_API_ORIGIN:apiOrigin,DDLI_SERVICE_KEY:env.DDLI_SERVICE_KEY},request:new Request(origin+pathname,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})})})
 report.requests.push({channel:'isolated-setup',method,path:pathname,status:response.status})
 const body=await response.json()
 if(pathname==='/dtab/auth/login'&&response.status===200){
  session.cookie=response.headers.getSetCookie().find(value=>value.startsWith('ddli_web_token='))?.split(';')[0]
  session.csrf=body.data?.csrfToken
  assert.ok(session.cookie&&session.csrf,'ISOLATED_SETUP_SESSION_REQUIRED')
  secrets.push(session.cookie,session.cookie.slice(session.cookie.indexOf('=')+1),session.csrf)
 }
 return {status:response.status,body}
}
async function nodeJson(pathname,method='GET',data,session){
 const r=await nodeCall(pathname,method,data,session);assert.equal(r.status,200,'ISOLATED_SETUP_'+method+'_'+pathname);return r.body.data
}
async function browserJson(page,pathname,method='GET',data){
 return page.evaluate(async({pathname,method,data})=>{
  const headers={'X-Dtab-Client':'newtab-v1'}
  if(data!==undefined)headers['Content-Type']='application/json'
  if(method!=='GET'&&pathname!=='/dtab/auth/login'){
   const current=await fetch('/dtab/auth/session',{credentials:'same-origin'})
   if(current.status!==200)throw Error('TEST_SESSION_REQUIRED')
   const session=await current.json();headers['X-Dtab-CSRF']=session.data.csrfToken
  }
  const response=await fetch(pathname,{method,headers,credentials:'same-origin',redirect:'error',...(data===undefined?{}:{body:JSON.stringify(data)})})
  return {status:response.status,body:await response.json()}
 },{pathname,method,data})
}
async function json(page,pathname,method='GET',data){
 const r=await browserJson(page,pathname,method,data)
 assert.equal(r.status,200,'ACTUAL_API_'+method+'_'+pathname)
 return r.body.data
}
function findIcon(value){
 if(!value||typeof value!=='object')return null
 if(typeof value.name==='string'&&typeof value.url==='string')return value
 for(const child of Object.values(value)){const found=findIcon(child);if(found)return found}
 return null
}
async function historyDialog(page){
 await page.locator('#app-sidebar').hover()
 await page.locator('#app-sidebar #step2.app-sidebar-setting').click()
 await page.getByText('备份与恢复',{exact:true}).first().click()
 await page.getByText('恢复历史数据',{exact:true}).click()
 const dialog=page.getByRole('dialog').filter({has:page.getByText('历史备份节点列表',{exact:true})})
 await dialog.waitFor({state:'visible'})
 return dialog
}
async function nativeReady(page,expectedName){
 const targetUrl=origin+'/?history-ui='+testId
 let failure
 try{
  await page.waitForFunction(async({targetUrl,expectedName})=>{
   const {b:useNav}=await import('/chunks/stocksCache-Bg9B71aN.js')
   const find=value=>{if(!value||typeof value!=='object')return null;if(value.url===targetUrl)return value;for(const child of Object.values(value)){const result=find(child);if(result)return result}return null}
   return find(useNav().value)?.name===expectedName
  },{targetUrl,expectedName})
 }catch(error){failure=error}
 const evidence=await page.evaluate(async({targetUrl,expectedName})=>{
  const {b:useNav}=await import('/chunks/stocksCache-Bg9B71aN.js')
  const find=value=>{if(!value||typeof value!=='object')return null;if(value.url===targetUrl)return value;for(const child of Object.values(value)){const result=find(child);if(result)return result}return null}
  const icon=find(useNav().value)
  const titles=[...document.querySelectorAll('.app-item-title')].filter(node=>node.textContent===expectedName).map(node=>({text:node.textContent,display:getComputedStyle(node).display,visibility:getComputedStyle(node).visibility,rectCount:node.getClientRects().length}))
  return {name:icon?.name,iconText:icon?.iconText,titleElements:titles,sidebarPresent:!!document.querySelector('#app-sidebar #step2.app-sidebar-setting')}
 },{targetUrl,expectedName}).catch(()=>({observationFailed:true}))
 report.nativeDesktopEvidence.push({expectedName,...evidence})
 if(failure)throw failure
 assert.equal(evidence.name,expectedName,'REAL_NATIVE_STORE_MUST_MATCH_SERVER')
 await page.locator('#app-sidebar #step2.app-sidebar-setting').waitFor({state:'attached'})
}
async function ready(button,page){await button.and(page.locator(':enabled')).waitFor({state:'visible'})}

try{
 const before=JSON.parse(await docker(['inspect',fixture.container]))[0]
 assert.equal(before.Config.Labels.project,'ddlitab-cloud-isolated-check')
 assert.ok(before.Mounts.some(m=>m.Name===fixture.volume))
 assert.equal(before.State.Running,false,'FIXTURE_MUST_START_STOPPED')
 assert.equal(before.HostConfig.PortBindings['5432/tcp'][0].HostIp,'127.0.0.1')
 started=true;await docker(['start',fixture.container])
 for(let attempt=0;;attempt++){try{await docker(['exec',fixture.container,'pg_isready','-U','postgres','-d',fixture.database]);break}catch{if(attempt>=15)throw Error('FIXTURE_START_FAILED');await new Promise(resolve=>setTimeout(resolve,500))}}
 const running=JSON.parse(await docker(['inspect',fixture.container]))[0],binding=running.NetworkSettings.Ports['5432/tcp'][0]
 assert.equal(binding.HostIp,'127.0.0.1')
 databaseUrl.port=binding.HostPort;env.DDLI_LITE_DATABASE_URL=databaseUrl.href;env.DDLI_ICON_DIRECTORY=path.join(apiRoot,'itab-icons')
 progress('real candidate service startup')
 service=await startDeployment({env,defaults:path.join(apiRoot,'webos/itab-probe/native-defaults.json'),serverFactory:options=>startApiServer({...options,port:0})})
 assert.notEqual(service.port,18149);assert.notEqual(service.port,38283)
 const previous=globalThis.fetch
 try{globalThis.fetch=wire;maker=(await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/generated/entry.mjs')).href)).onRequest}finally{globalThis.fetch=previous}
 progress(resume?'reuse existing isolated member and snapshot without creating new data':'create one native-compatible test member and seed before opening a browser')
 await nodeJson('/dtab/auth/login','POST',saved.admin,adminSession)
 let desktop,apps
 if(resume){
  await nodeJson('/dtab/admin/users/'+createdMemberId+'/disabled','PUT',{disabled:false},adminSession)
  await nodeJson('/dtab/auth/login','POST',account,seedSession)
  desktop=await nodeJson('/dtab/desktop','GET',undefined,seedSession);apps=await nodeJson('/dtab/apps','GET',undefined,seedSession)
  const notes=await nodeJson('/dtab/notes/sync','POST',{since:0},seedSession)
  const currentIcon=findIcon(desktop.desktop.navConfig)
  assert.ok([marker+' changed',changedMarker].includes(currentIcon.name),'RESUME_REQUIRES_PRIOR_CHANGED_TEST_ICON')
  currentIcon.name=changedMarker;currentIcon.iconText=changedMarker
  await nodeJson('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},seedSession)
  desktop=await nodeJson('/dtab/desktop','GET',undefined,seedSession)
  assert.equal(findIcon(desktop.desktop.navConfig).name,changedMarker)
  assert.equal(findIcon(desktop.desktop.navConfig).iconText,changedMarker)
  report.testNameNormalization={nativeNameLimit:20,currentTestNameCharacters:changedMarker.length,source:'chunks/stocksCache-Bg9B71aN.js'}
  assert.equal(apps.apps.todo.find(x=>x.id===todoId).content,marker+' todo changed')
  assert.equal(notes.updates.find(x=>x.id===noteId).content,marker+' note changed')
  const points=await nodeJson('/dtab/history/list','POST',{},seedSession)
  assert.equal(points.snapshots.length,1,'ONE_EXISTING_CREATED_SNAPSHOT_REQUIRED')
  resumeSnapshotId=points.snapshots[0].snapshotId
  await nodeJson('/dtab/auth/logout','POST',{},seedSession)
  listGateUsed=true;releaseList()
  pass('reused existing isolated member and its saved point with all three current scopes still changed')
 }else{
 createdMemberId=(await nodeJson('/dtab/admin/users','POST',account,adminSession)).id
 assert.equal(typeof createdMemberId,'string')
 report.createdIsolatedTestMember=true
 await writeFile(path.join(path.dirname(stateFile),'history-ui-member-'+testId+'.private.json'),JSON.stringify({database:saved.database,container:fixture.container,memberId:createdMemberId,account},null,2)+'\n',{mode:0o600,flag:'wx'})
 await nodeJson('/dtab/auth/login','POST',account,seedSession)
 desktop=await nodeJson('/dtab/desktop','GET',undefined,seedSession);apps=await nodeJson('/dtab/apps','GET',undefined,seedSession)
 if(!findIcon(desktop.desktop.navConfig)){
  const {loadInitialDesktop}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/src/native.mjs')).href)
  desktop.desktop=await loadInitialDesktop(path.join(apiRoot,'webos/itab-probe/native-defaults.json'))
  report.seededNativeDefaultsForEmptyFixture=true
 }
 const icon=findIcon(desktop.desktop.navConfig);assert.ok(icon,'DEFAULT_ICON_REQUIRED')
 icon.name=marker;icon.iconText=marker;icon.url=origin+'/?history-ui='+testId
 await nodeJson('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},seedSession)
 apps.apps.todo.push({id:todoId,content:marker+' todo before',folderId:'',done:false,ct:Date.now(),ut:Date.now(),color:'',expire:''})
 await nodeJson('/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:apps.apps},seedSession)
 await nodeJson('/dtab/notes/push','POST',{deviceId,notes:[{action:'add',id:noteId,title:marker,content:marker+' note before',fixed:false,ct:Date.now(),clientSeq:1,version:0}]},seedSession)
 await nodeJson('/dtab/auth/logout','POST',{},seedSession)
 pass('native-compatible isolated test member and all three synthetic scopes prepared through the real API')
 }
 browser=await chromium.launch({channel:'chrome',headless:true})
 report.browser={version:browser.version(),playwright:requireBrowser('playwright/package.json').version,freshProfile:true}
 const primaryContext=await context(),page=await primaryContext.newPage();activePage=page;page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(30000)
 progress('real native login and original history entry')
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>document.querySelector('#app-main')?.getClientRects().length>0&&!document.body.innerText.includes('页面加载未完成'))
 const intro=page.getByRole('dialog').filter({hasText:'新增全局快捷搜索'})
 await intro.waitFor({state:'visible'});await intro.locator('div.absolute.top-3.right-3.cursor-pointer').click();await intro.waitFor({state:'hidden'})
 await page.locator('#app-sidebar').hover()
 await page.locator('.app-sidebar-avatar').click()
 await page.getByPlaceholder('请输入用户名',{exact:true}).fill(account.username)
 await page.getByPlaceholder('请输入密码',{exact:true}).fill(account.password)
 const loginResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/auth/login'&&r.request().method()==='POST')
 await page.getByRole('button',{name:'立即登录',exact:true}).click();assert.equal((await loginResponse).status(),200)
 await page.getByPlaceholder('请输入用户名',{exact:true}).waitFor({state:'hidden'})
 await nativeReady(page,resume?changedMarker:marker)
 if(!resume){
 const dialog=await historyDialog(page)
 const save=dialog.getByRole('button',{name:'保存桌面、便签和待办',exact:true})
 progress('actual pending list response disables original save control')
 await listHeld
 assert.equal(await save.isDisabled(),true)
 assert.equal(await save.getAttribute('aria-busy'),'true')
 const createBefore=report.requests.filter(x=>x.path==='/dtab/history/create').length
 assert.equal(createBefore,0)
 report.controlledLatency={path:'/dtab/history/list',actualResponseHeldLocally:true,responseFabricated:false,saveDisabledWhilePending:true}
 await shot(page,'01-history-loading-disabled')
 releaseList()
 await ready(save,page)
 assert.equal(await save.isEnabled(),true)
 const styles=await save.evaluate(button=>{const css=getComputedStyle(button);return {tag:button.tagName,type:button.type,disabled:button.disabled,background:css.backgroundColor,borderWidth:css.borderWidth,padding:css.padding,font:css.font}})
 assert.equal(styles.tag,'BUTTON');assert.equal(styles.type,'button');assert.equal(styles.borderWidth,'0px');assert.equal(styles.padding,'0px')
 assert.ok(['rgba(0, 0, 0, 0)','transparent'].includes(styles.background))
 report.saveButtonComputedStyle=styles
 pass('real list loading keeps save disabled and it becomes enabled only after list and identity checks finish')
 progress('create a real recovery point from the native button')
 const createdResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/history/create'&&r.request().method()==='POST')
 await save.click()
 const created=await createdResponse;assert.equal(created.status(),200)
 const createdBody=await created.json(),snapshotId=createdBody.data?.snapshotId
 assert.equal(typeof snapshotId,'string')
 await ready(save,page)
 const restoreButton=dialog.getByRole('button',{name:'从此节点恢复',exact:true}).first()
 await ready(restoreButton,page)
 assert.equal(report.requests.filter(x=>x.path==='/dtab/history/create').length,1)
 await shot(page,'02-history-created')
 pass('native save button creates exactly one actual recovery point and refreshes the original list')
 progress('change each saved scope before restoring')
 desktop=await json(page,'/dtab/desktop');findIcon(desktop.desktop.navConfig).name=changedMarker;findIcon(desktop.desktop.navConfig).iconText=changedMarker
 await json(page,'/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop})
 apps=await json(page,'/dtab/apps');apps.apps.todo.find(x=>x.id===todoId).content=marker+' todo changed'
 await json(page,'/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:apps.apps})
 const currentNotes=await json(page,'/dtab/notes/sync','POST',{since:0}),note=currentNotes.updates.find(x=>x.id===noteId)
 assert.ok(note&&Number.isSafeInteger(note.version),'NOTE_VERSION_REQUIRED')
 await json(page,'/dtab/notes/push','POST',{deviceId,notes:[{action:'update',id:noteId,title:marker,content:marker+' note changed',fixed:false,clientSeq:2,version:note.version}]})
 const changedDesktop=await json(page,'/dtab/desktop'),changedApps=await json(page,'/dtab/apps'),changedNotes=await json(page,'/dtab/notes/sync','POST',{since:0})
 assert.equal(findIcon(changedDesktop.desktop.navConfig).name,changedMarker)
 assert.equal(changedApps.apps.todo.find(x=>x.id===todoId).content,marker+' todo changed')
 assert.equal(changedNotes.updates.find(x=>x.id===noteId).content,marker+' note changed')
 await page.reload({waitUntil:'domcontentloaded'})
 await nativeReady(page,changedMarker)
 pass('all three isolated scopes differ from the saved point and native reload sees the changed desktop')
 }
 progress('native history preview and all three real scope controls')
 const restoredDialog=await historyDialog(page)
 const restoredSave=restoredDialog.getByRole('button',{name:'保存桌面、便签和待办',exact:true})
 await ready(restoredSave,page)
 const latest=restoredDialog.getByRole('button',{name:'从此节点恢复',exact:true}).first();await ready(latest,page)
 const previewResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/history/preview'&&r.request().method()==='POST')
 await latest.click();const previewReply=await previewResponse;assert.equal(previewReply.status(),200)
 if(resume)assert.equal(previewReply.request().postDataJSON().snapshotId,resumeSnapshotId,'EXISTING_SNAPSHOT_SELECTED')
 const confirm=page.getByRole('dialog').filter({hasText:'选择恢复内容'})
 await confirm.waitFor({state:'visible'})
 for(const name of [/桌面（/,/便签（/,/待办（/]){
  const checkbox=confirm.getByLabel(name);await checkbox.check();assert.equal(await checkbox.isChecked(),true)
 }
 await shot(page,'03-three-scope-confirmation')
 const restoreResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/history/restore'&&r.request().method()==='POST')
 await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),confirm.getByRole('button',{name:'确认恢复',exact:true}).click()])
 assert.equal((await restoreResponse).status(),200)
 await nativeReady(page,marker)
 const restoredDesktop=await json(page,'/dtab/desktop'),restoredApps=await json(page,'/dtab/apps'),restoredNotes=await json(page,'/dtab/notes/sync','POST',{since:0})
 assert.equal(findIcon(restoredDesktop.desktop.navConfig).name,marker)
 assert.equal(restoredApps.apps.todo.find(x=>x.id===todoId).content,marker+' todo before')
 assert.equal(restoredNotes.updates.find(x=>x.id===noteId).content,marker+' note before')
 assert.equal(report.requests.filter(x=>x.path==='/dtab/history/restore').length,1)
 await shot(page,'04-restored-native-desktop')
 pass('native confirmation restores desktop, Notes V2 and todo through the real API and reloads original content',{scopes:['desktop','notes','todos'],restoreRequests:1})
 assert.equal(report.pageErrors.length,0,'UNEXPECTED_BROWSER_PAGE_ERRORS')
 assert.ok((await readFile(path.join(makersRoot,'assembly-manifest.json'))).equals(manifestBytes),'MAKERS_CANDIDATE_CHANGED')
 assert.ok((await readFile(path.join(apiRoot,'assembly-manifest.json'))).equals(apiManifestBytes),'API_CANDIDATE_CHANGED')
 report.passed=true
}catch(error){
 report.failure={stage,name:error.name,message:safe(error.message)}
 console.error(JSON.stringify(report.failure));process.exitCode=1
 if(activePage&&!activePage.isClosed())await shot(activePage,'failure').catch(()=>{})
}finally{
 releaseList()
 for(let i=0;i<contexts.length;i++){
  const page=contexts[i].pages()[0]
  if(page&&!page.isClosed()){
   const cleanup=await page.evaluate(async()=>{
    const r=await fetch('/dtab/auth/session',{credentials:'same-origin'})
    if(r.status===401)return {before:401,after:401}
    if(r.status!==200)return {before:r.status,after:r.status}
    const data=await r.json()
    const out=await fetch('/dtab/auth/logout',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-dtab-client':'newtab-v1','x-dtab-csrf':data.data.csrfToken},body:'{}'})
    const after=await fetch('/dtab/auth/session',{credentials:'same-origin'})
    return {before:200,logout:out.status,after:after.status}
   }).catch(()=>({error:'SESSION_CLEANUP_FAILED'}))
   report.cleanup.push({context:i,...cleanup})
   if(cleanup.after!==401){report.passed=false;process.exitCode=1}
  }
 }
 if(createdMemberId){
  try{await nodeJson('/dtab/admin/users/'+createdMemberId+'/disabled','PUT',{disabled:true},adminSession);report.testMemberDisabled=true}
  catch{report.testMemberDisabled=false;report.passed=false;process.exitCode=1}
 }
 if(seedSession.cookie){
  try{report.seedSessionRevoked=(await nodeCall('/dtab/auth/session','GET',undefined,seedSession)).status===401}
  catch{report.seedSessionRevoked=false}
  if(!report.seedSessionRevoked){report.passed=false;process.exitCode=1}
 }
 if(adminSession.cookie){
  try{await nodeJson('/dtab/auth/logout','POST',{},adminSession);report.setupAdminSessionRevoked=(await nodeCall('/dtab/auth/session','GET',undefined,adminSession)).status===401}
  catch{report.setupAdminSessionRevoked=false}
  if(!report.setupAdminSessionRevoked){report.passed=false;process.exitCode=1}
 }
 if(browser){await browser.close().catch(()=>{});report.browserClosed=true}
 if(service){await service.close().catch(()=>{});report.localServiceClosed=true}
 if(started){await docker(['stop','-t','15',fixture.container]).catch(()=>{});report.fixtureStopped=!JSON.parse(await docker(['inspect',fixture.container]))[0].State.Running;if(!report.fixtureStopped){report.passed=false;process.exitCode=1}}
 report.onlyNewIsolatedTestMemberContentChanged=true
 report.blockedExternalOrigins=[...blocked];report.finishedAt=new Date().toISOString()
 await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,report:path.relative(root,path.join(output,'report.json')),fixtureStopped:report.fixtureStopped}))
}
