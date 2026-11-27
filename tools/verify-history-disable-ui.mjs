// User-authorized historyfriend disable/restore workflow on 18149 only.
// UI performs both toggles; this live helper checks sessions and restores via
// the same admin API on failure/timeout so the account is never left disabled.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(instance.origin,config.origin);
assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
const directory=new URL('disable-ui-probe/',state);await mkdir(directory); // Fail rather than reuse stale coordination files.
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8'));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,statement_timeout:5000}),sessions=[];
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
let admin,targetId,fallbackRestore=false,disableObserved=false,restoredObserved=false,finished=false;
async function signal(name,value){const target=new URL(name+'.json',directory),temporary=new URL(name+'.tmp',directory);await writeFile(temporary,JSON.stringify(value),{flag:'wx',mode:0o600});await rename(temporary,target);}
async function request(path,session,method='GET',body){
 const response=await fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(5000),headers:{origin:config.origin,'x-dtab-client':'newtab-v1',...(session?{cookie:session.cookie,'x-dtab-csrf':session.csrf}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 return {status:response.status,body:await response.json(),cookies:response.headers.getSetCookie()};
}
async function login(username){
 const account=accounts.find(a=>a.username===username);assert.ok(account);
 const response=await request('/dtab/auth/login',null,'POST',{username:account.username,password:account.password});
 if(response.status!==200)return {status:response.status};
 const cookie=response.cookies.find(c=>c.startsWith(instance.cookieName+'='))?.split(';')[0];assert.ok(cookie);
 const session={cookie,csrf:response.body.data.csrfToken};sessions.push(session);return {status:200,session};
}
async function target(){const response=await request('/dtab/admin/users',admin);assert.equal(response.status,200);const row=response.body.data.find(r=>r.username==='historyfriend');assert.ok(row&&!row.administrator);if(targetId)assert.equal(row.id,targetId);return row;}
async function restoreFallback(){if(admin&&targetId&&(await target()).disabled){const response=await request('/dtab/admin/users/'+encodeURIComponent(targetId)+'/disabled',admin,'PUT',{disabled:false});assert.equal(response.status,200);fallbackRestore=true;}}
async function snapshot(maskDisabled=false){
 const db=await pool.connect();try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result={};
  for(const table of ['administrators','documents','members','notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t`)).rows.map(r=>r.row);
   if(table==='members'&&maskDisabled)for(const row of rows)if(row.id===targetId)row.disabled=false;
   const ordered=rows.map(r=>JSON.stringify(r)).sort();result[table]={count:rows.length,sha256:hash(ordered)};
  }return result;
 }finally{await db.query('ROLLBACK');db.release();}
}
try{
 const a=await login('historyadmin');assert.equal(a.status,200);admin=a.session;
 const b=await login('historyfriend');assert.equal(b.status,200);const old=b.session;
 const row=await target();assert.equal(row.disabled,false);targetId=row.id;
 assert.equal((await request('/dtab/auth/session',old)).status,200);
 const before=await snapshot();await signal('ready',{ready:true,username:'historyfriend',targetId,deadlineSeconds:120});
 console.log(JSON.stringify({phase:'ready',targetId,username:'historyfriend'}));
 const deadline=Date.now()+120000;
 while(Date.now()<deadline){if((await target()).disabled){disableObserved=true;break;}await new Promise(r=>setTimeout(r,100));}
 assert.ok(disableObserved,'UI did not disable the authorized account');
 const disabledAt=new Date().toISOString(),checks={};
 for(const path of ['/dtab/auth/session','/dtab/desktop','/dtab/apps']){const response=await request(path,old);checks[path]=response.status;assert.equal(response.status,401,path);}
 checks.freshLogin=(await login('historyfriend')).status;assert.equal(checks.freshLogin,401);
 const active=(await pool.query('SELECT count(*)::int AS count FROM aitab_lite.sessions WHERE member_id=$1 AND NOT revoked',[targetId])).rows[0].count;assert.equal(active,0);
 assert.ok(isDeepStrictEqual(await snapshot(true),before),'Only the intended disabled flag may change');
 await signal('disabled',{passed:true,disabledAt,checks,allTargetSessionsRevoked:true,dataUnchangedExceptDisabledFlag:true});
 console.log(JSON.stringify({phase:'disabled-verified',checks}));
 const restoreDeadline=Date.now()+15000;
 while(Date.now()<restoreDeadline){if(!(await target()).disabled){restoredObserved=true;break;}await new Promise(r=>setTimeout(r,100));}
 if(!restoredObserved){await restoreFallback();restoredObserved=!(await target()).disabled;}
 assert.ok(restoredObserved);
 const oldAfterRestore=(await request('/dtab/auth/session',old)).status;assert.equal(oldAfterRestore,401,'Restoring account must not revive old session');
 const fresh=await login('historyfriend');assert.equal(fresh.status,200);
 const freshChecks={};for(const path of ['/dtab/auth/session','/dtab/desktop','/dtab/apps']){freshChecks[path]=(await request(path,fresh.session)).status;assert.equal(freshChecks[path],200);}
 assert.ok(isDeepStrictEqual(await snapshot(),before),'User data, credentials, settings and other accounts must remain identical');
 const report={checkedAt:new Date().toISOString(),origin:config.origin,username:'historyfriend',targetId,disableObserved,restoredObserved,fallbackRestore,disabledChecks:checks,oldSessionAfterRestore:oldAfterRestore,freshChecks,allTargetSessionsRevoked:true,tenStableTablesUnchangedAfterRestore:true,credentialsUnchanged:true,businessDataNotDeleted:true,passwordChanged:false,registrationChanged:false,before,passed:true,scope:'Real Vben toggle workflow plus independent HTTP sessions and PG snapshots; not two independent browser acceptance'};
 await writeFile(new URL('artifacts/itab-2.3.31/history-disable-ui-http-db.json',root),JSON.stringify(report,null,2)+'\n');
 await signal('complete',{passed:true,fallbackRestore,restoredObserved});finished=true;console.log(JSON.stringify({phase:'complete',passed:true,fallbackRestore}));
}catch(error){
 await restoreFallback();await signal('failed',{passed:false,error:error.message.split('\n')[0],fallbackRestore,restored:admin&&targetId?!(await target()).disabled:null});throw error;
}finally{
 try{await restoreFallback();for(const session of sessions)assert.equal((await request('/dtab/auth/logout',session,'POST',{})).status,200);}
 finally{await pool.end();}
 if(finished)console.log(JSON.stringify({scriptSessionsLoggedOut:true}));
}
