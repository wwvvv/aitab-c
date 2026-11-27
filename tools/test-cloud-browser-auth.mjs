// Focused login/authorization/logout verification against an existing test-owned
// database. Does not create databases or roles and never reads history2331.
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
assert.ok(args.length===8||args.length===9)
assert.deepEqual([args[0],args[2],args[4],args[6]],['--fixture','--state','--makers','--api'])
const requireFeedback=args[8]==='--require-feedback';if(args.length===9)assert.equal(requireFeedback,true)
const fixtureFile=path.resolve(root,args[1]),stateFile=path.resolve(root,args[3]),makersRoot=path.resolve(root,args[5]),apiRoot=path.resolve(root,args[7])
assert.equal(fixtureFile,path.join(root,'runtime/cloud-check-20261104043334-775560/fixture.json'))
assert.ok(stateFile.startsWith(path.join(root,'runtime','cloud-browser-'))&&stateFile.endsWith(path.sep+'accounts-and-environment.json'))
for(const directory of [makersRoot,apiRoot])assert.ok(directory.startsWith(path.join(root,'artifacts')+path.sep))
const fixture=JSON.parse(await readFile(fixtureFile,'utf8')),saved=JSON.parse(await readFile(stateFile,'utf8'))
assert.equal(fixture.container,'ddlitab-cloud-check-20261104043334-775560');assert.equal(fixture.volume,fixture.container+'-data')
assert.match(saved.database,/^ddli_lite_browser_[a-f0-9]{10}$/)
const suffix=saved.database.slice('ddli_lite_browser_'.length),adminAccount=saved.admin,ordinaryAccount=saved.ordinary
assert.equal(saved.runtimeRole,'ddli_browser_runtime_'+suffix);assert.equal(saved.ownerRole,'ddli_browser_owner_'+suffix)
assert.equal(adminAccount.username,'admin_'+suffix);assert.equal(ordinaryAccount.username,'member_'+suffix)
const env={...saved.env},databaseUrl=new URL(env.DDLI_LITE_DATABASE_URL)
assert.equal(databaseUrl.hostname,'127.0.0.1');assert.equal(databaseUrl.pathname,'/'+saved.database);assert.equal(databaseUrl.username,saved.runtimeRole)
const manifestBytes=await readFile(path.join(makersRoot,'assembly-manifest.json')),manifest=JSON.parse(manifestBytes)
const origin=manifest.origin,apiOrigin=env.DDLI_API_ORIGIN
assert.equal(origin,'https://preview.ddli.test');assert.equal(env.DDLI_LITE_ORIGIN,origin)
const apiManifestBytes=await readFile(path.join(apiRoot,'assembly-manifest.json'))
const requireBrowser=createRequire(path.join(root,'source/admin/package.json')),{chromium}=requireBrowser('playwright')
const {startDeployment}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/scripts/serve-vps-api.mjs')).href)
const {startApiServer}=await import(pathToFileURL(path.join(apiRoot,'webos/ddli-lite/src/api-server.mjs')).href)
const {transportMethods}=await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/src/cloud-routes.mjs')).href)
const execute=promisify(execFile),docker=async argv=>(await execute('docker',argv,{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024})).stdout
const output=path.join(root,'artifacts','cloud-browser-auth-'+new Date().toISOString().replace(/\D/g,'')+'-'+randomBytes(3).toString('hex'))
await mkdir(output)
const report={startedAt:new Date().toISOString(),passed:false,scope:'Focused actual browser checks; local HTTPS routing to unchanged candidates and existing isolated TLS PostgreSQL fixture',
 requireFeedback,publicTlsVerified:false,edgeOneVerified:false,cloudDeployed:false,existingBusinessDataTouched:false,noDatabaseOrRoleCreation:true,
 database:saved.database,reusedTestState:path.relative(root,path.dirname(stateFile)),
 candidates:{makers:path.relative(root,makersRoot),api:path.relative(root,apiRoot),makersManifestSHA256:createHash('sha256').update(manifestBytes).digest('hex'),apiManifestSHA256:createHash('sha256').update(apiManifestBytes).digest('hex')},
 checks:[],findings:[],screenshots:[],requests:[],pageErrors:[],blockedExternalOrigins:[]}
