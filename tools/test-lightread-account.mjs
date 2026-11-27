// Real browser/API tests. Only nonce-tagged test books are created and removed.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(path.resolve('source/admin/package.json')),{chromium}=require('playwright');
const appRequire=createRequire(path.resolve('source/apps/lightread/package.json')),{unzipSync,zipSync,strToU8}=appRequire('fflate');
const origin='http://127.0.0.1:18139',stamp=Date.now(),tag='LR-'+stamp;
const out=path.resolve('artifacts/lightread-account-'+stamp);await fs.mkdir(out);
const accounts=JSON.parse(await fs.readFile('runtime/reader-preview/accounts.json','utf8')).accounts;
const report={at:new Date().toISOString(),passed:false,checks:[],errors:[],cleanup:false};
const pass=(name,detail)=>{report.checks.push({name,passed:true,detail});console.log(JSON.stringify({passed:true,check:name}));};
const hashes=new Set(),contexts=[];let browser,ctx,page,stage='start';
const sha=b=>createHash('sha256').update(b).digest('hex');
const login=async(c,name)=>{const a=accounts.find(a=>a.username===name);assert.ok(a);const r=await c.request.post(origin+'/dtab/auth/login',{headers:{Origin:origin,'X-Dtab-Client':'newtab-v1'},data:{username:a.username,password:a.password}});assert.equal(r.status(),200);return (await r.json()).data;};
const list=async c=>{const r=await c.request.get(origin+'/dtab/reader/books');assert.equal(r.status(),200);return (await r.json()).data.books;};
const writeHeaders=s=>({Origin:origin,'X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':s.csrfToken});
const watch=p=>p.on('pageerror',e=>report.errors.push({message:e.message,stack:e.stack?.slice(0,900)}));
const ready=async p=>{await p.locator('input[type=file][multiple]').first().waitFor({state:'attached',timeout:20000});await p.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('library')?.loaded,null,{timeout:20000});};
const rendered=p=>p.waitForFunction(()=>document.querySelector('foliate-view')?.renderer?.getContents?.().some(c=>(c.doc?.body?.textContent?.length||0)>30),null,{timeout:25000});
const reveal=async p=>{if(await p.locator('header.bar.top.hidden').count())await p.locator('.bar-peek.top').hover();};
const chapter=async(p,name)=>{await reveal(p);await p.locator('button[title="目录"]').click();await p.locator('.toc-item').filter({hasText:name}).first().click();await p.waitForFunction(label=>document.querySelector('.book-title .chapter')?.textContent.includes(label),name,{timeout:12000});};
const poll=async fn=>{for(let i=0;i<40;i++){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,200));}throw Error('CONDITION_TIMEOUT');};
const makeContext=async options=>{const c=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:1000},...options});contexts.push(c);return c;};
try{
 browser=await chromium.launch({channel:'chrome',headless:true});ctx=await makeContext();page=await ctx.newPage();watch(page);
 stage='guest';await page.goto(origin+'/lightread/',{waitUntil:'domcontentloaded'});await ready(page);
 await page.locator('input[type=file][multiple]').first().setInputFiles({name:tag+'-guest.txt',mimeType:'text/plain',buffer:Buffer.from('第一章 游客\n\n'+('游客自己的内容，不上传到账号。\n'.repeat(50)))});
 await page.locator('.book-card').filter({hasText:tag+'-guest'}).waitFor();assert.equal((await ctx.request.get(origin+'/dtab/auth/session')).status(),401);pass('guest books remain local without login');
 stage='sign in';const auth=await login(ctx,'reader_demo');await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForFunction(scope=>localStorage.getItem('ddli-lightread-scope-v1')===scope,auth.user.userId,{timeout:20000});await ready(page);
 assert.equal(await page.locator('.book-card').filter({hasText:tag+'-guest'}).count(),0);pass('sign-in switches to account library without merging guest books');
 stage='TXT cloud import';const text=Array.from({length:4},(_,i)=>`第${['一','二','三','四'][i]}章 ${tag}\n\n`+('原创测试正文：云书架读取、翻页和保存。\n\n'.repeat(70))).join('\n\n');const bytes=Buffer.from(text);hashes.add(sha(bytes));
 await page.locator('input[type=file][multiple]').first().setInputFiles({name:tag+'.txt',mimeType:'text/plain',buffer:bytes});
 const item=await poll(async()=> (await list(ctx)).find(b=>b.sha256===sha(bytes)));await page.locator('.book-card').filter({hasText:tag}).first().waitFor();
 const legacy={location:'37',percentage:.1,chapter:'旧阅读位置',fontSize:19,theme:'light'};assert.equal((await ctx.request.put(origin+'/dtab/reader/books/'+item.id+'/progress',{headers:writeHeaders(auth),data:legacy})).status(),200);
 await page.locator('.book-card').filter({hasText:tag}).first().click();await rendered(page);await chapter(page,'第三章');
 const saved=await poll(async()=>{const row=(await list(ctx)).find(b=>b.id===item.id);return row?.progress?.lightread?.progress>.35&&row.progress.lightread.location?row:null;});
 assert.equal(saved.progress.location,legacy.location);assert.equal(saved.progress.percentage,legacy.percentage);pass('LightRead saves real TXT CFI/fraction without replacing legacy progress');
 stage='new browser';const second=await makeContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await login(second,'reader_demo');const p2=await second.newPage();watch(p2);await p2.goto(origin+'/lightread/#/read/'+item.id,{waitUntil:'domcontentloaded'});await rendered(p2);
 await p2.waitForFunction(()=>document.querySelector('#app')?.__vue_app__?.config.globalProperties.$pinia._s.get('library')?.books.some(b=>location.hash.endsWith(b.id)),null,{timeout:15000});
 await p2.waitForFunction(()=>document.querySelector('.book-title .chapter')?.textContent.includes('第三章'),null,{timeout:15000});
 const current=await p2.evaluate(()=>document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('library').books.find(b=>location.hash.endsWith(b.id))?.progress);
 assert.ok(current>.35);pass('fresh mobile browser reads account file and resumes cloud progress');await p2.screenshot({path:path.join(out,'mobile-account.png')});await p2.close();
 stage='account settings';await page.goto(origin+'/lightread/#/settings',{waitUntil:'domcontentloaded'});await page.locator('.account .id-email').filter({hasText:'reader_demo'}).waitFor({timeout:20000});assert.equal(await page.locator('#account-email').count(),0);pass('original account card uses DDLI identity instead of a second sign-in');await page.screenshot({path:path.join(out,'account-settings.png')});
 stage='immediate native close';await page.goto(origin+'/',{waitUntil:'domcontentloaded'});await page.locator('.notes-icon').first().waitFor();
 const guide=page.getByRole('dialog').filter({hasText:'新增全局快捷搜索'});if(await guide.count())await guide.locator('div.absolute.top-3.right-3.cursor-pointer').click();
 await page.evaluate(async()=>{const {a3}=await import('/chunks/stocksCache-Bg9B71aN.js');a3.setDialogApp({component:'reader',type:'component',name:'阅读'});});
 const frameElement=page.locator('iframe.ddli-lightread-frame');await frameElement.waitFor();const frame=await(await frameElement.elementHandle()).contentFrame();await rendered(frame);await chapter(frame,'第四章');
 await page.locator('.d-dialog [title="关闭"]').last().click();await frameElement.waitFor({state:'detached',timeout:12000});
 const closed=await poll(async()=>{const row=(await list(ctx)).find(b=>b.id===item.id);return row?.progress?.lightread?.progress>.65?row:null;});assert.ok(closed);pass('closing native dialog immediately flushes the newest reading position');
 const card=page.locator('#app-main .ddli-reader-card').first();if(await card.count()){await page.evaluate(()=>window.dispatchEvent(new Event('ddli-lightread-updated')));await poll(async()=> (await card.innerText()).includes(tag));pass('desktop card reads current account latest title and progress');}
 stage='EPUB import';await page.goto(origin+'/lightread/#/library',{waitUntil:'domcontentloaded'});await ready(page);
 const zip=unzipSync(new Uint8Array(await fs.readFile('artifacts/native-reader-independent-fixtures-20261106/reader-original.epub')));for(const key of Object.keys(zip))if(key.endsWith('.opf'))zip[key]=strToU8(new TextDecoder().decode(zip[key]).replace(/(<dc:title[^>]*>)[\s\S]*?(<\/dc:title>)/,'$1'+tag+'-EPUB$2'));zip['ddli-test.txt']=strToU8(tag);const epub=Buffer.from(zipSync(zip));hashes.add(sha(epub));
 await page.locator('input[type=file][multiple]').first().setInputFiles({name:tag+'.epub',mimeType:'application/epub+zip',buffer:epub});await page.locator('.book-card').filter({hasText:tag+'-EPUB'}).waitFor({timeout:25000});await page.locator('.book-card').filter({hasText:tag+'-EPUB'}).click();await rendered(page);pass('EPUB imports into account and renders using original LightRead');
 stage='other account';const other=await makeContext();const otherAuth=await login(other,'reader_other');const p3=await other.newPage();watch(p3);await p3.goto(origin+'/lightread/#/library',{waitUntil:'domcontentloaded'});await ready(p3);assert.equal(await p3.locator('.book-card').filter({hasText:tag}).count(),0);
 assert.equal((await other.request.get(origin+'/dtab/reader/books/'+item.id+'/file')).status(),404);assert.equal((await other.request.put(origin+'/dtab/reader/books/'+item.id+'/lightread',{headers:writeHeaders(otherAuth),data:{progress:.5}})).status(),404);pass('another account cannot list, read or update these books');
 stage='logout';const session=(await(await ctx.request.get(origin+'/dtab/auth/session')).json()).data;await ctx.request.post(origin+'/dtab/auth/logout',{headers:writeHeaders(session),data:{}});await page.goto(origin+'/lightread/#/library',{waitUntil:'domcontentloaded'});await ready(page);
 await page.locator('.book-card').filter({hasText:tag+'-guest'}).waitFor();assert.equal(await page.locator('.book-card').filter({hasText:tag+'-EPUB'}).count(),0);pass('logout restores guest library and hides former account books');
 stage='guest offline';await page.locator('.book-card').filter({hasText:tag+'-guest'}).click();await rendered(page);await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:20000});await ctx.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await rendered(page);await ctx.setOffline(false);pass('guest PWA remains readable after an offline reload');
 assert.deepEqual(report.errors,[]);report.passed=true;
}catch(error){report.failure={stage,message:error.message,stack:error.stack?.slice(0,800)};process.exitCode=1;if(page)await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});}
finally{
 for(const c of contexts)for(const p of c.pages())await p.close().catch(()=>{});
 if(ctx)try{await ctx.setOffline(false);const auth=await login(ctx,'reader_demo');for(const b of await list(ctx))if(hashes.has(b.sha256))assert.equal((await ctx.request.delete(origin+'/dtab/reader/books/'+b.id,{headers:writeHeaders(auth)})).status(),200);report.cleanup=true;}catch(e){report.cleanupError=e.message;report.passed=false;process.exitCode=1;}
 for(const c of contexts){try{const r=await c.request.get(origin+'/dtab/auth/session');if(r.ok())await c.request.post(origin+'/dtab/auth/logout',{headers:writeHeaders((await r.json()).data),data:{}});}catch{}await c.close();}
 if(browser)await browser.close();report.completedAt=new Date().toISOString();await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,report:path.relative(process.cwd(),path.join(out,'report.json'))}));
}
