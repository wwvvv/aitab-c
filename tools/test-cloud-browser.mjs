// Isolated candidate browser acceptance. No request reaches the user's 18149 service.
// Usage: node tools/test-cloud-browser.mjs --fixture runtime/cloud-check-.../fixture.json
//   --makers artifacts/<candidate> --api artifacts/<installed-api-candidate>
// Browser HTTPS is intercepted locally; this is not EdgeOne or public TLS validation.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,stat,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import http from 'node:http'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {migrateDatabase,bootstrapFirstAdministrator} from '../source/webos/ddli-lite/src/cloud-database.mjs'

const root=fileURLToPath(new URL('..',import.meta.url)),args=process.argv.slice(2)
assert.equal(args.length,6,'EXPLICIT_CANDIDATES_AND_FIXTURE_REQUIRED')
assert.deepEqual([args[0],args[2],args[4]],['--fixture','--makers','--api'])
import {cloudTestCredentials, createFixtureLogin, fixtureDatabaseUrl} from './lib/cloud-test-credentials.mjs'
const {runtimePassword, adminPassword} = cloudTestCredentials(process.env)
const fixtureFile=path.resolve(root,args[1]),makersRoot=path.resolve(root,args[3]),apiRoot=path.resolve(root,args[5])
assert.equal(fixtureFile,path.join(root,'runtime/cloud-check-20261104043334-775560/fixture.json'))
for(const directory of [makersRoot,apiRoot])assert.ok(directory.startsWith(path.join(root,'artifacts')+path.sep))
const fixture=JSON.parse(await readFile(fixtureFile,'utf8'))
assert.equal(fixture.container,'ddlitab-cloud-check-20261104043334-775560')
assert.equal(fixture.volume,fixture.container+'-data')
const manifestBytes=await readFile(path.join(makersRoot,'assembly-manifest.json')),manifest=JSON.parse(manifestBytes)
assert.equal(manifest.origin,'https://preview.ddli.test')
const origin=manifest.origin,apiOrigin='https://browser-api.ddli.test'
const apiManifestBytes=await readFile(path.join(apiRoot,'assembly-manifest.json'))
const requireBrowser=createRequire(path.join(root,'source/admin/package.json')),{chromium}=requireBrowser('playwright')
const requireApi=createRequire(path.join(apiRoot,'package.json')),{Pool}=requireApi('pg'),bcrypt=requireApi('bcryptjs')
const {startDeployment}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/scripts/serve-vps-api.mjs')).href)
const {startApiServer}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/src/api-server.mjs')).href)
const {transportMethods}=await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/src/cloud-routes.mjs')).href)
const {verifyDatabaseIdentity}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/src/config.mjs')).href)
const execute=promisify(execFile),docker=async argv=>(await execute('docker',argv,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024})).stdout
const suffix=randomBytes(5).toString('hex'),stamp=new Date().toISOString().replace(/\D/g,'')
const database='ddli_lite_browser_'+suffix,ownerRole='ddli_browser_owner_'+suffix,runtimeRole='ddli_browser_runtime_'+suffix
const adminAccount={username:'admin_'+suffix,password:adminPassword},ordinaryAccount={username:'member_'+suffix,password:randomBytes(24).toString('hex')}
const state=path.join(root,'runtime','cloud-browser-'+stamp+'-'+suffix),output=path.join(root,'artifacts','cloud-browser-'+stamp+'-'+suffix)
await mkdir(state);await mkdir(output)
const report={schemaVersion:1,startedAt:new Date().toISOString(),passed:false,
 scope:'Real Chromium with local HTTPS routing to unchanged Makers candidate, real loopback API HTTP, and verified TLS PostgreSQL 18',
 publicTlsVerified:false,edgeOneVerified:false,cloudDeployed:false,existingBusinessDataTouched:false,
 candidates:{makers:path.relative(root,makersRoot),api:path.relative(root,apiRoot),makersManifestSHA256:createHash('sha256').update(manifestBytes).digest('hex'),apiManifestSHA256:createHash('sha256').update(apiManifestBytes).digest('hex')},
 fixture:{container:fixture.container,database,dataRetained:true},checks:[],findings:[],screenshots:[],requests:[],blockedExternalOrigins:[],pageErrors:[]}
