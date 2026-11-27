// Restart only the selected 18149 web container; never restart PG or the 18148 site.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));
const {Pool}=require('pg');
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
assert.equal(instance.origin,'http://127.0.0.1:18149');assert.equal(config.origin,instance.origin);
assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
function docker(args){const r=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4e6});if(r.status!==0)throw Error('Docker check failed: '+args[0]);return r.stdout}
const inspect=name=>JSON.parse(docker(['inspect',name]))[0];
const fingerprint=c=>({id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running});
const target='ddlitab-history2331-web',beforeWeb=inspect(target);
assert.equal(beforeWeb.Config.Labels.project,'ddlitab-history2331');
assert.equal(beforeWeb.Config.Labels['com.docker.compose.project'],'ddlitabhistory2331');
assert.equal(beforeWeb.State.Health.Status,'healthy');assert.equal(beforeWeb.HostConfig.ReadonlyRootfs,true);
assert.deepEqual(beforeWeb.HostConfig.PortBindings,{'18149/tcp':[{HostIp:'127.0.0.1',HostPort:'18149'}]});
const protectedNames=['ddlitab-2331-web','ddlitab-2331-pg','ddlitab-2331-backup','ddlitab-history2331-backup'];
const protectedBefore=Object.fromEntries(protectedNames.map(name=>[name,fingerprint(inspect(name))]));
const pool=new Pool(config.poolOptions);
const tables=['administrators','documents','history_receipts','history_snapshots','login_buckets','members','notes_receipts','notes_state','notes_v2','schema_version','sessions','site_settings'];
const stable=tables.filter(t=>!['sessions','login_buckets'].includes(t));
async function summary(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const actual=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='aitab_lite' ORDER BY tablename")).rows.map(r=>r.tablename);
  assert.deepEqual(actual,tables);
  const result={};
  for(const table of stable){const rows=(await client.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;
   result[table]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}
  return result;
 }finally{await client.query('ROLLBACK');client.release()}
}
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8'));
let cookie,csrf;
async function request(path,method='GET',body){return fetch(instance.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),headers:{origin:instance.origin,'x-dtab-client':'newtab-v1',...(cookie?{cookie}:{}),...(csrf?{'x-dtab-csrf':csrf}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})}
try{
 const login=await request('/dtab/auth/login','POST',accounts.find(a=>a.username==='historyadmin'));assert.equal(login.status,200);
 const loginData=(await login.json()).data;csrf=loginData.csrfToken;
 cookie=login.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
 const before=await summary();
 docker(['restart','--time','15',target]);
 const deadline=Date.now()+60000;let afterWeb;
 do {afterWeb=inspect(target);if(afterWeb.State.Health?.Status==='healthy')break;await new Promise(r=>setTimeout(r,500))}while(Date.now()<deadline);
 assert.equal(afterWeb.State.Health?.Status,'healthy');assert.equal(afterWeb.Id,beforeWeb.Id);
 assert.notEqual(afterWeb.State.StartedAt,beforeWeb.State.StartedAt);
 const session=await request('/dtab/auth/session');assert.equal(session.status,200);
 const sessionData=(await session.json()).data;assert.equal(sessionData.authenticated,true);
 assert.equal(sessionData.user.userId,loginData.user.userId);
 const home=await request('/');assert.equal(home.status,200);
 const after=await summary();assert.deepEqual(after,before,'Stable business data must survive web restart unchanged');
 const protectedAfter=Object.fromEntries(protectedNames.map(name=>[name,fingerprint(inspect(name))]));
 assert.deepEqual(protectedAfter,protectedBefore);
 const report={timestamp:new Date().toISOString(),origin:instance.origin,passed:true,webRestartTested:true,postgresRestartTested:false,
  container:target,containerId:afterWeb.Id,imageId:afterWeb.Image,beforeStartedAt:beforeWeb.State.StartedAt,afterStartedAt:afterWeb.State.StartedAt,
  sameSessionAfterRestart:true,homepageStatus:home.status,stableTables:after,protectedContainersUnchanged:protectedAfter,
  sessionAndLoginBookkeepingExcludedFromHashes:true,browserVerified:false,ephemeralConversionTasksExpectedToSurvive:false};
 await writeFile(new URL('artifacts/itab-2.3.31/history-web-restart.json',root),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,stableTablesCompared:stable.length,sameSessionAfterRestart:true,protectedContainersUnchanged:true,postgresRestartTested:false}));
}finally{
 try{if(cookie){const logout=await request('/dtab/auth/logout','POST',{});assert.equal(logout.status,200)}}
 finally{await pool.end()}
}
