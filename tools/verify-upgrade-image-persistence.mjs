// Final-image continuation check for the existing isolated upgrade clone.
// Reuses the proven caller protocol; credentials and response payloads stay in memory.
import fs from 'node:fs/promises';
import http from 'node:http';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';

const PORT=38284,PG_PORT=15440,ORIGIN='https://web.ddli.cn',API='https://tabapi.ddli.cn';
const report={startedAt:new Date().toISOString(),passed:false,node:process.version,
 scope:'Final image caller modules and restarted clone API: persisted content, role isolation, same-value write and logout',
 guardedApiPort:PORT,guardedDatabasePort:PG_PORT,existingDatabaseTouched:false,
 credentialsPrintedOrPersisted:false,serverImageVerification:'external Docker inspection required',checks:[],requests:[]};
let stage='configuration and image guards',proxy,pool,admin,member;
const ensure=(ok,code)=>{if(!ok)throw Object.assign(Error(code),{code});};
const pass=(name,extra={})=>{report.checks.push({name,passed:true,...extra});console.log(JSON.stringify({check:name,passed:true}));};

async function raw(target,method='GET',headers=new Headers(),body,health=false){
 ensure(target.startsWith('/')&&!target.startsWith('//')&&!target.includes('#'),'INVALID_TEST_TARGET');
 const h=new Headers(headers);h.set('host',health?'127.0.0.1:'+PORT:new URL(API).host);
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
async function call(route,method='GET',body,session=null){
 const headers=new Headers({origin:ORIGIN,'x-dtab-client':'newtab-v1','sec-fetch-site':'same-origin'});
 if(body!==undefined)headers.set('content-type','application/json');
 if(session){headers.set('cookie',session.cookie);headers.set('x-dtab-csrf',session.csrf);}
 return proxy(new Request(ORIGIN+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
}
async function json(route,method='GET',body,session=null,status=200){
 const r=await call(route,method,body,session);ensure(r.status===status,'HTTP_STATUS_UNEXPECTED');
 let value;try{value=await r.json();}catch{throw Object.assign(Error('JSON_RESPONSE_REQUIRED'),{code:'JSON_RESPONSE_REQUIRED'});}
 ensure(value&&typeof value==='object','JSON_RESPONSE_INVALID');return value;
}
async function login(account){
 const r=await call('/dtab/auth/login','POST',{username:account.username,password:account.password});
 ensure(r.status===200,'LOGIN_FAILED');
 const cookie=r.headers.getSetCookie().find(x=>x.startsWith('ddli_web_token='));
 ensure(cookie&&/; HttpOnly(?:;|$)/i.test(cookie)&&/; Secure(?:;|$)/i.test(cookie)&&/; SameSite=Strict(?:;|$)/i.test(cookie)&&/; Path=\/dtab(?:;|$)/i.test(cookie),'LOGIN_COOKIE_FLAGS');
 const value=await r.json();ensure(value.data?.authenticated===true&&typeof value.data.csrfToken==='string'&&value.data.user?.username===account.username,'LOGIN_RESPONSE_INVALID');
 return {cookie:cookie.split(';')[0],csrf:value.data.csrfToken};
}
async function logout(session){
 const r=await call('/dtab/auth/logout','POST',{},session);ensure(r.status===200,'LOGOUT_FAILED');
 ensure(r.headers.getSetCookie().some(x=>x.startsWith('ddli_web_token=')&&/Max-Age=0/.test(x)),'LOGOUT_COOKIE_CLEAR');
 await json('/dtab/auth/session','GET',undefined,session,401);
}

try{
 ensure(process.platform==='linux'&&/^24\.19\./.test(process.versions.node),'FINAL_NODE_24_19_IMAGE_REQUIRED');
 ensure(process.argv.length===2,'NO_ARGUMENTS_ACCEPTED');
 const env=JSON.parse(await fs.readFile('/upgrade/api-config.private.json','utf8'));
 const accounts=JSON.parse(await fs.readFile('/upgrade/test-accounts.private.json','utf8'));
 ensure(env.DDLI_LITE_MODE==='api'&&env.DDLI_LITE_ORIGIN===ORIGIN&&(env.DDLI_API_ORIGIN||API)===API&&env.DDLI_API_PORT===String(PORT),'CANDIDATE_CONFIG_REQUIRED');
 const db=new URL(env.DDLI_LITE_DATABASE_URL);
 ensure(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&db.port===String(PG_PORT)&&db.pathname==='/ddli_lite_preview'&&!db.search&&!db.hash,'ISOLATED_CLONE_DATABASE_REQUIRED');
 ensure(accounts.administrator?.username==='upgrade_admin'&&accounts.member?.username==='upgrade_member','DEDICATED_TEST_ACCOUNTS_REQUIRED');
 for(const account of [accounts.administrator,accounts.member])ensure(typeof account.password==='string'&&account.password.length>=16,'TEST_PASSWORD_REQUIRED');
 const {buildApiDeploymentConfig}=await import('/app/webos/ddli-lite/src/deployment-config.mjs');
 const deployment=buildApiDeploymentConfig(env);
 ensure(deployment.port===PORT&&deployment.config.poolOptions.port===PG_PORT,'CONFIGURATION_GUARD_FAILED');
 const require=createRequire('/app/package.json'),{Pool}=require('pg');
 pool=new Pool({...deployment.config.poolOptions,max:1,application_name:'ddlitab-upgrade-image-persistence'});
 await pool.query('BEGIN READ ONLY');
 const identity=(await pool.query("SELECT current_database() AS database, inet_server_port() AS port, current_setting('server_version_num')::int AS version, (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls")).rows[0];
 await pool.query('ROLLBACK');await pool.end();pool=null;
 ensure(identity.database==='ddli_lite_preview'&&identity.port===PG_PORT&&Math.floor(identity.version/10000)===18&&identity.tls===true,'CLONE_DATABASE_IDENTITY_REQUIRED');
 report.packagedModuleSHA256={};
 for(const name of ['https-proxy.mjs','service-auth.mjs','deployment-config.mjs','config.mjs']){
  report.packagedModuleSHA256[name]=createHash('sha256').update(await fs.readFile('/app/webos/ddli-lite/src/'+name)).digest('hex');
 }
 const {createHttpsProxy}=await import('/app/webos/ddli-lite/src/https-proxy.mjs');
 proxy=createHttpsProxy({origin:ORIGIN,upstream:API,key:env.DDLI_SERVICE_KEY,writes:true,fetcher:async(url,init)=>{
  const target=new URL(url);ensure(target.origin===API,'UNEXPECTED_PROXY_TARGET');
  return raw(target.pathname+target.search,init.method,new Headers(init.headers),init.body);
 }});
 const ready=await raw('/healthz','GET',new Headers(),undefined,true);
 ensure(ready.status===200&&(await ready.json()).ready===true,'CANDIDATE_NOT_READY');
 pass('final Node 24.19 modules, isolated PostgreSQL 18 TLS and candidate readiness');

 stage='persisted administrator content';
 admin=await login(accounts.administrator);await json('/dtab/auth/session','GET',undefined,admin);
 const beforeApps=(await json('/dtab/apps','GET',undefined,admin)).data;
 ensure(beforeApps.notesV2===true&&beforeApps.apps.todo.some(x=>x.content==='Clone compatibility task'),'PERSISTED_TODO_MISSING');
 const beforeNotes=(await json('/dtab/notes/sync','POST',{since:0},admin)).data;
 ensure(beforeNotes.updates.some(x=>x.content==='Upgrade clone before snapshot')&&!beforeNotes.updates.some(x=>x.content==='Upgrade clone after snapshot'),'PERSISTED_RESTORED_NOTE_MISSING');
 const beforeHistory=(await json('/dtab/history/list','POST',{},admin)).data;
 ensure(beforeHistory.snapshots.some(x=>x.label==='Isolated upgrade rehearsal')&&beforeHistory.snapshots.some(x=>x.reason==='before-restore'),'PERSISTED_HISTORY_MISSING');
 pass('restored note, compatibility todo and manual/before-restore history survive image restart',{historyCount:beforeHistory.snapshots.length});

 stage='persisted member authorization';
 member=await login(accounts.member);
 await json('/dtab/admin/users','GET',undefined,member,403);
 await json('/dtab/admin/capabilities','GET',undefined,member,403);
 pass('ordinary member remains unable to access administrator routes');

 stage='same-value apps write and revision readback';
 const saved=(await json('/dtab/apps','PUT',{expectedRevision:Number(beforeApps.revision),apps:beforeApps.apps},admin)).data;
 ensure(saved.revision===Number(beforeApps.revision)+1,'APPS_REVISION_NOT_ADVANCED');
 const afterApps=(await json('/dtab/apps','GET',undefined,admin)).data;
 ensure(afterApps.revision===saved.revision&&afterApps.notesV2===true&&isDeepStrictEqual(afterApps.apps,beforeApps.apps),'APPS_WRITE_READBACK_FAILED');
 const afterNotes=(await json('/dtab/notes/sync','POST',{since:0},admin)).data;
 const afterHistory=(await json('/dtab/history/list','POST',{},admin)).data;
 ensure(isDeepStrictEqual(afterNotes,beforeNotes)&&isDeepStrictEqual(afterHistory,beforeHistory),'UNRELATED_CONTENT_CHANGED');
 pass('same-value legacy apps write advances revision and preserves notes/history',{beforeRevision:Number(beforeApps.revision),afterRevision:saved.revision});

 stage='logout and revoked sessions';
 await logout(member);member=null;await logout(admin);admin=null;
 pass('both test sessions logout, clear cookies and subsequently return 401');
 report.passed=true;
}catch(error){
 report.failure={stage,code:typeof error.code==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.code)?error.code:'PERSISTENCE_CHECK_FAILED'};
 process.exitCode=1;
}finally{
 if(pool)await pool.end().catch(()=>{});
 if(proxy)for(const session of [admin,member])if(session)await call('/dtab/auth/logout','POST',{},session).catch(()=>{});
 report.finishedAt=new Date().toISOString();report.checkCount=report.checks.length;report.requestCount=report.requests.length;
 console.log(JSON.stringify(report));
}
