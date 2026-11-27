// Capture/verify the real 18149 increment. GET/download only, apart from this
// script's ordinary login/logout sessions. No account/content/settings writes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),artifacts=new URL('artifacts/itab-2.3.31/',root),state=new URL('runtime/history2331/',root);
const mode=process.argv[2];assert.ok(['capture','verify'].includes(mode)&&process.argv.length===3);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_\d+_[a-f0-9]{6}$/);
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool(config.poolOptions),origin=config.origin;
const tables=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','public_websites','site_settings'];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function snapshot(){
 const db=await pool.connect();
 try{await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const result={};
  for(const name of tables){const rows=(await db.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;result[name]={count:rows.length,sha256:hash(JSON.stringify(rows))};}
  return result;
 }finally{await db.query('ROLLBACK');db.release();}
}
function docker(args){const r=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(r.status,0,'Docker metadata check failed');return r.stdout;}
function containers(){
 const names=docker(['ps','-a','--format','{{.Names}}']).trim().split(/\r?\n/).filter(Boolean),result={};
 for(const name of names){if(name==='ddlitab-history2331-web')continue;const c=JSON.parse(docker(['inspect',name]))[0];result[name]={id:c.Id,image:c.Image,startedAt:c.State.StartedAt,running:c.State.Running};}
 return result;
}
async function files(){const result={};for(const relative of ['runtime/local2331/config.json','runtime/local2331/accounts.json','runtime/history2331/config.json','runtime/history2331/accounts.json'])result[relative]=hash(await readFile(new URL(relative,root)));return result;}
async function publicCatalog(){const r=await fetch(origin+'/website/list?type=ai&name=DeepSeek&size=100',{redirect:'error'});assert.equal(r.status,200);const bytes=Buffer.from(await r.arrayBuffer());return {sha256:hash(bytes),count:JSON.parse(bytes).count};}
async function digest(stream){const h=createHash('sha256');let size=0;for await(const bytes of stream){size+=bytes.byteLength;h.update(bytes);}return {size,sha256:h.digest('hex')};}
const sessions=[];
try{
 if(mode==='capture'){
  const report={checkedAt:new Date().toISOString(),database:instance.database,tables:await snapshot(),protectedContainers:containers(),privateFileHashes:await files(),publicCatalog:await publicCatalog()};
  await writeFile(new URL('admin-modules-before.json',artifacts),JSON.stringify(report,null,2)+'\n');console.log({captured:true,tables:Object.keys(report.tables).length,websites:report.tables.public_websites.count});
 }else{
  const before=JSON.parse(await readFile(new URL('admin-modules-before.json',artifacts),'utf8'));assert.equal(before.database,instance.database);
  const accounts=JSON.parse(await readFile(new URL('accounts.json',state),'utf8'));
  async function login(username){
   const account=accounts.find(a=>a.username===username);assert.ok(account);
   const r=await fetch(origin+'/dtab/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify(account),redirect:'error'});assert.equal(r.status,200);
   const data=(await r.json()).data,cookie=r.headers.getSetCookie().find(c=>c.startsWith(instance.cookieName+'=')).split(';')[0];
   const client=async(path,method='GET',body)=>fetch(origin+path,{method,redirect:'error',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':data.csrfToken},...(body===undefined?{}:{body:JSON.stringify(body)})});sessions.push(client);return client;
  }
  const admin=await login('historyadmin'),friend=await login('historyfriend');
  async function list(params){const r=await admin('/dtab/admin/websites?'+new URLSearchParams(params));assert.equal(r.status,200);return (await r.json()).data;}
  const queries=[{}, {status:'published'}, {status:'unpublished'}, {category:'popular-only'}, {category:'ai',status:'published'}, {category:'music',q:'虎牙'}, {category:'entertainment',q:'虎牙'}, {q:'https://'}, {q:'DeepSeek'}, {q:'%'}, {q:'_'}];
  for(const q of queries){
   const actual=await list(q),values=[q.category||'',q.q||'',q.status||'all'];
   const expected=Number((await pool.query("SELECT count(*) AS n FROM aitab_lite.public_websites WHERE ($1='' OR CASE WHEN $1='popular-only' THEN cardinality(categories)=0 ELSE $1=ANY(categories) END) AND ($2='' OR position(lower($2) in lower(name||' '||url||' '||description))>0) AND ($3='all' OR published=($3='published'))",values)).rows[0].n);
   assert.equal(actual.total,expected);assert.equal(actual.items.length,Math.min(20,expected));assert.equal(actual.pageSize,20);
  }
  const all=await list({}),first=await list({page:'1'}),second=await list({page:'2'}),last=await list({page:'10000'});
  assert.equal(all.total,before.tables.public_websites.count);assert.equal(new Set([...first.items,...second.items].map(r=>r.id)).size,40);assert.equal(last.page,Math.ceil(all.total/20));
  assert.equal((await list({q:'DDLI-NO-MATCH-1793609',page:'3'})).page,1);
  for(const query of ['page=0','pageSize=101','category=not-real','status=bad'])assert.equal((await admin('/dtab/admin/websites?'+query)).status,400);
  const backupResponse=await admin('/dtab/admin/backups');assert.equal(backupResponse.status,200);const catalog=(await backupResponse.json()).data;
  const downloaded=[];
  for(const [source,directory]of [['scheduled','scheduled-backups'],['manual','backups']]){
   assert.equal(catalog.sources[source].available,true);
   const dir=new URL(directory+'/',state),expected=[];
   for(const e of await readdir(dir,{withFileTypes:true}))if(e.isFile()&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.dump$/.test(e.name))expected.push(e.name);
   assert.deepEqual(catalog.items.filter(r=>r.source===source).map(r=>r.name).sort(),expected.sort());
   const item=catalog.items.find(r=>r.source===source);assert.ok(item);
   const path='/dtab/admin/backups/'+source+'/'+encodeURIComponent(item.name);
   const r=await admin(path);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'application/octet-stream');assert.match(r.headers.get('content-disposition'),/attachment/);assert.equal(r.headers.get('cache-control'),'no-store');
   const actual=await digest(r.body),file=new URL(item.name,dir),expectedFile=await digest(createReadStream(file));
   assert.deepEqual(actual,expectedFile);assert.equal(actual.size,item.size);assert.equal(r.headers.get('content-length'),String(item.size));
   assert.equal((await fetch(origin+path)).status,401);assert.equal((await friend(path)).status,403);
   downloaded.push({source,name:item.name,...actual});
  }
  assert.equal(catalog.scheduledLastSuccess.status,'recorded');
  const success=Number((await readFile(new URL('scheduled-backups/last-success',state),'utf8')).trim());assert.equal(catalog.scheduledLastSuccess.at,new Date(success*1000).toISOString());
  for(const path of ['/dtab/admin/backups','/dtab/admin/websites']){assert.equal((await fetch(origin+path)).status,401);assert.equal((await friend(path)).status,403);}
  for(const path of ['/dtab/admin/backups/manual/last-success','/dtab/admin/backups/manual/file.dump.sha256','/dtab/admin/backups/manual/..%2Fconfig.dump','/dtab/admin/backups/unknown/file.dump'])assert.equal((await admin(path)).status,404);
  assert.equal((await admin('/dtab/admin/backups','POST',{})).status,405);
  const users=await admin('/dtab/admin/users');assert.equal(users.status,200);assert.equal((await users.json()).data.length,before.tables.members.count);
  const web=JSON.parse(docker(['inspect','ddlitab-history2331-web']))[0];
  assert.equal(web.Config.User,'999:999');
  for(const target of ['/run/ddlitab/backups/scheduled','/run/ddlitab/backups/manual']){const m=web.Mounts.find(m=>m.Destination===target);assert.ok(m);assert.equal(m.RW,false);}
  assert.ok(!web.Mounts.some(m=>/docker\.sock/.test(m.Destination)));assert.equal(web.State.Health.Status,'healthy');
  for(const client of sessions)assert.equal((await client('/dtab/auth/logout','POST',{})).status,200);sessions.length=0;
  const after=await snapshot();assert.deepEqual(after,before.tables);assert.deepEqual(await files(),before.privateFileHashes);assert.deepEqual(containers(),before.protectedContainers);assert.deepEqual(await publicCatalog(),before.publicCatalog);
  const report={checkedAt:new Date().toISOString(),database:instance.database,origin,passed:true,actualHttp:true,queryCases:queries.length,serverPaginationAndClamping:true,multipleCategoryMembership:true,permissionChecks:{anonymousRead:401,ordinaryRead:403,traversalAndSidecars:404,backupWrites:405},backupsListed:catalog.items.length,scheduledLastSuccess:catalog.scheduledLastSuccess,downloads:downloaded,downloadedArchiveCopiesSaved:false,before:before.tables,after,elevenStableTablesUnchanged:true,privateFilesUnchanged:true,protectedContainersUnchanged:true,publicCatalogUnchanged:true,backupMountsReadOnly:true,webUsesBackupNonRootUid:true,noSchemaMigration:true,noRestoreExecuted:true,scope:'Current live admin queries and two exact streamed downloads only; mutations tested separately in a fresh synthetic database. User acceptance remains pending.'};
  await writeFile(new URL('admin-modules-http.json',artifacts),JSON.stringify(report,null,2)+'\n');console.log({passed:true,queryCases:queries.length,backupsListed:catalog.items.length,downloadsVerified:downloaded.length,unchangedTables:tables.length,protectedContainersUnchanged:true});
 }
}finally{
 for(const client of sessions)await client('/dtab/auth/logout','POST',{}).catch(()=>{});
 await pool.end();
}
