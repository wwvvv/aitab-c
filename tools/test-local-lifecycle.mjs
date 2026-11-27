import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createAuth} from '../source/webos/ddli-lite/src/auth.mjs';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));const {Pool}=require('pg');
const root=new URL('../',import.meta.url);
const config=JSON.parse(await readFile(new URL('runtime/local2331/config.json',root),'utf8'));
const parsed=buildConfig(config);
assert.equal(parsed.poolOptions.database,'ddli_lite_2331');assert.equal(parsed.poolOptions.port,15439);assert.equal(parsed.poolOptions.host,'127.0.0.1');
const accounts=JSON.parse(await readFile(new URL('runtime/local2331/accounts.json',root),'utf8'));
const pool=new Pool(parsed.poolOptions), auth=createAuth({pool});const origin=config.DDLI_LITE_ORIGIN;
const sessions=[];let original,latestRevision;const report={};
async function call(route,{method='GET',data,session}={}){
 const headers={'X-Dtab-Client':'newtab-v1',Origin:origin};if(data!==undefined)headers['Content-Type']='application/json';
 if(session){headers.Cookie=session.cookie;headers['X-Dtab-CSRF']=session.csrf;}
 const response=await fetch(origin+route,{method,headers,...(data===undefined?{}:{body:JSON.stringify(data)})});
 return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function login(account){const result=await call('/dtab/auth/login',{method:'POST',data:account});assert.equal(result.status,200);assert.match(result.cookie,/^ddlitab2331_session=/);const session={cookie:result.cookie,csrf:result.body.data.csrfToken};sessions.push(session);return session;}
try{
 const a=await login(accounts[0]), b=await login(accounts[1]);
 const da=await call('/dtab/desktop',{session:a}), db=await call('/dtab/desktop',{session:b});
 assert.equal(da.status,200);assert.equal(db.status,200);original=db.body.data.desktop;
 const next=structuredClone(original);next.baseConfig.ddliIsolationProbe='friend-only-'+Date.now();
 const saved=await call('/dtab/desktop',{session:b,method:'PUT',data:{expectedRevision:db.body.data.revision,desktop:next}});assert.equal(saved.status,200);latestRevision=saved.body.data.revision;
 assert.equal((await call('/dtab/desktop',{session:b})).body.data.desktop.baseConfig.ddliIsolationProbe,next.baseConfig.ddliIsolationProbe);
 assert.deepEqual((await call('/dtab/desktop',{session:a})).body.data.desktop,da.body.data.desktop);report.userIsolation=true;
 const conflict=await call('/dtab/desktop',{session:b,method:'PUT',data:{expectedRevision:db.body.data.revision,desktop:original}});assert.equal(conflict.status,409);report.staleWriteRejected=true;
 await auth.disable(accounts[1].username);
 assert.equal((await call('/dtab/auth/session',{session:b})).status,401);
 assert.equal((await call('/dtab/desktop',{session:b})).status,401);
 assert.equal((await call('/dtab/desktop',{session:b,method:'PUT',data:{expectedRevision:latestRevision,desktop:original}})).status,401);report.disabledSessionRejected=true;
 await pool.query('UPDATE aitab_lite.members SET disabled=false WHERE id=$1',[accounts[1].username]);
 assert.equal((await call('/dtab/auth/session',{session:b})).status,401);report.restoreDoesNotReviveSession=true;
 const fresh=await login(accounts[1]);assert.equal((await call('/dtab/desktop',{session:fresh})).body.data.desktop.baseConfig.ddliIsolationProbe,next.baseConfig.ddliIsolationProbe);report.disabledDataPreserved=true;
 const restored=await call('/dtab/desktop',{session:fresh,method:'PUT',data:{expectedRevision:latestRevision,desktop:original}});assert.equal(restored.status,200);original=undefined;
}finally{
 await pool.query('UPDATE aitab_lite.members SET disabled=false WHERE id=$1',[accounts[1].username]);
 if(original){const fresh=await login(accounts[1]);const current=await call('/dtab/desktop',{session:fresh});const restored=await call('/dtab/desktop',{session:fresh,method:'PUT',data:{expectedRevision:current.body.data.revision,desktop:original}});assert.equal(restored.status,200);}
 for(const session of sessions)await call('/dtab/auth/logout',{session,method:'POST'});
 await pool.end();
}
await writeFile(new URL('artifacts/itab-2.3.31/database-lifecycle.json',root),JSON.stringify({timestamp:new Date().toISOString(),...report,browserVerified:false},null,2));console.log(report);
