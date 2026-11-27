// Real HTTP + PG checks for the local public library. Synthetic rows are left
// unpublished, not deleted; existing personal/business rows are read only.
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
const stable=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','site_settings'];
async function snapshot(){const result={};for(const name of stable){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;result[name]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}return result;}
async function login(account){
 const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(account)});assert.equal(r.status,200);const data=(await r.json()).data;
 const cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
 return async(path,method='GET',body,csrf=true)=>{const r=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1',...(csrf?{'X-Dtab-CSRF':data.csrfToken}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error'});return {status:r.status,body:await r.json()};};
}
async function publicList(query=''){const r=await fetch(origin+'/website/list?'+query,{redirect:'error'});assert.equal(r.status,200);const data=await r.json();assert.equal(data.provenance,'DDLI public website library');return data;}
let admin,friend;const fixtures=[],report={timestamp:new Date().toISOString(),origin,database:instance.database,passed:false,actualHttp:true};
try{
 const before=await snapshot();admin=await login(accounts[0]);friend=await login(accounts[1]);
 const template={name:'DDLI 公共库 HTTP 验收 A',url:'https://example.com/',icon:'',category:'education',description:'合成测试数据，不是正式推荐',sortOrder:20,published:false};
 const anonymous=await fetch(origin+'/dtab/admin/websites');assert.equal(anonymous.status,401);
 assert.equal((await friend('/dtab/admin/websites')).status,403);assert.equal((await friend('/dtab/admin/websites','POST',template)).status,403);
 assert.equal((await admin('/dtab/admin/websites','POST',template,false)).status,403);
 assert.equal((await admin('/dtab/admin/websites','POST',{...template,url:'javascript:alert(1)'})).status,400);
 report.permissionChecks={anonymous:401,ordinaryRead:403,ordinaryWrite:403,missingCsrf:403,unsafeUrl:400};
 for(const value of [template,{...template,name:'DDLI 公共库 HTTP 验收 B',sortOrder:10}]){const r=await admin('/dtab/admin/websites','POST',value);assert.equal(r.status,200);fixtures.push({id:r.body.data.id,value});}
 const query='name='+encodeURIComponent('DDLI 公共库 HTTP 验收');assert.equal((await publicList(query)).data.length,0);
 async function save(f,patch){f.value={...f.value,...patch};assert.equal((await admin('/dtab/admin/websites/'+f.id,'PUT',f.value)).status,200);}
 for(const f of fixtures)await save(f,{published:true});
 let list=await publicList(query+'&type=education');assert.deepEqual(list.data.map(v=>v._id),[fixtures[1].id,fixtures[0].id]);assert.equal(list.count,2);
 await save(fixtures[0],{name:'DDLI 公共库 HTTP 验收 A 已编辑',sortOrder:5});
 list=await publicList(query);assert.deepEqual(list.data.map(v=>v._id),[fixtures[0].id,fixtures[1].id]);
 assert.equal((await publicList(query+'&size=1&page=2')).data[0]._id,fixtures[1].id);
 await save(fixtures[0],{category:'tech'});assert.equal((await publicList(query+'&type=education')).data[0]._id,fixtures[1].id);
 assert.equal((await publicList('name='+encodeURIComponent('HTTP 验收 A 已编辑')+'&type=tech')).data[0]._id,fixtures[0].id);
 for(const f of fixtures)await save(f,{published:false});
 assert.equal((await publicList(query)).count,0);
 const after=await snapshot();assert.deepEqual(after,before);
 Object.assign(report,{passed:true,createEditCategorySearchSortPagingAndUnpublish:true,nativeCountAndCardContract:true,existingBusinessTablesUnchanged:true,before,after,fixtures:fixtures.map(f=>({id:f.id,name:f.value.name,published:false})),browserVerified:false});
}finally{
 if(admin){for(const f of fixtures)if(f.value.published)await admin('/dtab/admin/websites/'+f.id,'PUT',{...f.value,published:false});await admin('/dtab/auth/logout','POST',{});}
 if(friend)await friend('/dtab/auth/logout','POST',{});
 await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/websites-http.json',root),JSON.stringify(report,null,2)+'\n');
}
console.log({passed:report.passed,permissions:report.permissionChecks,existingBusinessTablesUnchanged:report.existingBusinessTablesUnchanged,fixturesLeftUnpublished:fixtures.length});
