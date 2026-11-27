// Disposable Chromium profiles and intercepted account API; no real account writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const require=createRequire(path.resolve('source/admin/package.json')),{chromium}=require('playwright');
const appRequire=createRequire(path.resolve('source/apps/lightread/package.json')),{zipSync,unzipSync,strToU8,strFromU8}=appRequire('fflate'),{parse,stringify}=appRequire('yaml');
const origin='http://127.0.0.1:18139',out=path.resolve('artifacts/reading-component-'+Date.now());await fs.mkdir(out);
const report={startedAt:new Date().toISOString(),passed:false,checks:[],pageErrors:[],externalAttempts:[],serverWrites:0};
let browser,stage='start';const contexts=[];
const pass=(name,details)=>{report.checks.push({name,passed:true,details});console.log(JSON.stringify({passed:true,check:name}));};
const ready=p=>p.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('library')?.loaded,null,{timeout:20000});
const modelBooks=p=>p.evaluate(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('library').books.map(({id,title,format,noSync,storageLocation,progress})=>({id,title,format,noSync,storageLocation,progress})));
async function makeContext(options={}){
 const c=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:1000},serviceWorkers:'block',...options});contexts.push(c);
 const state={user:null,books:[],writes:[]};
 await c.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(!['http:','https:'].includes(u.protocol))return route.continue();
  if(u.origin!==origin){report.externalAttempts.push(u.host+u.pathname);return route.abort();}
  if(u.pathname==='/dtab/auth/session')return route.fulfill({status:state.user?200:401,contentType:'application/json',body:JSON.stringify(state.user?{code:200,data:{authenticated:true,user:{userId:state.user,username:state.user},csrfToken:'fixture-csrf'}}:{code:401})});
  if(u.pathname.startsWith('/dtab/reader/books')){
   if(req.method()==='GET')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({code:200,data:{books:state.books}})});
   state.writes.push({path:u.pathname,method:req.method()});
   if(req.method()==='POST'){
    const form=await new Request(origin+u.pathname,{method:'POST',headers:{'content-type':req.headers()['content-type']},body:req.postDataBuffer()}).formData();
    const row={id:randomUUID(),title:form.get('title'),author:form.get('author')||'',format:'txt',size:form.get('file').size,createdAt:new Date().toISOString(),progress:{}};state.books.push(row);
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({code:200,data:{book:row,duplicate:false}})});
   }
   const id=u.pathname.split('/')[4],row=state.books.find(x=>x.id===id);
   if(row&&req.method()==='PUT'){row.progress.lightread={...row.progress.lightread,...req.postDataJSON()};return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({code:200,data:{book:row}})});}
   return route.fulfill({status:404,contentType:'application/json',body:'{"code":404}'});
  }
  if(!['GET','HEAD'].includes(req.method())){report.serverWrites++;return route.abort();}
  return route.continue();
 });
 return {context:c,state};
}
function watch(p){p.on('pageerror',e=>report.pageErrors.push(e.message));}
async function settings(p){await p.goto(origin+'/lightread/#/settings',{waitUntil:'domcontentloaded'});await p.locator('.settings').waitFor();await ready(p);}
async function library(p){await p.goto(origin+'/lightread/#/library',{waitUntil:'domcontentloaded'});await ready(p);}
async function restore(p,bytes,target){
 await settings(p);await p.locator('.toast.success').filter({hasText:/导入|恢复/}).first().waitFor({state:'hidden',timeout:10000});await p.getByRole('button',{name:'导入藏书包',exact:true}).click();
 if(target){const choose=p.waitForEvent('filechooser');await p.getByRole('button',{name:target==='account'?'当前账号书架':'本机书架',exact:true}).click();await (await choose).setFiles({name:'fixture.okf.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});}
 else await p.locator('input[accept=".okf.zip,.lightread,.zip"]').setInputFiles({name:'fixture.okf.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
 await p.locator('.toast.success').filter({hasText:/导入|恢复/}).first().waitFor({timeout:20000});
 await library(p);return modelBooks(p);
}
try{
 browser=await chromium.launch({channel:'chrome',headless:true});const {context:c,state}=await makeContext();const p=await c.newPage();watch(p);
 stage='identity';await library(p);assert.equal(await p.title(),'阅读');assert.equal(await p.locator('.logo-text').innerText(),'阅读');
 const manifest=await(await c.request.get(origin+'/lightread/manifest.webmanifest')).json();assert.equal(manifest.name,'阅读');assert.equal(manifest.short_name,'阅读');assert.equal(manifest.scope,'/lightread/');pass('Reading name is consistent in the app, document and PWA');
 stage='settings';await settings(p);const text=await p.locator('.settings').innerText();assert.ok(!text.includes('WebDAV'));assert.ok(!text.includes('同时同步密码与密钥'));assert.ok(!text.includes('内置试用通道'));assert.ok(!text.includes('下载轻阅'));assert.equal(await p.getByRole('button',{name:'检查更新',exact:true}).count(),0);assert.ok(text.includes('DDLI'));assert.ok(text.includes('当前浏览器'));await p.screenshot({path:path.join(out,'desktop-settings.png'),fullPage:true});pass('Settings expose DDLI identity and accurate storage without duplicate sync or installer controls');
 stage='private source';await library(p);await p.locator('input[type=file][multiple]').first().setInputFiles({name:'阅读私密验收.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 私密\n\n原创验收文本。'.repeat(30))});await p.locator('.book-card').first().waitFor();await p.locator('.book-card .meta-more').first().click();await p.locator('.book-card .action.private').first().click();await p.waitForFunction(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('library').books[0]?.noSync===true);
 await settings(p);const downloading=p.waitForEvent('download');await p.getByRole('button',{name:'导出藏书包',exact:true}).click();const download=await downloading,archive=path.join(out,'private.okf.zip');await download.saveAs(archive);const entries=unzipSync(new Uint8Array(await fs.readFile(archive)));const bookPath=Object.keys(entries).find(k=>/^books\/[^/]+\.md$/.test(k)&&!k.endsWith('index.md'));const concept=strFromU8(entries[bookPath]),end=concept.indexOf('\n---\n',4),fm=parse(concept.slice(4,end));assert.equal(fm.no_sync,true);const manifestDoc=JSON.parse(strFromU8(entries['manifest.json']));assert.equal(manifestDoc.books[0].noSync,true);pass('Export preserves private flags in both OKF and legacy compatibility metadata');
 stage='private restore';state.user='fixture-A';await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForFunction(()=>localStorage.getItem('ddli-lightread-scope-v1')==='fixture-A');await ready(p);
 let rows=await restore(p,zipSync(entries), 'account');assert.equal(rows.length,1);assert.equal(rows[0].noSync,true);assert.equal(rows[0].storageLocation,'local');assert.equal(state.writes.length,0);pass('Private OKF remains local even when account restore is explicitly selected');
 const legacy=Object.fromEntries(Object.entries(entries).filter(([k])=>!k.endsWith('.md')));state.user='fixture-B';await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForFunction(()=>localStorage.getItem('ddli-lightread-scope-v1')==='fixture-B');await ready(p);rows=await restore(p,zipSync(legacy),'account');assert.equal(rows[0].noSync,true);assert.equal(state.writes.length,0);pass('Legacy JSON archive preserves private flags without account upload');
 stage='explicit destination';fm.no_sync=false;fm.title='阅读普通验收';entries[bookPath]=strToU8('---\n'+stringify(fm)+'---\n'+concept.slice(end+5));const normal=zipSync(entries);
 rows=await restore(p,normal,'local');assert.equal(state.writes.length,0);assert.ok(rows.some(b=>b.title==='阅读普通验收'&&b.storageLocation==='local'&&!b.noSync),JSON.stringify(rows));pass('Ordinary backup restores locally without falsely becoming private');
 rows=await restore(p,normal,'account');assert.equal(state.writes.filter(w=>w.method==='POST').length,1);assert.ok(rows.some(b=>b.title==='阅读普通验收'&&b.storageLocation==='account'));pass('Only an explicit account destination uploads an ordinary EPUB/TXT');
 await p.locator('.book-card').filter({hasText:'账号'}).first().locator('.meta-more').click();assert.equal(await p.locator('.book-card').filter({hasText:'账号'}).first().locator('.action.private').count(),0);pass('Account books do not expose an unsupported private conversion action');
 stage='local format';const before=state.writes.length;await p.locator('input[type=file][multiple]').first().setInputFiles({name:'本机格式验收.md',mimeType:'text/markdown',buffer:Buffer.from('# 本机格式验收\n\n普通 Markdown 内容。')});await p.locator('.book-card').filter({hasText:'本机格式验收'}).waitFor();rows=await modelBooks(p);assert.ok(rows.some(b=>b.format==='md'&&b.storageLocation==='local'&&!b.noSync));assert.equal(state.writes.length,before);pass('A locally stored format is not mislabeled as private');
 stage='private conversion';const localCard=p.locator('.book-card').filter({hasText:'本机格式验收'}).first();await localCard.locator('.meta-more').click();await localCard.locator('.action.private').click();await p.waitForFunction(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('library').books.some(b=>b.format==='md'&&b.noSync));await localCard.locator('.meta-more').click();await localCard.locator('.action.convert').click();await p.waitForFunction(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('library').books.some(b=>b.title==='本机格式验收'&&b.format==='epub'),null,{timeout:20000});rows=await modelBooks(p);assert.ok(rows.some(b=>b.title==='本机格式验收'&&b.format==='epub'&&b.noSync&&b.storageLocation==='local'));assert.equal(state.writes.length,before);pass('Converting a private local book to EPUB preserves its privacy and storage destination');
 stage='unsupported format restore';const mdManifest=structuredClone(manifestDoc);mdManifest.books[0].title='重复恢复本机格式';mdManifest.books[0].fileName='repeat.md';mdManifest.books[0].format='md';mdManifest.books[0].noSync=false;const mdArchive=zipSync({...legacy,'manifest.json':strToU8(JSON.stringify(mdManifest))});rows=await restore(p,mdArchive,'account');rows=await restore(p,mdArchive,'account');assert.equal(rows.filter(b=>b.title==='重复恢复本机格式').length,1);assert.equal(state.writes.length,before);pass('Repeated account-target restore of a local-only format is idempotent and never uploads');
 stage='scoped preferences';await p.evaluate(()=>{const s=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('settings');s.aiProvider='custom';s.aiBaseUrl='https://fixture.invalid/v1';s.aiApiKey='fixture-B-not-a-secret';s.aiModel='fixture';});await p.waitForFunction(()=>localStorage.getItem('ddli-reading-connections-v1:fixture-B')?.includes('fixture-B-not-a-secret'));
 state.user='fixture-C';await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForFunction(()=>localStorage.getItem('ddli-lightread-scope-v1')==='fixture-C');await ready(p);const isolated=await p.evaluate(()=>({key:document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('settings').aiApiKey,shared:JSON.parse(localStorage.getItem('lightread-settings')||'{}').aiApiKey}));assert.equal(isolated.key,'');assert.equal(isolated.shared,undefined);pass('Switching identities does not reuse another account connection settings');
 stage='mobile';const {context:mobile}=await makeContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const m=await mobile.newPage();watch(m);await settings(m);const mt=await m.locator('.settings').innerText();assert.ok(!mt.includes('登录轻阅账号'));assert.ok(mt.includes('DDLI'));assert.equal(await m.locator('iframe.ddli-lightread-frame').count(),0);const dimensions=await m.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));assert.ok(dimensions.sw<=dimensions.w+1);await m.screenshot({path:path.join(out,'mobile-settings.png'),fullPage:true});pass('Phone PWA retains original responsive layout with DDLI account wording');
 assert.deepEqual(report.externalAttempts,[]);assert.deepEqual(report.pageErrors,[]);assert.equal(report.serverWrites,0);pass('No automatic upstream update, community or trial requests and no page errors');report.passed=true;
}catch(error){report.failure={stage,message:error.message,stack:error.stack?.slice(0,1200)};process.exitCode=1;}
finally{for(const c of contexts)await c.close();if(browser)await browser.close();report.finishedAt=new Date().toISOString();report.output=path.relative(process.cwd(),out);await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));}
