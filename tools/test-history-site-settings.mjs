// Temporary site configuration only; restore the pre-test values in finally.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);
const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8')),origin=config.origin;
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
const stable=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','public_websites'];
async function snapshot(){const value={};for(const name of stable){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;value[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return value;}
async function login(username){
 const account=accounts.find(a=>a.username===username);assert.ok(account);
 const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(account)});assert.equal(r.status,200);const data=(await r.json()).data;
 const cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
 return async(path,method='GET',body,csrf=true)=>{const r=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',...(csrf?{'X-Dtab-CSRF':data.csrfToken}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});return {status:r.status,body:await r.json()};};
}
let admin,friend,baseline,changed=false;
const report={checkedAt:new Date().toISOString(),origin,database:instance.database,passed:false,actualHttp:true};
try{
 const before=await snapshot();admin=await login('historyadmin');friend=await login('historyfriend');
 baseline=(await admin('/dtab/admin/settings')).body.data;
 const value={name:'DDLI 网站设置 HTTP 验收',icon:origin+'/icon/icon_192.png',description:'仅测试网站说明，不添加首页内容',helpUrl:origin+'/favicon.ico?test=help',contactUrl:origin+'/icon/icon_192.png?test=contact'};
 const save={expectedRevision:Number(baseline.revision),siteBasics:value};
 assert.equal((await fetch(origin+'/dtab/admin/settings')).status,401);
 assert.equal((await friend('/dtab/admin/settings')).status,403);
 assert.equal((await friend('/dtab/admin/settings','PUT',save)).status,403);
 assert.equal((await admin('/dtab/admin/settings','PUT',save,false)).status,403);
 assert.equal((await admin('/dtab/admin/settings','PUT',{...save,siteBasics:{...value,icon:'javascript:alert(1)'}})).status,400);
 assert.equal((await admin('/dtab/admin/settings','PUT',save)).status,200);changed=true;
 assert.equal((await admin('/dtab/admin/settings','PUT',save)).status,409);
 const publicResponse=await fetch(origin+'/dtab/site-settings');assert.equal(publicResponse.status,200);
 assert.equal(publicResponse.headers.get('cache-control'),'no-store');const publicValue=await publicResponse.json();
 assert.deepEqual(publicValue,{code:200,data:value});
 for(const [p,key]of [['help','helpUrl'],['contact','contactUrl']]){
  const r=await fetch(origin+'/dtab/site/'+p+'?userId=not-forwarded',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),value[key]);
 }
 const afterSettings=(await admin('/dtab/admin/settings')).body.data;
 assert.deepEqual(afterSettings.default_desktop,baseline.default_desktop);assert.equal(afterSettings.registration_open,baseline.registration_open);
 report.permissions={anonymousRead:401,ordinaryRead:403,ordinaryWrite:403,missingCsrf:403,invalidUrl:400,staleRevision:409};
 report.before=before;report.siteFieldsSavedAndPublicRead=true;
}finally{
 if(admin&&baseline&&changed){
  const current=(await admin('/dtab/admin/settings')).body.data;
  const r=await admin('/dtab/admin/settings','PUT',{expectedRevision:Number(current.revision),siteBasics:baseline.site_basics});assert.equal(r.status,200);
  const restored=(await admin('/dtab/admin/settings')).body.data;
  assert.deepEqual(restored.site_basics,baseline.site_basics);assert.equal(restored.registration_open,baseline.registration_open);assert.deepEqual(restored.default_desktop,baseline.default_desktop);
  report.configurationRestored=true;
 }
 if(admin)await admin('/dtab/auth/logout','POST',{});if(friend)await friend('/dtab/auth/logout','POST',{});
 const after=await snapshot();if(report.before)assert.deepEqual(after,report.before);
 Object.assign(report,{after,personalAndPublicWebsiteTablesUnchanged:!!report.before});
 await pool.end();report.passed=Boolean(report.configurationRestored&&report.siteFieldsSavedAndPublicRead);
 await writeFile(new URL('artifacts/itab-2.3.31/site-settings-http.json',root),JSON.stringify(report,null,2)+'\n');
}
console.log({passed:report.passed,permissions:report.permissions,configurationRestored:report.configurationRestored,personalAndPublicWebsiteTablesUnchanged:report.personalAndPublicWebsiteTablesUnchanged});
