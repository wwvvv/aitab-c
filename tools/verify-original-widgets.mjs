// Real 18149 read-only HTTP checks; only ordinary test login/logout writes.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),hash=b=>createHash('sha256').update(b).digest('hex');
const baseline=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/widget-import-result.json',root))),snapshot=JSON.parse(await readFile(new URL(baseline.sourceSnapshot,root)));
const config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root)))),instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root)));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,baseline.database);assert.equal(instance.database,baseline.database);
const origin=config.origin,require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
const clients=[];const report={checkedAt:new Date().toISOString(),database:instance.database,passed:false,actualHttp:true};
async function get(path){const r=await fetch(origin+path);assert.equal(r.status,200,path);return r.json();}
try{

 const publication=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/widgets-publication.json',root))),allowed=new Set(publication.published.map(r=>r.id));
 const expected=snapshot.items.filter(i=>allowed.has(i.original._id)).sort((a,b)=>a.originalRank-b.originalRank),checks=[];
 const categories=['','efficiency','tool','develop','design','ideas','game','others'];
 for(const category of categories){
  const wanted=expected.filter(i=>!category||i.categories.includes(category)),collected=[];
  for(let page=1;page<=Math.max(1,Math.ceil(wanted.length/12));page++){
   const result=await get('/widget/list?'+new URLSearchParams({category,page:String(page)}));assert.equal(result.count,wanted.length);collected.push(...result.data);
  }
  assert.deepEqual(collected.map(r=>r._id),wanted.map(i=>i.original._id));
  for(const row of collected){const original=expected.find(i=>i.original._id===row._id);assert.deepEqual(row,{...original.original,name:original.original.name.trim(),description:(original.original.description||'').trim(),src:original.original.src||'',categorys:original.categories});}
  checks.push({category:category||'all',count:collected.length,exactFieldsAndOrder:true});
 }
 const hot=await get('/widget/list?sortKey=downloadCount&size=50');assert.deepEqual(hot.data.map(r=>r._id),[...expected].sort((a,b)=>(b.original.downloadCount||0)-(a.original.downloadCount||0)||a.originalRank-b.originalRank).map(i=>i.original._id));
 for(let i=0;i<3;i++){const random=await get('/widget/random?size=6');assert.equal(random.data.length,6);assert.equal(new Set(random.data.map(r=>r._id)).size,6);assert.ok(random.data.every(r=>allowed.has(r._id)));}
 assert.equal((await fetch(origin+'/dtab/admin/apps')).status,401);
 const accounts=JSON.parse(await readFile(new URL('runtime/history2331/accounts.json',root)));
 async function login(username){const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(accounts.find(a=>a.username===username))});assert.equal(r.status,200);const data=(await r.json()).data,cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];const client=(path,method='GET')=>fetch(origin+path,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':data.csrfToken}});clients.push(client);return client;}
 const admin=await login('historyadmin'),friend=await login('historyfriend');

 assert.equal((await friend('/dtab/admin/apps')).status,403);
 const adminList=async q=>{const r=await admin('/dtab/admin/apps?kind=native&'+q);assert.equal(r.status,200);return (await r.json()).data;};
 assert.equal((await adminList('')).total,45);assert.equal((await adminList('status=published')).total,25);assert.equal((await adminList('status=unpublished')).total,20);
 assert.equal((await adminList('featured=yes')).total,25);assert.equal((await adminList('q=PDF')).items[0].published,false);
 assert.equal((await adminList('page=999')).page,3);assert.equal((await adminList('q=ddli-no-match&page=9')).page,1);
 assert.equal((await admin('/dtab/admin/apps','POST')).status,405);
 for(const q of ['category=bad','size=51','page=0'])assert.equal((await fetch(origin+'/widget/list?'+q)).status,400);
 const after={};for(const name of Object.keys(baseline.before)){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;after[name]={count:rows.length,sha256:hash(JSON.stringify(rows))};}assert.deepEqual(after,baseline.before);
 for(const [file,digest]of Object.entries(baseline.privateFileHashes))assert.equal(hash(await readFile(new URL(file,root))),digest);
 for(const[name,expected]of Object.entries(baseline.protectedContainers)){const r=spawnSync('docker',['inspect',name],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0);const c=JSON.parse(r.stdout)[0];assert.deepEqual({id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running},expected);}
 Object.assign(report,{passed:true,checks,recommendationsOnlyPublished:true,pdfDeferred:true,originalPayloadPreserved:true,adminReadAndFilters:true,anonymousDenied:true,ordinaryUserDenied:true,twelveStableTablesUnchanged:true,privateFilesUnchanged:true,protectedContainersUnchanged:true,before:baseline.before,after});
}finally{for(const client of clients)assert.equal((await client('/dtab/auth/logout','POST')).status,200);await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/widgets-http.json',root),JSON.stringify(report,null,2));}
console.log({passed:report.passed,exactCatalogChecks:report.checks.length,personalDataUnchanged:true,protectedContainersUnchanged:true});

