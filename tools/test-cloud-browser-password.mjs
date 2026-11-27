// Focused real password UI check. Reuses test-cloud-browser-auth.mjs local
// Makers -> startDeployment -> isolated TLS PostgreSQL routing; no API mocks.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,stat,realpath} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {randomBytes,createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import http from 'node:http'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const root=fileURLToPath(new URL('..',import.meta.url)),args=process.argv.slice(2)
assert.equal(args.length,6,'EXPLICIT_TEST_STATE_AND_CANDIDATES_REQUIRED')
assert.deepEqual([args[0],args[2],args[4]],['--state','--makers','--api'])
const stateFile=path.resolve(root,args[1]),makersRoot=path.resolve(root,args[3]),apiRoot=path.resolve(root,args[5])
assert.equal(stateFile,path.join(root,'runtime/cloud-check-20261104043334-775560/self-password-ui-20261104124940515.private.json'))
assert.equal(makersRoot,path.join(root,'artifacts/remaining-makers-20261104-web'))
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
assert.equal(sha(manifestBytes),'c083a360cbdf7e68cf0c7415418bcc87a5f8b49ef232f5a87ea5e31818838f74')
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
const output=path.join(root,'artifacts','cloud-browser-password-'+new Date().toISOString().replace(/\D/g,'')+'-'+randomBytes(3).toString('hex'))
await mkdir(output)
const currentPassword=saved.admin.password,newPassword=randomBytes(24).toString('base64url'),wrongPassword=randomBytes(24).toString('base64url')
const secrets=[currentPassword,newPassword,wrongPassword,saved.ordinary?.password,decodeURIComponent(databaseUrl.password),fixture.password,env.DDLI_SERVICE_KEY,env.DDLI_LITE_CSRF_SECRET].filter(Boolean)
const safe=(value,limit=2000)=>{let text=String(value);for(const secret of secrets)text=text.split(secret).join('[redacted]');return text.slice(0,limit)}
const report={startedAt:new Date().toISOString(),passed:false,scope:'Real Chromium UI with unchanged local Makers/API candidates and existing isolated TLS PostgreSQL fixture; no API response mocks',
 publicTlsVerified:false,edgeOneVerified:false,cloudDeployed:false,productionRequestsSent:false,productionPasswordChanged:false,
 noDatabaseOrRoleCreation:true,noPoolInjection:true,database:saved.database,
 candidates:{makers:path.relative(root,makersRoot),api:path.relative(root,apiRoot),makersManifestSHA256:sha(manifestBytes),apiManifestSHA256:sha(apiManifestBytes)},
 checks:[],requests:[],pageErrors:[],screenshots:[],cleanup:[],blockedExternalOrigins:[]}
