// One-time local import from the saved public snapshot. Never updates existing
// records on repeat, never writes user documents, never fetches website URLs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {parseWebsite} from '../source/webos/ddli-lite/src/website-contract.mjs';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),hash=value=>createHash('sha256').update(value).digest('hex');
export function originalWebsiteId(originalId){const h=hash('ddli-original-website:'+originalId);return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);}
export function prepareOriginalWebsites(snapshot){
 const websites=[],excluded=[],normalizations=[];const clean=value=>String(value??'').replace(/\s+/g,' ').trim();
 for(const item of snapshot.websites){
  const raw=item.original;let url=String(raw.url).trim();
  if(/^www\./i.test(url)){url='https://'+url;normalizations.push({originalId:item.originalId,field:'url',reason:'added-https'});}
  if(!/^https?:\/\//i.test(url)){excluded.push({originalId:item.originalId,name:raw.name,url});continue;}
  let name=clean(raw.name);if(!name){name=new URL(url).hostname;normalizations.push({originalId:item.originalId,field:'name',reason:'empty-name-uses-hostname'});}
  const description=clean(raw.description),icon=String(raw.imgSrc||raw.src||'').trim();
  if(name!==raw.name&&raw.name)normalizations.push({originalId:item.originalId,field:'name',reason:'whitespace'});
  if(description!==(raw.description||''))normalizations.push({originalId:item.originalId,field:'description',reason:'whitespace'});
  const categories=item.memberships.filter(m=>m.category).map(m=>m.category),popular=item.memberships.find(m=>m.category==='');assert.ok(popular,'Missing original global order');
  const value=parseWebsite({name,url,icon:icon.startsWith('//')?'https:'+icon:icon,categories,description,sortOrder:popular.rank,published:true});
  // Keep the original hex value, including upstream typos that browsers ignore.
  const backgroundColor=raw.backgroundColor||'';assert.match(backgroundColor,/^(?:|#[0-9a-f]{3,8})$/i);
  websites.push({id:originalWebsiteId(item.originalId),originalId:item.originalId,...value,backgroundColor});
 }
 assert.equal(new Set(websites.map(w=>w.id)).size,websites.length);
 return {websites,excluded,normalizations};
}
async function main(){
 const state=new URL('runtime/history2331/',root),config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8'))),instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
 assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
 const current=JSON.parse(await readFile(new URL('artifacts/itab-2.3.31/website-import/current-snapshot.json',root),'utf8'));assert.equal(current.snapshot,'artifacts/itab-2.3.31/website-import/snapshot-20261102052857762/snapshot.json');
 const bytes=await readFile(new URL(current.snapshot,root)),snapshot=JSON.parse(bytes),prepared=prepareOriginalWebsites(snapshot);assert.equal(snapshot.websites.length,4428);assert.equal(prepared.websites.length,4420);assert.equal(prepared.excluded.length,8);
 const owner=JSON.parse(await readFile(new URL('runtime/local2331/owner.json',root),'utf8'));assert.equal(owner.container,'ddlitab-2331-pg');
 const inspected=spawnSync('docker',['inspect',owner.container],{encoding:'utf8',windowsHide:true});assert.equal(inspected.status,0);assert.equal(JSON.parse(inspected.stdout)[0].Config.Labels.project,'ddlitab-2331');
 const require=createRequire(new URL('source/webos/ddli-lite/package.json',root)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,user:'postgres',password:owner.adminPassword});
 const run=new Date().toISOString().replace(/[^0-9]/g,''),backupPath='runtime/history2331/backups/before-original-websites-'+run+'.dump';
 const report={timestamp:new Date().toISOString(),origin:config.origin,database:instance.database,sourceSnapshot:current.snapshot,sourceSha256:hash(bytes),passed:false,backupPath};
 const db=await pool.connect();
 async function personalSnapshot(){const result={};for(const name of ['administrators','documents','history_receipts','history_snapshots','members','notes_receipts','notes_state','notes_v2','schema_version','site_settings']){const rows=(await db.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+name+' t ORDER BY to_jsonb(t)::text')).rows;result[name]={count:rows.length,sha256:hash(JSON.stringify(rows))};}return result;}
 try{
  const backup=spawnSync('docker',['exec',owner.container,'pg_dump','-U','postgres','-d',instance.database,'-Fc','--no-owner','--no-acl'],{windowsHide:true,maxBuffer:64e6});assert.equal(backup.status,0);await mkdir(new URL('backups/',state),{recursive:true});await writeFile(new URL(backupPath,root),backup.stdout,{flag:'wx',mode:0o600});
  await db.query('BEGIN');const before=await personalSnapshot();
  const oldFields='id,name,url,icon,category,description,sort_order,published';
  const previous=(await db.query('SELECT '+oldFields+' FROM aitab_lite.public_websites ORDER BY id')).rows;
  const existingColumns=(await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='aitab_lite' AND table_name='public_websites'")).rows.map(r=>r.column_name);
  if(!existingColumns.includes('categories')){const sql=await readFile(new URL('source/webos/ddli-lite/migrations/007-website-categories.sql',root),'utf8');await db.query(sql.replace(/^BEGIN;/,'').replace(/COMMIT;\s*$/,''));}
  let inserted=0;
  for(const w of prepared.websites){const r=await db.query('INSERT INTO aitab_lite.public_websites(id,name,url,icon,category,categories,description,sort_order,published,background_color) VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,$9) ON CONFLICT(id) DO NOTHING',[w.id,w.name,w.url,w.icon,w.category,w.categories,w.description,w.sortOrder,w.backgroundColor]);inserted+=r.rowCount;}
  const existingAfter=(await db.query('SELECT '+oldFields+' FROM aitab_lite.public_websites WHERE id=ANY($1::uuid[]) ORDER BY id',[previous.map(r=>r.id)])).rows;assert.deepEqual(existingAfter,previous,'Existing public rows must not be overwritten');
  const imported=(await db.query('SELECT id,name,url,icon,category,categories,description,sort_order,published,background_color FROM aitab_lite.public_websites WHERE id=ANY($1::uuid[])',[prepared.websites.map(w=>w.id)])).rows;assert.equal(imported.length,4420);
  const importedById=new Map(imported.map(w=>[w.id,w]));
  if(inserted===4420)for(const w of prepared.websites)assert.deepEqual(importedById.get(w.id),{id:w.id,name:w.name,url:w.url,icon:w.icon,category:w.category,categories:w.categories,description:w.description,sort_order:w.sortOrder,published:true,background_color:w.backgroundColor});
  const categoryChecks=[],ordinaryIds=new Set(prepared.websites.map(w=>w.originalId));
  for(const c of snapshot.categories){const expected=c.ids.filter(id=>ordinaryIds.has(id)).map(originalWebsiteId);const actual=imported.filter(w=>!c.type||w.categories.includes(c.type)).sort((a,b)=>a.sort_order-b.sort_order).map(w=>w.id);if(inserted===4420)assert.deepEqual(actual,expected);categoryChecks.push({category:c.type||'popular',expected:expected.length,actual:actual.length,orderMatches:JSON.stringify(actual)===JSON.stringify(expected)});}
  const after=await personalSnapshot();assert.deepEqual(after,before);await db.query('COMMIT');
  Object.assign(report,{passed:true,sourceCount:4428,ordinaryImported:imported.length,inserted,alreadyPresent:4420-inserted,excluded:prepared.excluded,multipleCategories:prepared.websites.filter(w=>w.categories.length>1).length,normalizations:prepared.normalizations,categoryChecks,existingPublicRowsPreserved:previous.length,personalTablesUnchanged:true,before,after});
 }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();await pool.end();await writeFile(new URL('artifacts/itab-2.3.31/website-import/import-'+run+'.json',root),JSON.stringify(report,null,2)+'\n');if(report.passed)await writeFile(new URL('artifacts/itab-2.3.31/website-import-result.json',root),JSON.stringify(report,null,2)+'\n');}
 console.log({passed:true,imported:report.ordinaryImported,inserted:report.inserted,existingPublicRowsPreserved:report.existingPublicRowsPreserved,multipleCategories:report.multipleCategories,excluded:8,personalTablesUnchanged:true});
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)await main();