const secrets=[fixture.password,runtimePassword,adminAccount.password,ordinaryAccount.password]
const safe=(value,limit=2000)=>{let result=String(value);for(const secret of secrets)if(secret)result=result.split(secret).join('[redacted]');return result.slice(0,limit)}
const progress=name=>{console.log(JSON.stringify({stage:name}));stage=name}
const passed=(name,evidence={})=>{report.checks.push({name,passed:true,...evidence});console.log(JSON.stringify({check:name,passed:true}))}
let stage='fixture checks',startedContainer=false,control,admin,service,browser,activePage,maker,env
const blocked=new Set(),runtimeLogs=[]
const snapshots=[]
async function shot(page,name){await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});report.screenshots.push(name+'.png')}
async function observe(page){
 return page.evaluate(()=>({url:location.pathname+location.hash,title:document.title,text:document.body.innerText.slice(0,16000),
  inputs:[...document.querySelectorAll('input')].map(node=>({type:node.type,placeholder:node.placeholder,ariaLabel:node.getAttribute('aria-label')})),
  buttons:[...document.querySelectorAll('button,[role="button"]')].map(node=>({text:node.textContent.trim().slice(0,100),title:node.getAttribute('title'),ariaLabel:node.getAttribute('aria-label')})).slice(0,100)}))
}
function apiWire(url,init={}){
 const target=new URL(url);assert.equal(target.origin,apiOrigin)
 const headers=new Headers(init.headers);headers.set('host',target.host)
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:service.port,path:target.pathname+target.search,method:init.method||'GET',headers:Object.fromEntries(headers),signal:init.signal},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject)
   res.on('end',()=>{const out=new Headers();for(let i=0;i<res.rawHeaders.length;i+=2)out.append(res.rawHeaders[i],res.rawHeaders[i+1])
    resolve(new Response(init.method==='HEAD'||[204,205,304].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:out}))})
  });req.on('error',reject);req.end(init.body)
 })
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.mp3':'audio/mpeg','.mp4':'video/mp4','.txt':'text/plain'}
async function routed(context){
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url())
  if(url.origin!==origin){blocked.add(url.origin);await route.abort('blockedbyclient');return}
  const pathname=url.pathname
  try{
   if(transportMethods(pathname)||pathname.startsWith('/dtab/')){
    const method=req.method(),headers=await req.allHeaders(),body=req.postDataBuffer()
    const response=await maker({env:{DDLI_LITE_ORIGIN:origin,DDLI_API_ORIGIN:apiOrigin,DDLI_SERVICE_KEY:env.DDLI_SERVICE_KEY},request:new Request(req.url(),{method,headers,...(['GET','HEAD'].includes(method)?{}:{body})})})
    const out=Object.fromEntries(response.headers),cookies=response.headers.getSetCookie()
    if(cookies.length)out['set-cookie']=cookies.join('\n')
    const bytes=Buffer.from(await response.arrayBuffer())
    report.requests.push({method,path:pathname,status:response.status})
    await route.fulfill({status:response.status,headers:out,body:bytes});return
   }
   if(!['GET','HEAD'].includes(req.method())){await route.fulfill({status:405,body:''});return}
   let relative=pathname==='/'?'index.html':decodeURIComponent(pathname).replace(/^\//,'')
   if(relative==='admin'||relative.startsWith('admin/')&&!path.extname(relative))relative='admin/index.html'
   assert.ok(!relative.split('/').some(part=>part==='..'||part==='.')&&!relative.includes('\\'))
   const file=path.resolve(makersRoot,'public',relative)
   assert.ok(file.startsWith(path.join(makersRoot,'public')+path.sep))
   const info=await stat(file)
   if(!info.isFile()){await route.fulfill({status:404,body:''});return}
   assert.equal(await realpath(file),file)
   await route.fulfill({status:200,headers:{'content-type':mime[path.extname(file)]||'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'},body:req.method()==='HEAD'?Buffer.alloc(0):await readFile(file)})
  }catch(error){
   report.requests.push({method:req.method(),path:pathname,status:503,error:error.code==='ENOENT'?'STATIC_NOT_FOUND':'LOCAL_HARNESS_REQUEST_FAILED'})
   await route.fulfill({status:error.code==='ENOENT'?404:503,body:''}).catch(()=>{})
  }
 })
 context.on('page',page=>page.on('pageerror',error=>report.pageErrors.push(safe(error.message))))
 return context
}
async function browserJson(page,pathname,method='GET',data){
 return page.evaluate(async({pathname,method,data})=>{
  const headers={'X-Dtab-Client':'newtab-v1'}
  if(data!==undefined)headers['Content-Type']='application/json'
  if(method!=='GET'){const session=await(await fetch('/dtab/auth/session',{credentials:'same-origin'})).json();headers['X-Dtab-CSRF']=session.data.csrfToken}
  const response=await fetch(pathname,{method,headers,credentials:'same-origin',redirect:'error',...(data===undefined?{}:{body:JSON.stringify(data)})})
  return {status:response.status,body:await response.json()}
 },{pathname,method,data})
}
try{
 const inspected=JSON.parse(await docker(['inspect',fixture.container]))[0]
 assert.equal(inspected.Config.Labels.project,'ddlitab-cloud-isolated-check')
 assert.ok(inspected.Mounts.some(item=>item.Name===fixture.volume))
 assert.equal(inspected.State.Running,false,'FIXTURE_MUST_BE_STOPPED_BEFORE_TEST')
 assert.equal(inspected.HostConfig.PortBindings['5432/tcp'][0].HostIp,'127.0.0.1')
 await docker(['start',fixture.container]);startedContainer=true
 const running=JSON.parse(await docker(['inspect',fixture.container]))[0],binding=running.NetworkSettings.Ports['5432/tcp'][0]
 assert.equal(binding.HostIp,'127.0.0.1')
 const pgPort=Number(binding.HostPort);assert.ok(pgPort>0&&pgPort!==18149)
 const options={host:'127.0.0.1',port:pgPort,user:'postgres',password:fixture.password,database:fixture.database,
  ssl:{ca:fixture.ca,rejectUnauthorized:true,checkServerIdentity:(_name,certificate)=>verifyDatabaseIdentity('127.0.0.1',certificate)},max:1,connectionTimeoutMillis:5000}
 control=new Pool(options)
 for(let attempt=0;;attempt++){try{await control.query('SELECT 1');break}catch(error){if(attempt>=20)throw Error('FIXTURE_START_FAILED');await new Promise(resolve=>setTimeout(resolve,500))}}
 progress('fresh database migration and fixture seeding')
 await control.query('CREATE ROLE "'+ownerRole+'" NOLOGIN')
 await createFixtureLogin(control, runtimeRole, runtimePassword)
 await control.query('CREATE DATABASE "'+database+'" OWNER "'+ownerRole+'"')
 admin=new Pool({...options,database})
 assert.equal((await admin.query('SELECT current_database() AS name')).rows[0].name,database)
 const migration=await migrateDatabase({pool:admin,database,ownerRole,runtimeRole})
 assert.deepEqual(migration.applied,[2,3,4,5,6,7,8,9,10])
 const first=await bootstrapFirstAdministrator({pool:admin,database,ownerRole,...adminAccount})
 const ordinaryId=randomUUID()
 await admin.query('INSERT INTO aitab_lite.members(id,username,password_hash,nickname) VALUES($1,$2,$3,$2)',[ordinaryId,ordinaryAccount.username,await bcrypt.hash(ordinaryAccount.password,12)])
 await admin.query("INSERT INTO aitab_lite.public_websites(id,name,url,category,categories,description,sort_order,published) VALUES($1,'Browser fixture website',$2,'others',ARRAY['others'],'Isolated browser fixture',1,true)",[randomUUID(),origin+'/'])
 await admin.query("INSERT INTO aitab_lite.public_wallpapers(id,name,raw,thumb,categories,published,latest_rank,hot_rank,first_published_at) VALUES($1,'Browser fixture wallpaper',$2,$2,ARRAY['nature'],true,1,1,clock_timestamp())",[randomBytes(12).toString('hex'),origin+'/videoposter.webp'])
 const widgetId=randomBytes(12).toString('hex')
 await admin.query("INSERT INTO aitab_lite.public_widgets(id,original,name,categories,sort_order,published,recommended) VALUES($1,$2::jsonb,'Browser fixture widget','{}',1,true,true)",[widgetId,JSON.stringify({_id:widgetId,name:'Browser fixture widget',type:'app'})])
 const basics={name:'DDLI Browser Fixture',icon:'',description:'Isolated candidate acceptance',helpUrl:'',contactUrl:''}
 await admin.query('UPDATE aitab_lite.site_settings SET site_basics=$1::jsonb WHERE singleton',[JSON.stringify(basics)])
 env={DDLI_LITE_MODE:'api',DDLI_LITE_ORIGIN:origin,DDLI_LITE_DATABASE_URL:fixtureDatabaseUrl(runtimeRole,runtimePassword,pgPort,database),
  DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex'),DDLI_LITE_DB_CA:fixture.ca,DDLI_SERVICE_KEY:randomBytes(32).toString('hex'),DDLI_API_ORIGIN:apiOrigin,
  DDLI_ICON_DIRECTORY:path.join(apiRoot,'itab-icons')}
 secrets.push(env.DDLI_SERVICE_KEY,env.DDLI_LITE_CSRF_SECRET)
 await writeFile(path.join(state,'accounts-and-environment.json'),JSON.stringify({env,admin:adminAccount,ordinary:ordinaryAccount,database,ownerRole,runtimeRole},null,2)+'\n',{mode:0o600,flag:'wx'})
 service=await startDeployment({env,defaults:path.join(apiRoot,'webos/itab-probe/native-defaults.json'),serverFactory:options=>startApiServer({...options,port:0}),logger:event=>runtimeLogs.push(event)})
 assert.notEqual(service.port,18149)
 const tls=(await admin.query("SELECT (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl,current_setting('server_version_num')::int AS version")).rows[0]
 assert.equal(tls.ssl,true);assert.equal(Math.floor(tls.version/10000),18)
 const previousFetch=globalThis.fetch
 try{globalThis.fetch=apiWire;maker=(await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/generated/entry.mjs')).href)).onRequest}finally{globalThis.fetch=previousFetch}
 passed('unchanged candidate entry and API startup with verified TLS PostgreSQL 18',{database,seededPublicRecords:3})
 progress('Chromium administrator login')
 browser=await chromium.launch({headless:true,channel:'chrome'})
 report.browser={channel:'installed Chrome, fresh temporary profile',version:browser.version(),playwright:requireBrowser('playwright/package.json').version}
 const context=await routed(await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block'}))
 const page=await context.newPage();activePage=page;page.setDefaultTimeout(20000)
 await page.goto(origin+'/admin/',{waitUntil:'domcontentloaded'})
 await page.getByPlaceholder('管理员用户名').fill(adminAccount.username)
 await page.getByPlaceholder('密码',{exact:true}).fill(adminAccount.password)
 await shot(page,'01-admin-login')
 await page.getByRole('button',{name:'login',exact:true}).click()
 await page.locator('tbody').getByText(adminAccount.username,{exact:true}).first().waitFor()
 const cookies=await context.cookies(origin+'/dtab/auth/session'),token=cookies.find(cookie=>cookie.name==='ddli_web_token')
 assert.ok(token?.httpOnly&&token.secure&&token.path==='/dtab'&&token.sameSite==='Strict');secrets.push(token.value)
 passed('administrator logs in through rendered login form and scoped HttpOnly Secure cookie')
 await shot(page,'02-admin-users')
 const beforeRefresh=report.requests.length
 await page.reload({waitUntil:'domcontentloaded'})
 await page.locator('tbody').getByText(adminAccount.username,{exact:true}).first().waitFor()
 assert.ok(report.requests.slice(beforeRefresh).some(item=>item.path==='/dtab/auth/session'&&item.status===200))
 passed('administrator session survives browser reload with server verification')
 const historyMode=Boolean(new URL(page.url()).hash)
 const adminUrl=route=>origin+'/admin/'+(historyMode?'#'+route:route.slice(1))
 // Initializing native documents is test setup via the real signed service.
 for(const kind of ['desktop','apps']){
  const read=await browserJson(page,'/dtab/'+kind);assert.equal(read.status,200)
  const saved=await browserJson(page,'/dtab/'+kind,'PUT',{expectedRevision:Number(read.body.data.revision),[kind]:read.body.data[kind]});assert.equal(saved.status,200)
 }
 const adminPages=[
  {route:'/users',path:'/dtab/admin/users',text:ordinaryAccount.username},
  {route:'/settings',path:'/dtab/admin/settings',input:'#site-name',value:basics.name},
  {route:'/default-desktop',path:'/dtab/admin/settings',text:'默认桌面'},
  {route:'/websites',path:'/dtab/admin/websites',text:'Browser fixture website'},
  {route:'/wallpapers',path:'/dtab/admin/wallpapers',text:'Browser fixture wallpaper'},
  {route:'/apps',path:'/dtab/admin/apps',text:'Browser fixture widget'},
  {route:'/backups',path:'/dtab/admin/capabilities',text:'当前环境尚未启用备份归档查看。'}
 ]
 for(const item of adminPages){
  progress('admin page '+item.route)
  const before=report.requests.length
  const loaded=page.waitForResponse(response=>new URL(response.url()).pathname===item.path&&response.status()===200)
  if(page.url()===adminUrl(item.route))await page.reload({waitUntil:'domcontentloaded'})
  else await page.goto(adminUrl(item.route),{waitUntil:'domcontentloaded'})
  await loaded
  if(item.input){await page.locator(item.input).waitFor();assert.equal(await page.locator(item.input).inputValue(),item.value)}
  else await page.getByText(item.text,{exact:true}).first().waitFor()
  assert.ok(report.requests.slice(before).some(request=>request.path===item.path&&request.status===200),item.route+' did not load its real API')
  if(item.route==='/backups')assert.equal(report.requests.slice(before).some(request=>request.path==='/dtab/admin/backups'),false)
  await shot(page,'admin-'+item.route.slice(1))
  passed('rendered administrator page '+item.route,{api:item.path,status:200})
 }
 const catalogs={}
 for(const route of ['/website/list','/wallpaper/list','/widget/list','/wallpaper/main-category']){
  const result=await browserJson(page,route);assert.equal(result.status,200)
  if(route==='/website/list')assert.ok(JSON.stringify(result.body).includes('Browser fixture website'))
  if(route==='/wallpaper/list')assert.ok(JSON.stringify(result.body).includes('Browser fixture wallpaper'))
  if(route==='/widget/list')assert.ok(JSON.stringify(result.body).includes('Browser fixture widget'))
  catalogs[route]={status:result.status}
 }
 passed('browser public catalog requests return this isolated database data',{catalogs})
 progress('ordinary-user administrative rejection')
 const ordinaryContext=await routed(await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block'}))
 const ordinaryPage=await ordinaryContext.newPage();activePage=ordinaryPage;ordinaryPage.setDefaultTimeout(20000)
 await ordinaryPage.goto(origin+'/admin/',{waitUntil:'domcontentloaded'})
 await ordinaryPage.getByPlaceholder('管理员用户名').fill(ordinaryAccount.username)
 await ordinaryPage.getByPlaceholder('密码',{exact:true}).fill(ordinaryAccount.password)
 const ordinaryBefore=report.requests.length
 const rejected=ordinaryPage.waitForResponse(response=>new URL(response.url()).pathname==='/dtab/admin/users'&&response.status()===403)
 await ordinaryPage.getByRole('button',{name:'login',exact:true}).click()
 await rejected
 await ordinaryPage.getByPlaceholder('管理员用户名').waitFor()
 await ordinaryPage.waitForFunction(()=>!document.querySelector('button[aria-label="login"]')?.disabled)
 assert.ok(ordinaryPage.url().includes('/auth/login'))
 if(!(await ordinaryPage.locator('body').innerText()).includes('没有管理权限'))report.findings.push({severity:'usability',finding:'Ordinary user stays on the login form after a real administrative 403; no visible authorization error message was present at this point.'})
 assert.ok(report.requests.slice(ordinaryBefore).some(item=>item.path==='/dtab/auth/login'&&item.status===200))
 assert.ok(report.requests.slice(ordinaryBefore).some(item=>item.path==='/dtab/admin/users'&&item.status===403))
 assert.equal(await ordinaryPage.locator('tbody').count(),0)
 await shot(ordinaryPage,'ordinary-admin-denied')
 passed('ordinary credentials authenticate but administrative UI and API reject access',{login:200,adminUsers:403})
 const loggedOut=await browserJson(ordinaryPage,'/dtab/auth/logout','POST',{});assert.equal(loggedOut.status,200)
 assert.equal((await browserJson(ordinaryPage,'/dtab/auth/session')).status,401)
 await ordinaryContext.close()
 passed('ordinary-user session revoked through real service')
 progress('candidate native frontend and history UI')
 activePage=page
 await page.goto(origin+'/',{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>document.querySelector('#app')?.children.length>0&&!document.body.innerText.includes('页面加载未完成'))
 await page.waitForFunction(()=>document.title==='DDLI Browser Fixture')
 await shot(page,'native-frontend')
 snapshots.push({stage:'native frontend',...(await observe(page))})
 passed('native candidate frontend boots with API site settings')
 const intro=page.getByRole('dialog',{name:'Monica 悬浮头像',exact:true})
 if(await intro.count()){await intro.locator('div.absolute.top-3.right-3.cursor-pointer').click();await intro.waitFor({state:'hidden'})}
 await page.locator('#app-main').click({button:'right',position:{x:700,y:10}})
 await page.locator('.d-contextmenu:visible, .v-contextmenu:visible').getByText('设置',{exact:true}).last().click()
 await page.getByText('备份与恢复',{exact:true}).waitFor()
 snapshots.push({stage:'native settings',...(await observe(page))})
 await shot(page,'native-settings')
 await page.getByText('备份与恢复',{exact:true}).first().click()
 await page.getByText('恢复历史数据',{exact:true}).click()
 await page.getByText('历史备份节点列表',{exact:true}).waitFor()
 const historyDialog=page.getByRole('dialog').filter({has:page.getByText('历史备份节点列表',{exact:true})})
 const historyBefore=report.requests.length
 await historyDialog.getByText('保存桌面、便签和待办',{exact:true}).click()
 await page.getByText('从此节点恢复',{exact:false}).first().waitFor()
 assert.ok(report.requests.slice(historyBefore).some(item=>item.path==='/dtab/history/create'&&item.status===200))
 const historyRows=(await admin.query('SELECT id,label FROM aitab_lite.history_snapshots WHERE owner_id=$1',[first.memberId])).rows
 assert.ok(historyRows.length>=1)
 await shot(page,'native-history-created')
 passed('native history UI creates an actual PostgreSQL recovery point',{storedPoints:historyRows.length})
 progress('administrator logout')
 await page.goto(adminUrl('/users'),{waitUntil:'domcontentloaded'})
 await page.locator('tbody').getByText(adminAccount.username,{exact:true}).first().waitFor()
 await page.locator('button[aria-haspopup="menu"]').filter({hasText:adminAccount.username.slice(-2)}).click()
 snapshots.push({stage:'admin user menu',...(await observe(page))})
 await page.getByRole('menuitem',{name:/退出/}).click()
 const modal=page.getByRole('dialog');await modal.waitFor()
 const logoutResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/dtab/auth/logout')
 await modal.locator('button').filter({hasText:/确\s*[认定]/}).click()
 assert.equal((await logoutResponse).status(),200)
 await page.getByPlaceholder('管理员用户名').waitFor()
 assert.equal((await browserJson(page,'/dtab/auth/session')).status,401)
 await shot(page,'administrator-logged-out')
 passed('administrator logs out through UI and server session is revoked')
 assert.deepEqual(await readFile(path.join(makersRoot,'assembly-manifest.json')),manifestBytes)
 assert.deepEqual(await readFile(path.join(apiRoot,'assembly-manifest.json')),apiManifestBytes)
 report.passed=true
}catch(error){
 report.failure={stage,name:error.name,message:safe(error.message)}
 if(activePage){snapshots.push({stage:'failure',...(await observe(activePage).catch(()=>({})))});await shot(activePage,'failure').catch(()=>{})}
 console.error(JSON.stringify(report.failure));process.exitCode=1
}finally{
 if(browser)await browser.close().catch(()=>{})
 if(service)await service.close().catch(()=>{})
 if(admin)await admin.end().catch(()=>{})
 if(control)await control.end().catch(()=>{})
 if(startedContainer){
  await docker(['stop','-t','15',fixture.container]).catch(()=>{})
  const stopped=JSON.parse(await docker(['inspect',fixture.container]))[0]
  report.fixture.stoppedAfterTest=!stopped.State.Running
  if(!report.fixture.stoppedAfterTest){report.passed=false;process.exitCode=1}
 }
 report.blockedExternalOrigins=[...blocked]
 report.runtimeLogEntries=runtimeLogs.length
 report.finishedAt=new Date().toISOString()
 await writeFile(path.join(output,'ui-observations.json'),safe(JSON.stringify(snapshots,null,2),1000000).replace(/\r\n/g,'\n')+'\n')
 await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,report:path.relative(root,path.join(output,'report.json')),fixtureStopped:report.fixture.stoppedAfterTest}))
}
