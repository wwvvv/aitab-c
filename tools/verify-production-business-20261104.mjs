// One production business check using a newly created, dedicated ordinary member.
// It changes only that member's content and one newly created website; cleanup
// disables the member and unpublishes the website. Existing users/settings stay unchanged.
import fs from 'node:fs/promises';
import path from 'node:path';
import https from 'node:https';
import {createRequire} from 'node:module';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url))),ORIGIN='https://web.ddli.cn';
assert.deepEqual(process.argv.slice(2),['--run']);assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED,'0');
const stamp=new Date().toISOString().replace(/[-:.]/g,''),suffix=randomBytes(3).toString('hex');
const output=path.join(ROOT,'artifacts','production-business-20261104-'+stamp);
const privateFile=path.join(ROOT,'runtime/frontend-release-20261104','business-check-'+stamp+'.private.json');
const account={username:'check_1104_'+suffix,password:randomBytes(32).toString('base64url')};
const secrets=[account.password];
const safe=(value,limit=1600)=>{let text=String(value??'');for(const secret of secrets)if(secret)text=text.split(secret).join('[redacted]');return text.slice(0,limit);};
const marker='DDLI验收'+suffix,noteId='release-note-'+suffix,todoId='release-todo-'+suffix,deviceId='release-check-'+suffix;
const website={name:marker,url:ORIGIN+'/',icon:'',categories:['others'],description:'本次上线连接验收，完成后下架',sortOrder:1000000,published:true};
const report={startedAt:new Date().toISOString(),passed:false,origin:ORIGIN,scope:'One newly created ordinary member and one new website; actual public API and native browser',
 existingUserPasswordOrContentChanged:false,globalSettingsWritten:false,secretsPersistedOutsidePrivateFile:false,checks:[],requests:[],cleanup:{}};
