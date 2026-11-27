import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),cwd=fileURLToPath(root),config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root),'utf8'));assert.equal(instance.database,config.poolOptions.database);
const log=[];
function run(binary,args){const r=spawnSync(binary,args,{cwd,encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:16e6});if(!(binary==='docker'&&args[0]==='inspect'))log.push(r.stdout||'',r.stderr||'');if(r.status!==0)throw Error('Lifecycle command failed: '+args[0]);return r.stdout;}
const inspect=name=>JSON.parse(run('docker',['inspect',name]))[0];
const node=name=>run(process.execPath,[fileURLToPath(new URL(name,import.meta.url))]);
const fingerprint=c=>({id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running});
const names=['ddlitab-2331-web','ddlitab-2331-pg','ddlitab-2331-backup'];
const protectedBefore=Object.fromEntries(names.map(name=>[name,fingerprint(inspect(name))]));
const webBefore=inspect('ddlitab-history2331-web'),backupBefore=inspect('ddlitab-history2331-backup');
assert.equal(webBefore.Config.Labels.project,'ddlitab-history2331');assert.equal(backupBefore.Config.Labels.project,'ddlitab-history2331');
assert.equal(webBefore.State.Health.Status,'healthy');assert.equal(backupBefore.State.Health.Status,'healthy');
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const tables=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','site_settings'];
async function snapshot(){const db=await pool.connect();try{await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result={};for(const table of tables){const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;result[table]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return result;}finally{await db.query('ROLLBACK');db.release();}}
let cookie,csrf,recoveryNeeded=false;
async function request(path,method='GET',body){return fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(5000),headers:{origin:config.origin,'x-dtab-client':'newtab-v1',...(cookie?{cookie,'x-dtab-csrf':csrf}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
try{
 const accounts=JSON.parse(await readFile(new URL('runtime/history2331/accounts.json',root),'utf8')),account=accounts.find(a=>a.username==='historyadmin');assert.ok(account);
 const login=await request('/dtab/auth/login','POST',account);assert.equal(login.status,200);const loginData=(await login.json()).data;
 cookie=login.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];csrf=loginData.csrfToken;
 const before=await snapshot();recoveryNeeded=true;node('stop-history-docker.mjs');
 assert.equal(inspect('ddlitab-history2331-web').State.Running,false);assert.equal(inspect('ddlitab-history2331-backup').State.Running,false);
 let reachable=false;try{await fetch(config.origin+'/',{signal:AbortSignal.timeout(1500)});reachable=true;}catch{}assert.equal(reachable,false,'18149 must actually stop responding');
 node('start-history-docker.mjs');node('start-history-backup.mjs');
 const web=inspect('ddlitab-history2331-web'),backup=inspect('ddlitab-history2331-backup');
 assert.equal(web.State.Health.Status,'healthy');assert.equal(backup.State.Health.Status,'healthy');
 assert.notEqual(web.State.StartedAt,webBefore.State.StartedAt);assert.notEqual(backup.State.StartedAt,backupBefore.State.StartedAt);
 const session=await request('/dtab/auth/session');assert.equal(session.status,200);const data=(await session.json()).data;assert.equal(data.authenticated,true);assert.equal(data.user.userId,loginData.user.userId);
 assert.equal((await request('/')).status,200);assert.equal((await request('/admin/')).status,200);
 assert.deepEqual(await snapshot(),before,'Stable business tables changed across stop/start');
 const protectedAfter=Object.fromEntries(names.map(name=>[name,fingerprint(inspect(name))]));assert.deepEqual(protectedAfter,protectedBefore);
 const report={checkedAt:new Date().toISOString(),origin:config.origin,webAndBackupStopped:true,portStoppedResponding:true,webAndBackupHealthyAfterStart:true,sameSessionStillValid:true,tenStableTablesUnchanged:true,stableTables:before,protectedContainersUnchanged:protectedAfter,postgresRestarted:false,postgresColdStartTested:false,sourceDatabaseOverwritten:false,passed:true,scope:'Actual 18149 web and backup stop/start with existing project PG kept running; not a Docker Desktop/PG cold-boot acceptance'};
 await writeFile(new URL('artifacts/itab-2.3.31/history-lifecycle.json',root),JSON.stringify(report,null,2)+'\n');recoveryNeeded=false;console.log(JSON.stringify(report,null,2));
}finally{
 try{
  if(recoveryNeeded){if(!inspect('ddlitab-history2331-web').State.Running)node('start-history-docker.mjs');if(!inspect('ddlitab-history2331-backup').State.Running)node('start-history-backup.mjs');}
  if(cookie)assert.equal((await request('/dtab/auth/logout','POST',{})).status,200);
 }finally{await writeFile(new URL('artifacts/history-lifecycle-operations.txt',root),log.join('\n'));await pool.end();}
}