const blocked=new Set(),contexts=[]
let stage='fixture guards',started=false,service,browser,maker,activePage,passwordChanged=false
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
async function login(page,password){
 await page.goto(origin+'/admin/',{waitUntil:'domcontentloaded'})
 await page.getByPlaceholder('管理员用户名',{exact:true}).fill(saved.admin.username)
 await page.getByPlaceholder('密码',{exact:true}).fill(password)
 await page.getByRole('button',{name:'login',exact:true}).click()
 await page.locator('tbody').getByText(saved.admin.username,{exact:true}).first().waitFor({state:'visible'})
}
async function sessionStatus(page){return page.evaluate(async()=>{const r=await fetch('/dtab/auth/session',{credentials:'same-origin'});return r.status})}
async function passwordDialog(page){
 const menu=page.locator('button[aria-haspopup="menu"]')
 const imageButton=menu.filter({has:page.locator('img[alt="'+saved.admin.username+'"]')})
 const trigger=await imageButton.count()===1?imageButton:menu.filter({hasText:saved.admin.username.slice(-2)})
 assert.equal(await trigger.count(),1,'UNIQUE_REAL_AVATAR_TRIGGER_REQUIRED')
 await trigger.click()
 await page.getByRole('menuitem',{name:'修改密码',exact:true}).click()
 const dialog=page.getByRole('dialog').filter({has:page.locator('#self-current-password')})
 await dialog.waitFor({state:'visible'})
 return dialog
}
async function retained(page,current,next,confirm){return await page.locator('#self-current-password').inputValue()===current&&await page.locator('#self-new-password').inputValue()===next&&await page.locator('#self-confirm-password').inputValue()===confirm}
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
 browser=await chromium.launch({channel:'chrome',headless:true})
 report.browser={version:browser.version(),playwright:requireBrowser('playwright/package.json').version,freshProfile:true}
 progress('two real administrator sessions')
 const primaryContext=await context(),page=await primaryContext.newPage();activePage=page;page.setDefaultTimeout(20000)
 await login(page,currentPassword);assert.equal(await sessionStatus(page),200)
 const staleContext=await context(),stale=await staleContext.newPage();stale.setDefaultTimeout(20000)
 await login(stale,currentPassword);assert.equal(await sessionStatus(stale),200)
 pass('two isolated browser contexts authenticate the same test administrator')
 progress('existing avatar password dialog and confirmation validation')
 const dialog=await passwordDialog(page),submit=dialog.getByRole('button',{name:'修改密码',exact:true})
 const countBefore=report.requests.filter(x=>x.path==='/dtab/auth/password').length
 await page.locator('#self-current-password').fill(wrongPassword)
 await page.locator('#self-new-password').fill(newPassword)
 await page.locator('#self-confirm-password').fill(newPassword+'x')
 await submit.click()
 await dialog.getByText('两次输入的新密码不一致',{exact:true}).waitFor()
 assert.equal(report.requests.filter(x=>x.path==='/dtab/auth/password').length,countBefore)
 assert.ok(await retained(page,wrongPassword,newPassword,newPassword+'x'),'MISMATCH_MUST_KEEP_INPUTS')
 await shot(page,'01-confirmation-validation')
 pass('existing avatar menu opens three-field dialog and mismatched confirmation stays local')
 progress('incorrect current password preserves the form')
 await page.locator('#self-confirm-password').fill(newPassword)
 let response=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/auth/password'&&r.request().method()==='POST')
 await submit.click();assert.equal((await response).status(),400)
 await dialog.getByText('当前密码不正确，或新密码不符合要求',{exact:true}).waitFor()
 assert.ok(await retained(page,wrongPassword,newPassword,newPassword),'SERVER_ERROR_MUST_KEEP_INPUTS')
 assert.equal(await sessionStatus(page),200)
 await shot(page,'02-current-password-error')
 pass('real incorrect-current-password response is 400 with visible error and all fields preserved')
 progress('successful password change and local sign-out')
 await page.locator('#self-current-password').fill(currentPassword)
 const requestsBeforeSuccess=report.requests.length
 response=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/auth/password'&&r.request().method()==='POST')
 await submit.click();assert.equal((await response).status(),200)
 passwordChanged=true
 assert.ok(await readFile(stateFile,'utf8')===stateBytes,'TEST_STATE_CHANGED_CONCURRENTLY')
 saved.admin.password=newPassword
 await writeFile(stateFile,JSON.stringify(saved,null,2)+'\n',{mode:0o600})
 report.privateTestStateUpdated=true
 await page.getByPlaceholder('管理员用户名',{exact:true}).waitFor({state:'visible'})
 assert.equal(await page.locator('#self-current-password').count(),0)
 assert.equal(await sessionStatus(page),401)
 assert.equal((await primaryContext.cookies(origin+'/dtab/auth/session')).some(c=>c.name==='ddli_web_token'),false)
 assert.equal(report.requests.slice(requestsBeforeSuccess).filter(x=>x.path==='/dtab/auth/logout').length,0)
 await shot(page,'03-password-changed-login')
 pass('real change returns 200, clears the cookie and local authentication, and redirects without extra logout',{sessionAfterChange:401})
 progress('all previous administrator sessions invalid')
 assert.equal(await sessionStatus(stale),401)
 await stale.reload({waitUntil:'domcontentloaded'})
 await stale.getByPlaceholder('管理员用户名',{exact:true}).waitFor({state:'visible'})
 pass('second previously authenticated session receives 401 and its protected page returns to login')
 progress('new password login and cleared password fields')
 await login(page,newPassword);assert.equal(await sessionStatus(page),200)
 const reopened=await passwordDialog(page)
 assert.ok(await retained(page,'','',''),'PASSWORD_FIELDS_MUST_BE_EMPTY_AFTER_SUCCESS')
 await reopened.getByRole('button',{name:/取\s*消/,exact:true}).click()
 await shot(page,'04-new-password-login')
 pass('new password authenticates through the real login UI and reopened password form is empty')
 assert.equal(report.pageErrors.length,0,'UNEXPECTED_BROWSER_PAGE_ERRORS')
 assert.ok((await readFile(path.join(makersRoot,'assembly-manifest.json'))).equals(manifestBytes),'MAKERS_CANDIDATE_CHANGED')
 assert.ok((await readFile(path.join(apiRoot,'assembly-manifest.json'))).equals(apiManifestBytes),'API_CANDIDATE_CHANGED')
 report.passed=true
}catch(error){
 report.failure={stage,name:error.name,message:safe(error.message)}
 console.error(JSON.stringify(report.failure));process.exitCode=1
 if(activePage&&!activePage.isClosed())await shot(activePage,'failure').catch(()=>{})
}finally{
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
 if(browser){await browser.close().catch(()=>{});report.browserClosed=true}
 if(service){await service.close().catch(()=>{});report.localServiceClosed=true}
 if(started){await docker(['stop','-t','15',fixture.container]).catch(()=>{});report.fixtureStopped=!JSON.parse(await docker(['inspect',fixture.container]))[0].State.Running;if(!report.fixtureStopped){report.passed=false;process.exitCode=1}}
 report.passwordChangedOnlyInIsolatedFixture=passwordChanged
 report.blockedExternalOrigins=[...blocked];report.finishedAt=new Date().toISOString()
 await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,report:path.relative(root,path.join(output,'report.json')),fixtureStopped:report.fixtureStopped,privateTestStateUpdated:!!report.privateTestStateUpdated}))
}