await fs.mkdir(output,{recursive:false});
await fs.writeFile(privateFile,JSON.stringify({createdAt:report.startedAt,account,phase:'prepared'},null,2)+'\n',{flag:'wx'});
let admin,member,memberId,websiteId,browser,page,stage='administrator login';
const ensure=(condition,code)=>{if(!condition)throw Object.assign(Error(code),{safeCode:code});};
const pass=(name,evidence={})=>{report.checks.push({name,passed:true,...evidence});console.log(JSON.stringify({check:name,passed:true}));};
const findIcon=value=>{if(!value||typeof value!=='object')return null;if(typeof value.name==='string'&&typeof value.url==='string')return value;for(const child of Object.values(value)){const result=findIcon(child);if(result)return result;}return null;};
async function savePrivate(phase){await fs.writeFile(privateFile,JSON.stringify({createdAt:report.startedAt,account,phase,memberId,websiteId},null,2)+'\n');}
async function call(route,method='GET',input,session){
 const body=input===undefined?undefined:Buffer.from(JSON.stringify(input));
 const headers={origin:ORIGIN,'x-dtab-client':'newtab-v1','accept-encoding':'identity','cache-control':'no-cache'};
 if(body){headers['content-type']='application/json';headers['content-length']=body.length;}
 if(session){headers.cookie=session.cookie;headers['x-dtab-csrf']=session.csrf;}
 return new Promise((resolve,reject)=>{
  const q=https.request(new URL(route,ORIGIN),{method,headers,rejectUnauthorized:true,signal:AbortSignal.timeout(15000)},r=>{
   const tls=r.socket.authorized,chunks=[];let size=0;r.on('data',b=>{size+=b.length;if(size>2000000)q.destroy(Error('RESPONSE_TOO_LARGE'));else chunks.push(b);});
   r.on('error',reject);r.on('end',()=>{
    report.requests.push({path:new URL(route,ORIGIN).pathname,method,status:r.statusCode,tlsAuthorized:tls});
    ensure(tls,'TLS_NOT_AUTHORIZED');let data;try{data=JSON.parse(Buffer.concat(chunks));}catch{return reject(Object.assign(Error('JSON_REQUIRED'),{safeCode:'JSON_REQUIRED'}));}
    resolve({status:r.statusCode,body:data,headers:r.headers});
   });
  });q.on('error',reject);q.end(body);
 });
}
async function json(route,method='GET',input,session,status=200){
 const response=await call(route,method,input,session);ensure(response.status===status,'HTTP_'+method+'_'+new URL(route,ORIGIN).pathname+'_'+response.status);return response.body;
}
async function login(credentials){
 secrets.push(credentials.password);
 const r=await call('/dtab/auth/login','POST',credentials);ensure(r.status===200,'LOGIN_FAILED');
 const cookie=r.headers['set-cookie']?.find(x=>x.startsWith('ddli_web_token='));ensure(cookie&&r.body.data?.csrfToken,'LOGIN_SESSION_MISSING');
 const session={cookie:cookie.split(';')[0],csrf:r.body.data.csrfToken};
 secrets.push(session.cookie,session.cookie.slice(session.cookie.indexOf('=')+1),session.csrf);return session;
}
try{
 const password=(await fs.readFile(path.join(ROOT,'runtime/frontend-release-20261104/first-admin.password'),'utf8')).replace(/\r?\n$/,'');
 admin=await login({username:'ddliadmin',password});
 const users=(await json('/dtab/admin/users','GET',undefined,admin)).data;
 ensure(!users.some(x=>x.username===account.username),'TEST_USERNAME_EXISTS');
 const settings=(await json('/dtab/admin/settings','GET',undefined,admin)).data;
 ensure(settings.registration_open===false,'REGISTRATION_STATE_CHANGED');
 stage='create dedicated ordinary member';
 memberId=(await json('/dtab/admin/users','POST',account,admin)).data.id;
 ensure(typeof memberId==='string','CREATED_MEMBER_ID_MISSING');await savePrivate('member-created');
 member=await login(account);
 await json('/dtab/admin/users','GET',undefined,member,403);
 pass('dedicated ordinary account and administrative rejection');

 stage='personal desktop and todo save';
 let desktop=(await json('/dtab/desktop','GET',undefined,member)).data;
 const personal=structuredClone(desktop.desktop),icon=findIcon(personal.navConfig);
 ensure(icon,'DEFAULT_ICON_MISSING');icon.name=marker;icon.iconText=marker;icon.url=ORIGIN+'/?check='+suffix;
 const savedDesktop=(await json('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:personal},member)).data;
 let apps=(await json('/dtab/apps','GET',undefined,member)).data;
 const ownApps=structuredClone(apps.apps);
 ownApps.todo.push({id:todoId,content:marker+'待办原值',folderId:'',done:false,ct:Date.now(),ut:Date.now(),color:'',expire:''});
 await json('/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:ownApps},member);
 desktop=(await json('/dtab/desktop','GET',undefined,member)).data;
 ensure(findIcon(desktop.desktop.navConfig)?.name===marker&&Number(desktop.revision)===Number(savedDesktop.revision),'DESKTOP_READBACK_FAILED');
 pass('personal desktop and todo persist through actual public API');

 stage='Notes V2 incremental synchronization';
 const note={deviceId,notes:[{action:'add',id:noteId,title:marker,content:marker+'便签原值',fixed:false,ct:Date.now(),clientSeq:1,version:0}]};
 const pushed=(await json('/dtab/notes/push','POST',note,member)).data;
 const noteVersion=pushed.results?.[0]?.version;ensure(Number.isSafeInteger(noteVersion),'NOTE_VERSION_MISSING');
 const synced=(await json('/dtab/notes/sync','POST',{since:0},member)).data;
 ensure(synced.updates.some(x=>x.id===noteId&&x.content===marker+'便签原值'),'NOTE_READBACK_FAILED');
 pass('Notes V2 increment and readback',{version:noteVersion});

 stage='history restore changes all three personal scopes';
 const snapshot=(await json('/dtab/history/create','POST',{requestId:randomUUID(),label:marker+'恢复点'},member)).data;
 desktop=(await json('/dtab/desktop','GET',undefined,member)).data;
 findIcon(desktop.desktop.navConfig).name=marker+'修改后';
 await json('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},member);
 apps=(await json('/dtab/apps','GET',undefined,member)).data;
 apps.apps.todo.find(x=>x.id===todoId).content=marker+'待办修改后';
 await json('/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:apps.apps},member);
 await json('/dtab/notes/push','POST',{deviceId,notes:[{action:'update',id:noteId,title:marker,content:marker+'便签修改后',fixed:false,clientSeq:2,version:noteVersion}]},member);
 const preview=(await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},member)).data;
 ensure(preview.summary.notes===1&&preview.summary.todos===1,'HISTORY_PREVIEW_SCOPE_MISMATCH');
 await json('/dtab/history/restore','POST',{requestId:randomUUID(),snapshotId:snapshot.snapshotId,scopes:['desktop','notes','todos'],expected:preview.expected},member);
 const restoredDesktop=(await json('/dtab/desktop','GET',undefined,member)).data;
 const restoredApps=(await json('/dtab/apps','GET',undefined,member)).data;
 const restoredNotes=(await json('/dtab/notes/sync','POST',{since:0},member)).data;
 ensure(findIcon(restoredDesktop.desktop.navConfig)?.name===marker,'DESKTOP_RESTORE_FAILED');
 ensure(restoredApps.apps.todo.some(x=>x.id===todoId&&x.content===marker+'待办原值'),'TODO_RESTORE_FAILED');
 ensure(restoredNotes.updates.some(x=>x.id===noteId&&x.content===marker+'便签原值'),'NOTES_RESTORE_FAILED');
 pass('history restores changed desktop, Notes V2 and todo content',{scopes:['desktop','notes','todos']});

 stage='administrator website save and public readback';
 const before=(await json('/website/list?size=1')).count;
 websiteId=(await json('/dtab/admin/websites','POST',website,admin)).data.id;await savePrivate('website-created');
 const publicRows=await json('/website/list?'+new URLSearchParams({name:marker,size:'5'}));
 ensure(publicRows.data.some(x=>x._id===websiteId&&x.name===marker),'PUBLISHED_WEBSITE_NOT_VISIBLE');
 await json('/dtab/admin/websites/'+websiteId,'PUT',{...website,published:false},admin);
 const hidden=await json('/website/list?'+new URLSearchParams({name:marker,size:'6'}));
 ensure(hidden.count===0,'UNPUBLISHED_WEBSITE_VISIBLE');
 ensure((await json('/website/list?size=2')).count===before,'PUBLIC_CATALOG_COUNT_NOT_RESTORED');
 report.cleanup.websiteUnpublished=true;
 pass('admin-created website appears publicly and disappears after unpublish',{publicCountRestored:before});

 stage='native browser login and persisted desktop';
 const require=createRequire(path.join(ROOT,'source/admin/package.json')),{chromium}=require('playwright');
 browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',serviceWorkers:'block',ignoreHTTPSErrors:false});
 page=await context.newPage();page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(30000);
 await page.goto(ORIGIN+'/',{waitUntil:'domcontentloaded'});
 const intro=page.getByRole('dialog').filter({hasText:'新增全局快捷搜索'});
 await intro.waitFor({state:'visible'});await intro.locator('div.absolute.top-3.right-3.cursor-pointer').click();await intro.waitFor({state:'hidden'});
 await page.locator('.app-sidebar-avatar').click();
 await page.getByPlaceholder('请输入用户名',{exact:true}).fill(account.username);
 await page.getByPlaceholder('请输入密码',{exact:true}).fill(account.password);
 const loggedIn=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/auth/login'&&r.status()===200);
 await page.getByRole('button',{name:'立即登录',exact:true}).click();await loggedIn;
 await page.getByPlaceholder('请输入用户名',{exact:true}).waitFor({state:'hidden'});
 await page.getByText(marker,{exact:true}).first().waitFor({state:'visible'});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.getByText(marker,{exact:true}).first().waitFor({state:'visible'});
 await page.screenshot({path:path.join(output,'01-personal-desktop.png')});
 pass('actual native login and reload show the restored personal desktop');

 stage='native history: open sidebar settings';
 await page.locator('#app-sidebar').hover();
 await page.locator('#app-sidebar #step2.app-sidebar-setting').click();
 stage='native history: open backup and restore';
 await page.getByText('备份与恢复',{exact:true}).first().click();
 await page.getByText('恢复历史数据',{exact:true}).click();
 const historyDialog=page.getByRole('dialog').filter({has:page.getByText('历史备份节点列表',{exact:true})});
 await historyDialog.waitFor({state:'visible'});
 stage='native history: create snapshot';
 const created=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/history/create'&&r.status()===200);
 await historyDialog.getByText('保存桌面、便签和待办',{exact:true}).click();await created;
 await historyDialog.getByText('从此节点恢复',{exact:false}).first().waitFor();
 await page.screenshot({path:path.join(output,'02-native-history.png')});
 stage='native history: select restore scopes';
 await historyDialog.getByText('从此节点恢复',{exact:false}).first().click();
 const confirm=page.getByRole('dialog').filter({hasText:'选择恢复内容'});
 await confirm.waitFor({state:'visible'});
 stage='native history: confirm restore and reload';
 const restored=page.waitForResponse(r=>new URL(r.url()).pathname==='/dtab/history/restore'&&r.status()===200);
 await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),confirm.getByRole('button',{name:'确认恢复',exact:true}).click()]);
 await restored;await page.getByText(marker,{exact:true}).first().waitFor({state:'visible'});
 await page.screenshot({path:path.join(output,'03-after-ui-restore.png')});
 pass('native history UI creates a snapshot and confirms restore with reload');

 stage='verify global settings unchanged';
 const currentSettings=(await json('/dtab/admin/settings','GET',undefined,admin)).data;
 ensure(JSON.stringify(currentSettings)===JSON.stringify(settings),'SITE_SETTINGS_CHANGED_DURING_CHECK');
 report.passed=true;await savePrivate('checks-passed');
}catch(error){
 report.failure={stage,code:safe(error.safeCode||error.code||error.name,100),message:safe(error.message)};
 if(page)report.failure.ui={pathname:new URL(page.url()).pathname,dialogs:(await page.getByRole('dialog').allTextContents().catch(()=>[])).map(text=>safe(text,800))};
 process.exitCode=1;
 if(page)await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});
}finally{
 if(browser){await browser.close().catch(()=>{});report.cleanup.browserClosed=true;}
 if(admin&&websiteId&&!report.cleanup.websiteUnpublished){
  try{await json('/dtab/admin/websites/'+websiteId,'PUT',{...website,published:false},admin);report.cleanup.websiteUnpublished=true;}catch{report.cleanup.websiteUnpublished=false;}
 }
 if(member){try{await json('/dtab/auth/logout','POST',{},member);report.cleanup.apiMemberSessionRevoked=true;}catch{report.cleanup.apiMemberSessionRevoked=false;}}
 if(admin&&memberId){
  try{await json('/dtab/admin/users/'+memberId+'/disabled','PUT',{disabled:true},admin);report.cleanup.memberDisabled=true;
   if(member)report.cleanup.memberSessionsInvalid=(await call('/dtab/auth/session','GET',undefined,member)).status===401;
  }catch{report.cleanup.memberDisabled=false;}
 }
 if(admin){try{await json('/dtab/auth/logout','POST',{},admin);report.cleanup.adminSessionRevoked=true;}catch{report.cleanup.adminSessionRevoked=false;}}
 report.testAccount={username:account.username,id:memberId,disabled:report.cleanup.memberDisabled===true};
 report.testWebsite={id:websiteId,published:report.cleanup.websiteUnpublished?false:null};
 report.privateStateFile=path.relative(ROOT,privateFile);
 report.finishedAt=new Date().toISOString();report.checkCount=report.checks.length;
 if(memberId&&report.cleanup.memberDisabled!==true||websiteId&&report.cleanup.websiteUnpublished!==true||admin&&report.cleanup.adminSessionRevoked!==true){report.passed=false;process.exitCode=1;}
 await savePrivate(report.passed?'completed-and-disabled':'failed-cleanup-recorded');
 await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,failure:report.failure,cleanup:report.cleanup,report:path.relative(ROOT,path.join(output,'report.json'))}));
}
