// Local 18149 only. Backup, stage unpublished, verify, publish in one transaction.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
import {parseWallpaper,wallpaperCategories} from '../source/webos/ddli-lite/src/wallpaper-contract.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root),hash=b=>createHash('sha256').update(b).digest('hex');
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state)))),instance=JSON.parse(await readFile(new URL('instance.json',state)));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_\d+_[a-f0-9]{6}$/);
const current=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/wallpaper-import/current-snapshot.json',root)));
assert.match(current.snapshot,/^artifacts\/itab-2\.3\.31\/wallpaper-import\/snapshot-\d+\/snapshot\.json$/);
const bytes=await readFile(new URL(current.snapshot,root)),snapshot=JSON.parse(bytes);
assert.deepEqual(snapshot.categories,wallpaperCategories);
const items=snapshot.items.map(i=>({id:i.original._id,...parseWallpaper({name:i.original.name||'',raw:i.original.raw,thumb:i.original.thumb,categories:i.categories,published:false}),latest_rank:i.latestRank,hot_rank:i.hotRank}));
assert.equal(items.length,current.count);assert.equal(new Set(items.map(i=>i.id)).size,items.length);
const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root)));
assert.equal(owner.container,'ddlitab-2331-pg');assert.equal(owner.volume,'ddlitab-2331-pg-data');
function docker(args){const r=spawnSync('docker',args,{windowsHide:true,maxBuffer:64e6,timeout:120000});assert.equal(r.status,0,'Docker operation failed: '+args[0]);return r.stdout;}
const container=JSON.parse(docker(['inspect',owner.container]))[0];assert.equal(container.Config.Labels.project,'ddlitab-2331');assert.ok(container.Mounts.some(m=>m.Name===owner.volume));
assert.deepEqual(container.HostConfig.PortBindings['5432/tcp'],[{HostIp:'127.0.0.1',HostPort:'15439'}]);
const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,user:'postgres',password:owner.adminPassword});
const stable=['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','public_websites','site_settings'];
async function personalSnapshot(db){const result={};for(const table of stable){const rows=(await db.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+table+' t ORDER BY to_jsonb(t)::text')).rows;result[table]={count:rows.length,sha256:hash(JSON.stringify(rows))};}return result;}
const run=new Date().toISOString().replace(/[^0-9]/g,''),report={timestamp:new Date().toISOString(),database:instance.database,sourceSnapshot:current.snapshot,sourceSha256:hash(bytes),passed:false};
const db=await pool.connect();
try{
 const names=docker(['ps','-a','--format','{{.Names}}']).toString().trim().split(/\r?\n/),protectedContainers={};
 for(const name of names.filter(n=>n!=='ddlitab-history2331-web')){const c=JSON.parse(docker(['inspect',name]))[0];protectedContainers[name]={id:c.Id,startedAt:c.State.StartedAt,running:c.State.Running};}
 report.protectedContainers=protectedContainers;report.privateFileHashes={};
 for(const file of ['runtime/local2331/config.json','runtime/local2331/accounts.json','runtime/history2331/config.json','runtime/history2331/accounts.json'])report.privateFileHashes[file]=hash(await readFile(new URL(file,root)));
 const backup=docker(['exec',owner.container,'pg_dump','-U','postgres','-d',instance.database,'-Fc','--no-owner','--no-acl']);
 report.backupPath='runtime/history2331/backups/before-wallpapers-'+run+'.dump';await mkdir(new URL('backups/',state),{recursive:true});await writeFile(new URL(report.backupPath,root),backup,{flag:'wx',mode:0o600});report.backupBytes=backup.length;
 await db.query('BEGIN');report.before=await personalSnapshot(db);
 if(!(await db.query("SELECT to_regclass('aitab_lite.public_wallpapers') AS existing")).rows[0].existing){const sql=await readFile(new URL('source/webos/ddli-lite/migrations/009-public-wallpapers.sql',root),'utf8');await db.query(sql.replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''));await db.query('GRANT SELECT,INSERT,UPDATE ON aitab_lite.public_wallpapers TO ddlitab_runtime');}
 const previous=(await db.query('SELECT * FROM aitab_lite.public_wallpapers ORDER BY id')).rows,existing=new Set(previous.map(r=>r.id));
 const inserted=[];
 for(const i of items){if(existing.has(i.id))continue;await db.query('INSERT INTO aitab_lite.public_wallpapers(id,name,raw,thumb,categories,latest_rank,hot_rank,published) VALUES($1,$2,$3,$4,$5,$6,$7,false)',[i.id,i.name,i.raw,i.thumb,i.categories,i.latest_rank,i.hot_rank]);inserted.push(i.id);}
 const records=(await db.query('SELECT * FROM aitab_lite.public_wallpapers ORDER BY id')).rows,byId=new Map(records.map(r=>[r.id,r]));
 assert.deepEqual(records.filter(r=>existing.has(r.id)),previous,'Existing records, including later edits, must stay unchanged');
 for(const i of items.filter(i=>inserted.includes(i.id)))assert.deepEqual(byId.get(i.id),{...i,first_published_at:null});
 // On a fresh import verify BOTH orders and every category before publication.
 if(inserted.length===items.length){
  for(const list of snapshot.lists){const actual=records.filter(r=>inserted.includes(r.id)&&(!list.category||r.categories.includes(list.category))).sort((a,b)=>a[list.sortKey==='useTotal'?'hot_rank':'latest_rank']-b[list.sortKey==='useTotal'?'hot_rank':'latest_rank']).map(r=>r.id);assert.deepEqual(actual,list.ids,'Original order/category mismatch: '+list.category+'/'+list.sortKey);}
 }
 assert.equal((await db.query('SELECT count(*) AS n FROM aitab_lite.public_wallpapers WHERE id=ANY($1::text[]) AND published',[inserted])).rows[0].n,'0');
 report.verifiedBeforePublication=true;
 await db.query('UPDATE aitab_lite.public_wallpapers SET published=true WHERE id=ANY($1::text[])',[inserted]);
 report.after=await personalSnapshot(db);assert.deepEqual(report.after,report.before);
 await db.query('COMMIT');Object.assign(report,{passed:true,inserted:inserted.length,alreadyPresent:items.length-inserted.length,allNewRowsPublished:true,personalTablesUnchanged:true});
}catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/wallpaper-import/import-'+run+'.json',root),JSON.stringify(report,null,2));if(report.passed)await writeFile(new URL('artifacts/itab-2.3.31/wallpaper-import-result.json',root),JSON.stringify(report,null,2));}
console.log({passed:report.passed,inserted:report.inserted,alreadyPresent:report.alreadyPresent,verifiedBeforePublication:true,personalTablesUnchanged:true});
