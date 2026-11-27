// Real 18149 read-only HTTP checks; only ordinary test login/logout writes.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),hash=b=>createHash('sha256').update(b).digest('hex');
const baseline=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/wallpaper-import-result.json',root))),snapshot=JSON.parse(await readFile(new URL(baseline.sourceSnapshot,root)));
const config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root)))),instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root)));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,baseline.database);assert.equal(instance.database,baseline.database);
const origin=config.origin,require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
const clients=[];const report={checkedAt:new Date().toISOString(),database:instance.database,passed:false,actualHttp:true};
async function get(path){const r=await fetch(origin+path);assert.equal(r.status,200,path);return r.json();}
try{
 const expected=new Map(snapshot.items.map(i=>[i.original._id,i.original])),checks=[];
 assert.deepEqual((await get('/wallpaper/main-category')).data,snapshot.categories);
 for(const list of snapshot.lists){
  const collected=[];for(let page=1;page<=Math.ceil(list.count/100);page++){
   const body=await get('/wallpaper/list?'+new URLSearchParams({category:list.category,sortKey:list.sortKey,page:String(page),size:'100'}));assert.equal(body.count,list.count);
   for(const row of body.data){assert.deepEqual({...row,name:row.name||''},{...expected.get(row._id),name:expected.get(row._id).name||''});collected.push(row._id);}
  }
  assert.deepEqual(collected,list.ids);checks.push({category:list.category||'all',sortKey:list.sortKey,count:collected.length,exactOrderAndFields:true});
 }
 const batch1=await get('/wallpaper/list?sortKey=random&_t=1793609407159'),batch2=await get('/wallpaper/list?sortKey=random&_t=1793609407159&page=2');
 assert.equal(batch1.data.length,16);assert.deepEqual(await get('/wallpaper/list?sortKey=random&_t=1793609407159'),batch1);
 assert.equal(new Set([...batch1.data,...batch2.data].map(r=>r._id)).size,32);
 const changed=await get('/wallpaper/list?sortKey=random&_t=1793609407160');assert.notDeepEqual(changed.data,batch1.data);
 const random=await get('/wallpaper/random');assert.ok(snapshot.items.some(i=>i.original.raw===random.data));
 assert.equal((await fetch(origin+'/dtab/admin/wallpapers')).status,401);
 const accounts=JSON.parse(await readFile(new URL('runtime/history2331/accounts.json',root)));
 async function login(username){const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(accounts.find(a=>a.username===username))});assert.equal(r.status,200);const data=(await r.json()).data,cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];const client=(path,method='GET')=>fetch(origin+path,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':data.csrfToken}});clients.push(client);return client;}
 const admin=await login('historyadmin'),friend=await login('historyfriend');
 assert.equal((await friend('/dtab/admin/wallpapers')).status,403);
 for(const query of ['', '?category=nature','?category=art','?q=wallspic','?status=unpublished','?q=no-matching-ddli&page=9','?page=999']){
  const r=await admin('/dtab/admin/wallpapers'+query);assert.equal(r.status,200);const value=(await r.json()).data;
  assert.ok(value.items.length<=20);assert.ok(value.items.every(i=>i.published));if(query.includes('unpublished')||query.includes('no-matching'))assert.equal(value.total,0);
  if(!query)assert.equal(value.total,snapshot.items.length);if(query==='?page=999')assert.equal(value.page,Math.ceil(snapshot.items.length/20));
 }
 for(const q of ['category=bad','size=101','page=0'])assert.equal((await fetch(origin+'/wallpaper/list?'+q)).status,400);
 const after={};for(const name of Object.keys(baseline.before)){const rows=(await pool.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;after[name]={count:rows.length,sha256:hash(JSON.stringify(rows))};}assert.deepEqual(after,baseline.before);
 for(const [file,digest]of Object.entries(baseline.privateFileHashes))assert.equal(hash(await readFile(new URL(file,root))),digest);
 for(const[name,expected]of Object.entries(baseline.protectedContainers)){const r=spawnSync('docker',['inspect',name],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0);const c=JSON.parse(r.stdout)[0];assert.deepEqual({id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running},expected);}
 Object.assign(report,{passed:true,checks,shuffleStableAcrossPages:true,newBatchChanges:true,adminReadAndFilters:true,anonymousDenied:true,ordinaryUserDenied:true,elevenStableTablesUnchanged:true,privateFilesUnchanged:true,protectedContainersUnchanged:true,before:baseline.before,after});
}finally{for(const client of clients)assert.equal((await client('/dtab/auth/logout','POST')).status,200);await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/wallpapers-http.json',root),JSON.stringify(report,null,2));}
console.log({passed:report.passed,exactCatalogChecks:report.checks.length,personalDataUnchanged:true,protectedContainersUnchanged:true});

