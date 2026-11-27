// Run only inside the new API image against the named isolated upgrade clone.
// No credential, cookie, CSRF value, response payload or account hash is logged.
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const CONFIG='/upgrade/api-config.private.json',ACCOUNTS='/upgrade/test-accounts.private.json';
const PORT=38284,PG_PORT=15440,ORIGIN='https://web.ddli.cn',API='https://tabapi.ddli.cn';
const report={startedAt:new Date().toISOString(),passed:false,
 scope:'Packaged signing/proxy modules -> loopback candidate API -> isolated restored PostgreSQL clone',
 guardedApiPort:PORT,guardedDatabasePort:PG_PORT,existingDatabaseTouched:false,
 cloudFrontendDeployed:false,publicTlsClaimed:false,credentialsPrintedOrPersisted:false,checks:[],requests:[]};
let stage='configuration guards',proxy,env,accounts,pool,admin,member,extraSession;
const ensure=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const pass=(name,extra={})=>{report.checks.push({name,passed:true,...extra});console.log(JSON.stringify({check:name,passed:true}));};

async function raw(target,method='GET',headers=new Headers(),body=undefined,localHealth=false){
 ensure(target.startsWith('/')&&!target.startsWith('//')&&!target.includes('#'),'INVALID_TEST_TARGET');
 const h=new Headers(headers);h.set('host',localHealth?'127.0.0.1:'+PORT:new URL(API).host);
 const started=Date.now();
 return new Promise((resolve,reject)=>{
  const q=http.request({hostname:'127.0.0.1',port:PORT,path:target,method,headers:Object.fromEntries(h)},r=>{
   const chunks=[];let size=0;
   r.on('data',b=>{size+=b.length;if(size>5*1024*1024)q.destroy(Error('RESPONSE_LIMIT'));else chunks.push(b);});
   r.on('error',reject);r.on('end',()=>{
    report.requests.push({method,path:target,status:r.statusCode,durationMs:Date.now()-started});
    const out=new Headers();for(let i=0;i<r.rawHeaders.length;i+=2)out.append(r.rawHeaders[i],r.rawHeaders[i+1]);
    resolve(new Response(method==='HEAD'||[204,205,304].includes(r.statusCode)?null:Buffer.concat(chunks),{status:r.statusCode,headers:out}));
   });
  });
  q.on('error',reject);q.setTimeout(15000,()=>q.destroy(Error('REQUEST_TIMEOUT')));q.end(body);
 });
}
async function call(route,method='GET',body,session=null,override={}){
 const headers=new Headers({origin:ORIGIN,'x-dtab-client':'newtab-v1','sec-fetch-site':'same-origin'});
 if(body!==undefined)headers.set('content-type','application/json');
 if(session){headers.set('cookie',session.cookie);headers.set('x-dtab-csrf',session.csrf);}
 for(const [key,value]of Object.entries(override))if(value===null)headers.delete(key);else headers.set(key,value);
 return proxy(new Request(ORIGIN+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
}
async function json(route,method='GET',body,session=null,status=200,override={}){
 const r=await call(route,method,body,session,override);
 ensure(r.status===status,'HTTP_STATUS_UNEXPECTED');
 let value;try{value=await r.json();}catch{throw Object.assign(Error('JSON_RESPONSE_REQUIRED'),{code:'JSON_RESPONSE_REQUIRED'});}
 ensure(value&&typeof value==='object','JSON_RESPONSE_INVALID');
 return value;
}
async function login(account){
 const r=await call('/dtab/auth/login','POST',{username:account.username,password:account.password});
 ensure(r.status===200,'LOGIN_FAILED');
 const cookie=r.headers.getSetCookie().find(x=>x.startsWith('ddli_web_token='));
 ensure(cookie&&/; HttpOnly(?:;|$)/i.test(cookie)&&/; Secure(?:;|$)/i.test(cookie)&&/; SameSite=Strict(?:;|$)/i.test(cookie)&&/; Path=\/dtab(?:;|$)/i.test(cookie),'LOGIN_COOKIE_FLAGS');
 const j=await r.json();ensure(j.data?.authenticated===true&&typeof j.data.csrfToken==='string','LOGIN_RESPONSE_INVALID');
 ensure(j.data.user?.username===account.username,'LOGIN_ACCOUNT_MISMATCH');
 return {cookie:cookie.split(';')[0],csrf:j.data.csrfToken};
}
async function logout(session){
 const r=await call('/dtab/auth/logout','POST',{},session);
 ensure(r.status===200,'LOGOUT_FAILED');
 ensure(r.headers.getSetCookie().some(x=>x.startsWith('ddli_web_token=')&&/Max-Age=0/.test(x)),'LOGOUT_COOKIE_CLEAR');
 await json('/dtab/auth/session','GET',undefined,session,401);
}

try{
 ensure(process.platform==='linux','LINUX_CONTAINER_REQUIRED');
 ensure(process.argv.length===2,'NO_ARGUMENTS_ACCEPTED');
 const [configuration,credentials]=await Promise.all([fs.readFile(CONFIG,'utf8'),fs.readFile(ACCOUNTS,'utf8')]);
 env=JSON.parse(configuration);accounts=JSON.parse(credentials);
 ensure(env.DDLI_LITE_MODE==='api'&&env.DDLI_LITE_ORIGIN===ORIGIN&&(env.DDLI_API_ORIGIN||API)===API&&env.DDLI_API_PORT===String(PORT),'CANDIDATE_CONFIG_REQUIRED');
 const db=new URL(env.DDLI_LITE_DATABASE_URL);
 ensure(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&db.port===String(PG_PORT)&&db.pathname==='/ddli_lite_preview'&&!db.search&&!db.hash,'ISOLATED_CLONE_DATABASE_REQUIRED');
 ensure(accounts.administrator?.username==='upgrade_admin'&&accounts.member?.username==='upgrade_member','DEDICATED_TEST_ACCOUNTS_REQUIRED');
 for(const account of [accounts.administrator,accounts.member])ensure(typeof account.password==='string'&&account.password.length>=16,'TEST_PASSWORD_REQUIRED');
 const {buildApiDeploymentConfig}=await import('/app/webos/ddli-lite/src/deployment-config.mjs');
 const deployment=buildApiDeploymentConfig(env);
 ensure(deployment.port===PORT&&deployment.config.poolOptions.port===PG_PORT,'CONFIGURATION_GUARD_FAILED');
 const require=createRequire('/app/package.json'),{Pool}=require('pg');
 pool=new Pool({...deployment.config.poolOptions,max:1,application_name:'ddlitab-upgrade-clone-rehearsal'});
 await pool.query('BEGIN READ ONLY');
 const identity=(await pool.query("SELECT current_database() AS database, inet_server_port() AS port, current_setting('server_version_num')::int AS version, (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls")).rows[0];
 await pool.query('ROLLBACK');
 ensure(identity.database==='ddli_lite_preview'&&identity.port===PG_PORT&&Math.floor(identity.version/10000)===18&&identity.tls===true,'CLONE_DATABASE_IDENTITY_REQUIRED');
 await pool.end();pool=null;
 pass('strict clone configuration and PostgreSQL 18 TLS identity guards');

 const {createHttpsProxy}=await import('/app/webos/ddli-lite/src/https-proxy.mjs');
 const {signServiceRequest}=await import('/app/webos/ddli-lite/src/service-auth.mjs');
 proxy=createHttpsProxy({origin:ORIGIN,upstream:API,key:env.DDLI_SERVICE_KEY,writes:true,fetcher:async(url,init)=>{
  const target=new URL(url);ensure(target.origin===API,'UNEXPECTED_PROXY_TARGET');
  return raw(target.pathname+target.search,init.method,new Headers(init.headers),init.body);
 }});

 stage='readiness and service authentication';
 let r=await raw('/healthz','GET',new Headers(),undefined,true);
 ensure(r.status===200&&(await r.json()).ready===true,'CANDIDATE_NOT_READY');
 for(const route of ['/dtab/auth/session','/dtab/desktop','/dtab/apps'])await json(route,'GET',undefined,null,401);
 ensure((await raw('/dtab/auth/session')).status===403,'UNSIGNED_REQUEST_ACCEPTED');
 const signed=(origin=ORIGIN,now=Date.now())=>{
  const headers=new Headers({origin,'x-dtab-client':'newtab-v1'});
  Object.entries(signServiceRequest({key:env.DDLI_SERVICE_KEY,method:'GET',target:'/dtab/auth/session',headers,body:Buffer.alloc(0),now})).forEach(([k,v])=>headers.set(k,v));
  return headers;
 };
 const replay=signed();
 ensure((await raw('/dtab/auth/session','GET',replay)).status===401,'VALID_SIGNATURE_REJECTED');
 ensure((await raw('/dtab/auth/session','GET',replay)).status===403,'SIGNATURE_REPLAY_ACCEPTED');
 ensure((await raw('/dtab/auth/session','GET',signed(ORIGIN,Date.now()-60000))).status===403,'EXPIRED_SIGNATURE_ACCEPTED');
 ensure((await raw('/dtab/auth/session','GET',signed('https://unrelated.invalid'))).status===403,'WRONG_ORIGIN_ACCEPTED');
 ensure((await raw('/ddli.cn/probe')).status===404,'PUBLIC_PROBE_ENABLED');
 pass('old unauthenticated GETs, local readiness, exact Origin, HMAC and replay window');

 stage='public routes and administrator login';
 for(const route of ['/dtab/auth/registration','/dtab/site-settings','/catalog/desktop-template','/aitab/defaultNavConfig','/website/list','/wallpaper/list','/widget/list'])await json(route);
 admin=await login(accounts.administrator);
 await json('/dtab/auth/session','GET',undefined,admin);
 const capabilities=(await json('/dtab/admin/capabilities','GET',undefined,admin)).data;
 ensure(capabilities.notesV2===true&&capabilities.historyRestore===true,'NEW_CAPABILITIES_DISABLED');
 const users=(await json('/dtab/admin/users','GET',undefined,admin)).data;
 ensure(Array.isArray(users)&&users.some(x=>x.username==='upgrade_admin'&&x.administrator===true),'ADMINISTRATOR_ROLE_MISSING');
 for(const route of ['/dtab/admin/websites','/dtab/admin/wallpapers','/dtab/admin/apps','/dtab/admin/settings'])await json(route,'GET',undefined,admin);
 await json('/dtab/admin/backups','GET',undefined,admin,capabilities.backups.enabled?200:503);
 pass('public catalogs and administrator capability/authorization reads',{backupListingEnabled:capabilities.backups.enabled});

 stage='old document protocol and optimistic concurrency';
 let desktop=(await json('/dtab/desktop','GET',undefined,admin)).data;
 const desktopSave=(await json('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},admin)).data;
 ensure(desktopSave.revision===Number(desktop.revision)+1,'DESKTOP_REVISION_NOT_ADVANCED');
 await json('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},admin,409);
 let apps=(await json('/dtab/apps','GET',undefined,admin)).data;
 ensure(apps.notesV2!==true,'TEST_ACCOUNT_NOT_FRESH');
 await json('/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:apps.apps},admin);
 desktop=(await json('/dtab/desktop','GET',undefined,admin)).data;
 await json('/dtab/desktop','PUT',{expectedRevision:Number(desktop.revision),desktop:desktop.desktop},admin,403,{'x-dtab-csrf':null});
 pass('legacy desktop/apps reads and writes, stale revision conflict and CSRF guard');

 stage='Notes V2 and history restore';
 const noteId='upgrade-note-'+randomBytes(5).toString('hex'),deviceId='upgrade-clone-'+randomBytes(5).toString('hex');
 const before='Upgrade clone before snapshot',after='Upgrade clone after snapshot';
 const note={deviceId,notes:[{action:'add',id:noteId,title:'Upgrade rehearsal',content:before,fixed:false,ct:1,clientSeq:1,version:0}]};
 const pushed=(await json('/dtab/notes/push','POST',note,admin)).data;
 ensure(isDeepStrictEqual((await json('/dtab/notes/push','POST',note,admin)).data,pushed),'NOTES_IDEMPOTENCY_FAILED');
 const noteVersion=pushed.results?.[0]?.version;ensure(Number.isSafeInteger(noteVersion)&&noteVersion>=1,'NOTES_VERSION_INVALID');
 const createInput={requestId:randomUUID(),label:'Isolated upgrade rehearsal'},snapshot=(await json('/dtab/history/create','POST',createInput,admin)).data;
 ensure(isDeepStrictEqual((await json('/dtab/history/create','POST',createInput,admin)).data,snapshot),'HISTORY_CREATE_IDEMPOTENCY_FAILED');
 const preview=(await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},admin)).data;
 ensure(preview.summary.notes===1,'SNAPSHOT_NOTE_COUNT_UNEXPECTED');
 await json('/dtab/notes/push','POST',{deviceId,notes:[{action:'update',id:noteId,title:'Upgrade rehearsal',content:after,fixed:false,clientSeq:2,version:noteVersion}]},admin);
 await json('/dtab/history/restore','POST',{requestId:randomUUID(),snapshotId:snapshot.snapshotId,scopes:['notes'],expected:preview.expected},admin,409);
 const current=(await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},admin)).data;
 const restoreInput={requestId:randomUUID(),snapshotId:snapshot.snapshotId,scopes:['notes'],expected:current.expected};
 const restored=(await json('/dtab/history/restore','POST',restoreInput,admin)).data;
 ensure(isDeepStrictEqual((await json('/dtab/history/restore','POST',restoreInput,admin)).data,restored),'HISTORY_RESTORE_IDEMPOTENCY_FAILED');
 const receipt=(await json('/dtab/history/receipt','POST',{requestId:restoreInput.requestId},admin)).data;
 ensure(receipt.found===true&&receipt.action==='restore','HISTORY_RECEIPT_MISSING');
 const notes=(await json('/dtab/notes/sync','POST',{since:0},admin)).data;
 ensure(notes.updates.some(x=>x.id===noteId&&x.content===before)&&!notes.updates.some(x=>x.content===after),'HISTORY_NOTES_RESTORE_FAILED');
 const history=(await json('/dtab/history/list','POST',{},admin)).data;
 ensure(history.snapshots.some(x=>x.snapshotId===snapshot.snapshotId),'HISTORY_LIST_MISSING');
 apps=(await json('/dtab/apps','GET',undefined,admin)).data;ensure(apps.notesV2===true,'NOTES_V2_FLAG_MISSING');
 const todoOnly=structuredClone(apps.apps);
 todoOnly.todo.push({id:'upgrade-todo-'+randomBytes(5).toString('hex'),content:'Clone compatibility task',folderId:'',done:false,ct:1,ut:1,color:'',expire:''});
 const todoSaved=(await json('/dtab/apps','PUT',{expectedRevision:Number(apps.revision),apps:todoOnly},admin)).data;
 const legacyOverwrite=structuredClone(todoOnly);
 legacyOverwrite.notes.push({id:'blocked-legacy-'+randomBytes(5).toString('hex'),title:'Rejected legacy overwrite',content:'Must not replace Notes V2',fixed:false,ct:1,ut:1});
 await json('/dtab/apps','PUT',{expectedRevision:Number(todoSaved.revision),apps:legacyOverwrite},admin,409);
 pass('Notes V2 idempotency, history preview/restore/receipt, stale restore rejection, todo compatibility and legacy notes overwrite guard');

 stage='legacy desktop reset';
 const template=(await json('/catalog/desktop-template')).data;
 desktop=(await json('/dtab/desktop','GET',undefined,admin)).data;
 const resetInput={expectedRevision:Number(desktop.revision),kind:'base',requestId:randomUUID(),templateVersion:String(template.version),templateContentHash:template.contentHash};
 const reset=(await json('/dtab/desktop/reset','POST',resetInput,admin)).data;
 ensure(reset.reset?.replayed===false,'RESET_FIRST_REQUEST_INVALID');
 const resetAgain=(await json('/dtab/desktop/reset','POST',resetInput,admin)).data;
 ensure(resetAgain.reset?.replayed===true&&resetAgain.revision===reset.revision,'RESET_REPLAY_INVALID');
 ensure((await json('/dtab/notes/sync','POST',{since:0},admin)).data.updates.some(x=>x.id===noteId&&x.content===before),'DESKTOP_RESET_CHANGED_NOTES');
 pass('legacy desktop reset contract, receipt replay and notes preservation');

 stage='ordinary member isolation and account administration';
 if(!users.some(x=>x.username==='upgrade_member'))await json('/dtab/admin/users','POST',accounts.member,admin);
 member=await login(accounts.member);
 await json('/dtab/admin/users','GET',undefined,member,403);
 await json('/dtab/admin/capabilities','GET',undefined,member,403);
 await json('/dtab/history/preview','POST',{snapshotId:snapshot.snapshotId},member,404);
 ensure(!(await json('/dtab/notes/sync','POST',{since:0},member)).data.updates.some(x=>x.id===noteId),'CROSS_ACCOUNT_NOTES_EXPOSED');
 const extraAccount={username:'upgrade_'+randomBytes(5).toString('hex'),password:'Upgrade-'+randomBytes(20).toString('hex')};
 const extra=(await json('/dtab/admin/users','POST',extraAccount,admin)).data;
 extraSession=await login(extraAccount);
 const changedPassword='Changed-'+randomBytes(20).toString('hex');
 await json('/dtab/admin/users/'+extra.id+'/password','PUT',{password:changedPassword},admin);
 await json('/dtab/auth/session','GET',undefined,extraSession,401);
 extraSession=await login({...extraAccount,password:changedPassword});
 await json('/dtab/admin/users/'+extra.id+'/disabled','PUT',{disabled:true},admin);
 await json('/dtab/auth/session','GET',undefined,extraSession,401);
 extraSession=null;
 pass('ordinary-user rejection/isolation, runtime member INSERT/password UPDATE and session revocation');

 stage='managed public catalogs and redirect';
 const marker='Upgrade clone '+randomBytes(5).toString('hex');
 await json('/dtab/admin/websites','POST',{name:marker,url:'https://example.invalid/upgrade-clone',icon:'',categories:['others'],description:'Isolated rehearsal',sortOrder:1,published:true},admin);
 await json('/dtab/admin/wallpapers','POST',{name:marker,raw:'https://example.invalid/upgrade-clone.jpg',thumb:'',categories:['nature'],published:true},admin);
 ensure(JSON.stringify(await json('/website/list')).includes(marker),'PUBLISHED_WEBSITE_MISSING');
 ensure(JSON.stringify(await json('/wallpaper/list')).includes(marker),'PUBLISHED_WALLPAPER_MISSING');
 ensure((await call('/wallpaper/main-category','HEAD')).status===200,'PUBLIC_CATEGORY_HEAD_FAILED');
 const settings=(await json('/dtab/admin/settings','GET',undefined,admin)).data;
 await json('/dtab/admin/settings','PUT',{expectedRevision:Number(settings.revision),siteBasics:{...settings.site_basics,helpUrl:'https://example.invalid/upgrade-help'}},admin);
 const redirect=await call('/dtab/site/help');
 ensure(redirect.status===302&&redirect.headers.get('location')==='https://example.invalid/upgrade-help','CONTROLLED_REDIRECT_FAILED');
 pass('managed website/wallpaper publication, category HEAD and controlled site redirect');

 stage='logout and revoked sessions';
 await logout(member);member=null;
 await logout(admin);admin=null;
 pass('legacy logout clears secure cookie and revokes both test sessions');
 report.passed=true;
}catch(error){
 report.failure={stage,code:typeof error.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.code)?error.code:'REHEARSAL_FAILED'};
 process.exitCode=1;
}finally{
 if(pool)await pool.end().catch(()=>{});
 if(proxy){for(const session of [admin,member,extraSession])if(session)await call('/dtab/auth/logout','POST',{},session).catch(()=>{});}
 report.finishedAt=new Date().toISOString();report.checkCount=report.checks.length;report.requestCount=report.requests.length;
 console.log(JSON.stringify(report));
}