const secrets=[decodeURIComponent(databaseUrl.password),adminAccount.password,ordinaryAccount.password,env.DDLI_SERVICE_KEY,env.DDLI_LITE_CSRF_SECRET]
const safe=(value,limit=2000)=>{let text=String(value);for(const secret of secrets)if(secret)text=text.split(secret).join('[redacted]');return text.slice(0,limit)}
const pass=(name,evidence={})=>{report.checks.push({name,passed:true,...evidence});console.log(JSON.stringify({check:name,passed:true}))}
const snapshots=[],blocked=new Set()
let started=false,service,browser,maker,activePage,stage='fixture'
async function shot(page,name){await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});report.screenshots.push(name+'.png')}
async function observe(page){return page.evaluate(()=>({url:location.pathname+location.hash,text:document.body.innerText.slice(0,10000),buttons:[...document.querySelectorAll('button,[role="button"]')].map(node=>({text:node.textContent.trim(),ariaLabel:node.getAttribute('aria-label'),haspopup:node.getAttribute('aria-haspopup')}))}))}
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
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block'})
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
async function login(page,account){
 await page.goto(origin+'/admin/',{waitUntil:'domcontentloaded'})
 await page.getByPlaceholder('管理员用户名').fill(account.username)
 await page.getByPlaceholder('密码',{exact:true}).fill(account.password)
 await page.getByRole('button',{name:'login',exact:true}).click()
}
async function sessionStatus(page){return page.evaluate(async()=>{const r=await fetch('/dtab/auth/session',{credentials:'same-origin'});return r.status})}
try{
 const before=JSON.parse(await docker(['inspect',fixture.container]))[0]
 assert.equal(before.Config.Labels.project,'ddlitab-cloud-isolated-check');assert.ok(before.Mounts.some(m=>m.Name===fixture.volume));assert.equal(before.State.Running,false)
 assert.equal(before.HostConfig.PortBindings['5432/tcp'][0].HostIp,'127.0.0.1')
 started=true;await docker(['start',fixture.container])
 const running=JSON.parse(await docker(['inspect',fixture.container]))[0],binding=running.NetworkSettings.Ports['5432/tcp'][0]
 assert.equal(binding.HostIp,'127.0.0.1')
 databaseUrl.port=binding.HostPort;env.DDLI_LITE_DATABASE_URL=databaseUrl.href;env.DDLI_ICON_DIRECTORY=path.join(apiRoot,'itab-icons')
 service=await startDeployment({env,defaults:path.join(apiRoot,'webos/itab-probe/native-defaults.json'),serverFactory:options=>startApiServer({...options,port:0})})
 assert.notEqual(service.port,18149)
 const previous=globalThis.fetch
 try{globalThis.fetch=wire;maker=(await import(pathToFileURL(path.join(makersRoot,'webos/ddli-lite/generated/entry.mjs')).href)).onRequest}finally{globalThis.fetch=previous}
 browser=await chromium.launch({channel:'chrome',headless:true});report.browser={version:browser.version(),playwright:requireBrowser('playwright/package.json').version,freshProfile:true}
 stage='administrator login and logout'
 const adminContext=await context(),page=await adminContext.newPage();activePage=page;page.setDefaultTimeout(15000)
 await login(page,adminAccount)
 await page.locator('tbody').getByText(adminAccount.username,{exact:true}).first().waitFor()
 assert.equal(await sessionStatus(page),200)
 await shot(page,'admin-login')
 pass('normal administrator login still succeeds')
 const refreshStart=report.requests.length
 await page.reload({waitUntil:'domcontentloaded'})
 await page.locator('tbody').getByText(adminAccount.username,{exact:true}).first().waitFor()
 assert.ok(report.requests.slice(refreshStart).some(item=>item.path==='/dtab/auth/session'&&item.status===200))
 await shot(page,'admin-session-refreshed')
 pass('administrator session is verified and restored after browser refresh')
 await page.locator('button[aria-haspopup="menu"]').filter({hasText:adminAccount.username.slice(-2)}).click()
 snapshots.push({stage:'administrator menu',...(await observe(page))})
 await page.getByRole('menuitem',{name:/退出/}).click()
 const modal=page.getByRole('dialog');await modal.waitFor()
 snapshots.push({stage:'logout confirmation',...(await observe(page))})
 const logoutResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/dtab/auth/logout')
 await modal.locator('button').filter({hasText:/确\s*[认定]/}).click()
 assert.equal((await logoutResponse).status(),200)
 await page.getByPlaceholder('管理员用户名').waitFor()
 assert.equal(await sessionStatus(page),401)
 assert.equal((await adminContext.cookies(origin+'/dtab/auth/session')).some(cookie=>cookie.name==='ddli_web_token'),false)
 await shot(page,'admin-ui-logout')
 pass('avatar menu and confirmation revoke the server session and clear the cookie',{logout:200,sessionAfterLogout:401})
 await adminContext.close()
 stage='ordinary-user authorization feedback'
 const ordinaryContext=await context(),ordinary=await ordinaryContext.newPage();activePage=ordinary;ordinary.setDefaultTimeout(15000)
 const rejected=ordinary.waitForResponse(response=>new URL(response.url()).pathname==='/dtab/admin/users'&&response.status()===403)
 await login(ordinary,ordinaryAccount);await rejected
 await ordinary.getByPlaceholder('管理员用户名').waitFor()
 await ordinary.waitForFunction(()=>!document.querySelector('button[aria-label="login"]')?.disabled)
 assert.ok(ordinary.url().includes('/auth/login'));assert.equal(await ordinary.locator('tbody').count(),0)
 if(requireFeedback){
  await ordinary.getByText('登录失败',{exact:true}).waitFor()
  await ordinary.getByText('没有管理权限或请求校验失败',{exact:true}).waitFor()
  pass('ordinary-user 403 produces visible login-failure and authorization feedback')
 }else report.findings.push({name:'ordinaryAuthorizationFeedback',visible:(await ordinary.locator('body').innerText()).includes('没有管理权限')})
 await shot(ordinary,'ordinary-403-feedback')
 snapshots.push({stage:'ordinary denial',...(await observe(ordinary))})
 pass('ordinary user remains on the login page without administrative data',{adminUsers:403})
 const logoutStatus=await ordinary.evaluate(async()=>{
  const session=await(await fetch('/dtab/auth/session',{credentials:'same-origin'})).json()
  const response=await fetch('/dtab/auth/logout',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-dtab-client':'newtab-v1','x-dtab-csrf':session.data.csrfToken},body:'{}'})
  return response.status
 })
 assert.equal(logoutStatus,200);assert.equal(await sessionStatus(ordinary),401)
 pass('ordinary test session revoked after rejection')
 assert.deepEqual(await readFile(path.join(makersRoot,'assembly-manifest.json')),manifestBytes)
 assert.deepEqual(await readFile(path.join(apiRoot,'assembly-manifest.json')),apiManifestBytes)
 report.passed=true
}catch(error){report.failure={stage,name:error.name,message:safe(error.message)};console.error(JSON.stringify(report.failure));process.exitCode=1;if(activePage){snapshots.push({stage:'failure',...(await observe(activePage).catch(()=>({})))});await shot(activePage,'failure').catch(()=>{})}}
finally{
 if(browser)await browser.close().catch(()=>{})
 if(service)await service.close().catch(()=>{})
 if(started){await docker(['stop','-t','15',fixture.container]).catch(()=>{});report.fixtureStopped=!JSON.parse(await docker(['inspect',fixture.container]))[0].State.Running;if(!report.fixtureStopped){report.passed=false;process.exitCode=1}}
 report.blockedExternalOrigins=[...blocked];report.finishedAt=new Date().toISOString()
 await writeFile(path.join(output,'ui-observations.json'),safe(JSON.stringify(snapshots,null,2),1000000)+'\n')
 await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,report:path.relative(root,path.join(output,'report.json')),fixtureStopped:report.fixtureStopped}))
}
