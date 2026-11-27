// One release-specific, read-only public verification. Run only after Makers reports success.
// Reuses the installed Chrome / Playwright setup in test-cloud-browser.mjs and the
// native-browser.mjs isolation policy: a fresh owned profile, normal certificate checks.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';

const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const ORIGIN='https://web.ddli.cn';
const CANDIDATE=path.join(ROOT,'artifacts/cloud-existing-makers-moviefix-20261104-web');
const MANIFEST_SHA='f803f21b024a9ce69420b6d24a96caffc4feb9ecb4172419eca71c9e896b0b83';
const browserOnly=process.argv.slice(2).includes('--browser-only');
assert.deepEqual(process.argv.slice(2),browserOnly?['--published','--browser-only']:['--published'],'Run only after publication, with --published [--browser-only]');
assert.equal(process.platform,'win32','Use the already verified Windows Chrome installation');
assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED,'0','TLS verification must remain enabled');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
assert.equal(digest(await fs.readFile(path.join(CANDIDATE,'assembly-manifest.json'))),MANIFEST_SHA,'Frozen candidate changed');
const stamp=new Date().toISOString().replace(/[-:.]/g,'');
const output=path.join(ROOT,'artifacts','production-frontend-20261104-'+stamp);
await fs.mkdir(output,{recursive:false});
const report={startedAt:new Date().toISOString(),origin:ORIGIN,mode:browserOnly?'browser-only':'full',candidateManifestSHA256:MANIFEST_SHA,
 readOnly:true,productionAccountLogins:false,credentialsPrintedOrPersisted:false,
 fullResponseBodiesPersisted:false,tlsVerificationDisabled:false,passed:false,
 checks:[],http:[],browser:{responses:[],blocked:[],assetFailures:[],pageErrors:[],screenshots:[]}};
let browser,activePage,browserStage='not started';
const safeMessage=value=>String(value||'').replace(/https?:\/\/[^\s"'<>]+/g,value=>{try{const u=new URL(value);return u.origin+u.pathname;}catch{return '[URL]';}}).slice(0,5000);
const ensure=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
async function check(name,fn){
 try{await fn();report.checks.push({name,passed:true});console.log(JSON.stringify({check:name,passed:true}));}
 catch(error){
  report.checks.push({name,passed:false,code:error.safeCode||'CHECK_FAILED',errorType:error.name,
   ...(activePage?{stage:browserStage}:{}),message:safeMessage(error.message)});
  if(activePage){try{
   report.browser.failureDOM=await activePage.evaluate(()=>{
    const visible=e=>Boolean(e.getClientRects().length)&&getComputedStyle(e).visibility!=='hidden';
    const avatar=document.querySelector('.app-sidebar-avatar'),rect=avatar?.getBoundingClientRect(),hit=rect?document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2):null;
    return {path:location.pathname,title:document.title,dialogs:[...document.querySelectorAll('[role="dialog"]')].filter(visible).map(e=>({label:e.getAttribute('aria-label'),text:e.innerText.slice(0,600),buttons:[...e.querySelectorAll('button')].map(b=>({text:b.innerText,ariaLabel:b.getAttribute('aria-label')}))})),
     avatar:{exists:Boolean(avatar),visible:Boolean(avatar&&visible(avatar)),covered:Boolean(hit&&avatar&&!avatar.contains(hit)),hit:hit?{tag:hit.tagName,class:hit.getAttribute('class'),role:hit.getAttribute('role')}:null}};
   });
   await activePage.screenshot({path:path.join(output,'failure.png'),fullPage:false});report.browser.screenshots.push('failure.png');
  }catch{}}
 }
}
async function get(target){
 ensure(target.startsWith('/')&&!target.startsWith('//')&&!target.includes('#'),'INVALID_PATH');
 const began=Date.now();
 return new Promise((resolve,reject)=>{
  const q=https.request(new URL(target,ORIGIN),{method:'GET',rejectUnauthorized:true,checkServerIdentity,signal:AbortSignal.timeout(12000),
   headers:{origin:ORIGIN,'x-dtab-client':'newtab-v1','accept-encoding':'identity','cache-control':'no-cache'}},r=>{
   let length=0;const chunks=[];
   const tls={authorized:r.socket.authorized,protocol:r.socket.getProtocol(),hostnameVerifiedBy:'node:tls.checkServerIdentity'};
   r.on('data',chunk=>{length+=chunk.length;if(length>2*1024*1024)q.destroy(Object.assign(Error('BODY_LIMIT'),{safeCode:'BODY_LIMIT'}));else chunks.push(chunk);});
   r.on('error',reject);r.on('end',()=>{
    const bytes=Buffer.concat(chunks),entry={path:new URL(target,ORIGIN).pathname,method:'GET',status:r.statusCode,
     bytes:bytes.length,contentType:String(r.headers['content-type']||'').split(';')[0],nosniff:String(r.headers['x-content-type-options']||''),tls,
     setCookiePresent:Boolean(r.headers['set-cookie']),durationMs:Date.now()-began};
    report.http.push(entry);resolve({entry,bytes});
   });
  });
  q.on('error',reject);q.setTimeout(12000,()=>q.destroy(Object.assign(Error('REQUEST_TIMEOUT'),{safeCode:'REQUEST_TIMEOUT'})));q.end();
 });
}
async function json(target,status=200){
 const {entry,bytes}=await get(target);
 ensure(entry.tls.authorized===true,'TLS_UNAUTHORIZED');ensure(entry.status===status,'HTTP_STATUS');
 ensure(entry.contentType==='application/json','JSON_CONTENT_TYPE');
 let body;try{body=JSON.parse(bytes);}catch{ensure(false,'JSON_PARSE');}
 entry.code=body.code;ensure(body.code===status,'JSON_CODE');ensure(entry.setCookiePresent===false,'UNEXPECTED_SESSION_COOKIE');
 return {entry,body};
}
try{
 if(browserOnly){
  // The final candidate preserves these verified original bootstrap module bytes.
  await Promise.all(['/ddli.cn/start/newtab.mjs','/ddli.cn/startup.mjs'].map(url=>check('published module MIME '+url,async()=>{
   const expected=await fs.readFile(path.join(CANDIDATE,'public'+url)),{entry,bytes}=await get(url);
   entry.sha256=digest(bytes);entry.matchesCandidate=entry.sha256===digest(expected);
   ensure(entry.status===200&&entry.tls.authorized===true,'MODULE_HTTP');
   ensure(/^(?:text|application)\/javascript$/i.test(entry.contentType),'MODULE_JAVASCRIPT_MIME');
   ensure(entry.nosniff.toLowerCase()==='nosniff','MODULE_NOSNIFF');
   ensure(entry.matchesCandidate,'MODULE_CANDIDATE_MISMATCH');
  })));
 }else{
 const assets=[
  ['/','public/index.html'],['/newtab.html','public/newtab.html'],
  ['/ddli.cn/start/newtab.mjs','public/ddli.cn/start/newtab.mjs'],
  ['/admin/','public/admin/index.html'],['/admin/js/store-C8SlJ0cl.js','public/admin/js/store-C8SlJ0cl.js'],
  ['/itab-assets/4ea735c1cb6c2f6a1793365a80b5bd38.jpg','public/itab-assets/4ea735c1cb6c2f6a1793365a80b5bd38.jpg']
 ];
 await Promise.all(assets.map(([url,file])=>check('published asset '+url,async()=>{
  const expected=await fs.readFile(path.join(CANDIDATE,file)),{entry,bytes}=await get(url);
  entry.sha256=digest(bytes);entry.matchesCandidate=entry.sha256===digest(expected);
  ensure(entry.status===200&&entry.tls.authorized===true,'ASSET_HTTP');
  ensure(entry.matchesCandidate,'ASSET_CANDIDATE_MISMATCH');
  if(url.endsWith('.jpg'))ensure(entry.contentType.startsWith('image/'),'ICON_CONTENT_TYPE');
 })));
 await check('guest template and three native projections',async()=>{
  const paths=['/catalog/desktop-template','/aitab/defaultNavConfig','/aitab/defaultBaseConfig','/aitab/defaultUnionConfig'];
  const results=await Promise.all(paths.map(p=>json(p)));
  const template=results[0].body;
  ensure(/^[0-9]+$/.test(template.templateVersion)&&/^[a-f0-9]{64}$/.test(template.data?.contentHash),'TEMPLATE_METADATA');
  for(let i=0;i<results.length;i++){
   results[i].entry.templateVersion=results[i].body.templateVersion;
   ensure(results[i].body.templateVersion===template.templateVersion,'TEMPLATE_VERSION');
   if(i)ensure(isDeepStrictEqual(results[i].body.data,template.data[['navConfig','baseConfig','unionConfig'][i-1]]),'TEMPLATE_PROJECTION');
  }
 });
 await Promise.all([['/website/list?page=1&size=1',4420],['/wallpaper/list?page=1&size=1',1328],['/widget/list?page=1&size=1',25]]
  .map(([route,total])=>check('published catalog '+route.split('?')[0],async()=>{
   const {entry,body}=await json(route);entry.count=body.count??body.total??body.data?.count??body.data?.total;
   entry.items=Array.isArray(body.data)?body.data.length:Array.isArray(body.data?.list)?body.data.list.length:null;
   ensure(entry.count===total,'CATALOG_COUNT');
  })));
 await Promise.all(['/dtab/auth/session','/dtab/desktop','/dtab/apps','/dtab/admin/capabilities','/dtab/admin/users']
  .map(route=>check('unsigned browser request forwarded and protected '+route,async()=>{await json(route,401);})));
 await Promise.all(['/dtab/notes/sync','/dtab/history/list'].map(route=>check('new route read-only method gate '+route,async()=>{
  const {entry}=await get(route);ensure(entry.status===405&&entry.tls.authorized===true,'METHOD_GATE');
 })));
 }

 await check('fresh browser homepage, login dialog and admin guard',async()=>{
  const requireBrowser=createRequire(path.join(ROOT,'source/admin/package.json'));
  const {chromium}=requireBrowser('playwright');
  browser=await chromium.launch({channel:'chrome',headless:true});
  report.browser.channel='installed Chrome, fresh temporary profile';
  report.browser.version=browser.version();report.browser.playwright=requireBrowser('playwright/package.json').version;
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block',ignoreHTTPSErrors:false});
  const deliberatelyBlocked=new WeakSet();
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),method=req.method();
   // This one GET is a verified public read; keep all other statistic paths blocked.
   const publicUserHmRead=url.pathname==='/stat/userHm'&&method==='GET';
   const tracking=url.origin===ORIGIN&&((/^\/stat\//.test(url.pathname)&&!publicUserHmRead)||['/wallpaper/use','/wallpaper/video/use','/tg/app/add'].includes(url.pathname));
   if(!['GET','HEAD'].includes(method)||tracking){
    if(report.browser.blocked.length<100)report.browser.blocked.push({sameOrigin:url.origin===ORIGIN,path:url.origin===ORIGIN?url.pathname:'external',method,reason:tracking?'tracking':'non-read-method'});
    deliberatelyBlocked.add(req);
    await route.abort('blockedbyclient');
   }else await route.continue();
  });
  context.on('response',response=>{
   const u=new URL(response.url());if(u.origin!==ORIGIN)return;
   const req=response.request(),item={path:u.pathname,method:req.method(),status:response.status(),type:req.resourceType()};
   if(report.browser.responses.length<1200)report.browser.responses.push(item);
   if(item.status>=400&&['document','script','stylesheet','image','font'].includes(item.type))report.browser.assetFailures.push(item);
  });
  context.on('requestfailed',req=>{
   if(deliberatelyBlocked.has(req))return;
   const u=new URL(req.url());if(u.origin===ORIGIN&&['document','script','stylesheet','image','font'].includes(req.resourceType()))
    report.browser.assetFailures.push({path:u.pathname,method:req.method(),status:null,type:req.resourceType()});
  });
  const page=await context.newPage();activePage=page;page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(30000);
  page.on('pageerror',error=>report.browser.pageErrors.push({name:error.name,stage:browserStage,message:safeMessage(error.message)}));
  browserStage='home navigation';
  await page.goto(ORIGIN+'/',{waitUntil:'domcontentloaded'});
  browserStage='native home render';
  await page.waitForFunction(()=>document.querySelector('#app-main')?.getClientRects().length>0&&document.querySelector('#app')?.children.length>0&&!document.body.innerText.includes('页面加载未完成'));
  report.browser.homeRendered=true;report.browser.homeTitle=await page.title();
  // A new context receives this original guide after asynchronous IndexedDB/runtime checks.
  // Wait for the real visible heading and close its observed UI control before the avatar.
  browserStage='first-visit global-search guide';
  const intro=page.getByRole('dialog').filter({hasText:'新增全局快捷搜索'});
  await intro.waitFor({state:'visible',timeout:10000});
  report.browser.firstVisitGuide={heading:'新增全局快捷搜索',observed:true};
  await intro.locator('div.absolute.top-3.right-3.cursor-pointer').click();
  await intro.waitFor({state:'hidden'});
  report.browser.firstVisitGuide.closedByVisibleControl=true;
  browserStage='home avatar readiness';
  await page.locator('.app-sidebar-avatar').waitFor({state:'visible'});
  await page.screenshot({path:path.join(output,'01-home.png'),fullPage:false});report.browser.screenshots.push('01-home.png');
  browserStage='home avatar click';
  await page.locator('.app-sidebar-avatar').click();
  browserStage='home username field';
  await page.getByPlaceholder('请输入用户名',{exact:true}).waitFor({state:'visible'});
  browserStage='home password field';
  await page.getByPlaceholder('请输入密码',{exact:true}).waitFor({state:'visible'});
  report.browser.homeLoginFormVisible=true;
  await page.screenshot({path:path.join(output,'02-login-dialog.png'),fullPage:false});report.browser.screenshots.push('02-login-dialog.png');
  browserStage='admin navigation';
  await page.goto(ORIGIN+'/admin/',{waitUntil:'domcontentloaded'});
  browserStage='admin login form';
  await page.getByPlaceholder('管理员用户名',{exact:true}).waitFor({state:'visible'});
  await page.getByPlaceholder('密码',{exact:true}).waitFor({state:'visible'});
  await page.getByRole('button',{name:'login',exact:true}).waitFor({state:'visible'});
  const hashMode=Boolean(new URL(page.url()).hash);
  browserStage='admin protected route';
  await page.goto(ORIGIN+(hashMode?'/admin/#/users':'/admin/users'),{waitUntil:'domcontentloaded'});
  await page.getByPlaceholder('管理员用户名',{exact:true}).waitFor({state:'visible'});
  await page.waitForURL(url=>(url.hash||url.pathname).includes('/auth/login'));
  ensure(await page.locator('tbody').count()===0,'ADMIN_DATA_VISIBLE');
  report.browser.adminLoginFormVisible=true;report.browser.adminProtectedRouteReturnedToLogin=true;report.browser.adminRouter=hashMode?'hash':'history';
  await page.screenshot({path:path.join(output,'03-admin-login.png'),fullPage:false});report.browser.screenshots.push('03-admin-login.png');
  ensure(report.browser.assetFailures.length===0,'BROWSER_ASSET_FAILURE');
  ensure(report.browser.pageErrors.length===0,'BROWSER_PAGE_EXCEPTION');
  report.browser.completedStage=browserStage='complete';
 });
}catch(error){
 report.failure={code:error.safeCode||'RUN_FAILED',errorType:error.name};
}finally{
 if(browser){try{await browser.close();report.browser.closed=true;}catch{report.browser.closed=false;}}
 report.finishedAt=new Date().toISOString();
 report.passed=!report.failure&&report.checks.length===(browserOnly?3:18)&&report.checks.every(item=>item.passed)&&report.browser.closed===true;
 report.httpStatusCounts={};for(const item of report.http)report.httpStatusCounts[item.status]=(report.httpStatusCounts[item.status]||0)+1;
 report.scopeLimit='Guest GET-only publication check. No production login, registration, admin action, note/history mutation or authenticated browser operation.';
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,passedChecks:report.checks.filter(item=>item.passed).length,httpRequests:report.http.length,statusCounts:report.httpStatusCounts,output,failedChecks:report.checks.filter(item=>!item.passed)}));
 if(!report.passed)process.exitCode=1;
}
