// Corroborates this named browser workflow using read-only database snapshots.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const mode=process.argv[2];assert.ok(['before','after'].includes(mode));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,statement_timeout:5000});
const baselineFile=new URL('desktop-edit-18149-before.json',state);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function snapshot(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const documents=(await client.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
  const unchanged={};
  for(const table of ['notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts']){
   const rows=(await client.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;
   unchanged[table]={count:rows.length,sha256:digest(rows)};
  }
  return {database:config.poolOptions.database,at:new Date().toISOString(),documents,unchanged};
 }finally{await client.query('ROLLBACK');client.release();}
}
function objects(v){return !v||typeof v!=='object'?[]:[v,...Object.values(v).flatMap(objects)];}
function withoutUsageCounters(document){
 const copy=structuredClone(document);
 for(const node of objects(copy.navConfig))if(['icon','component'].includes(node.type))delete node.view;
 return copy;
}
try{
 const current=await snapshot();
 if(mode==='before'){
  const desktop=current.documents.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');assert.ok(desktop);
  assert.ok(!JSON.stringify(desktop.document).includes('DDLI 桌面组合验收'));
  await writeFile(baselineFile,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({beforeCaptured:true,groupCount:desktop.document.navConfig.length,revision:desktop.revision});
 }else{
  const before=JSON.parse(await readFile(baselineFile,'utf8'));assert.equal(before.database,current.database);
  const original=before.documents.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');
  const saved=current.documents.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');assert.ok(saved);
  const group=saved.document.navConfig.filter(g=>g.name==='DDLI 桌面组合验收已编辑');assert.equal(group.length,1);
  const nodes=objects(group[0]),links=nodes.filter(n=>n.url==='https://example.com/ddlitab-desktop-edited');assert.equal(links.length,1);
  assert.ok(Object.values(links[0]).includes('DDLI 示例网址已编辑'));
  assert.equal(saved.document.navConfig.length,original.document.navConfig.length+1);
  const rest={...saved.document,navConfig:saved.document.navConfig.filter(g=>g.id!==group[0].id)};
  // urlTo-DyWfY2GI.js increments icon/component.view when opening an item.
  // Existing browser-local counts can be flushed with the next desktop save.
  // Record every such delta; never discard layout.view or other properties.
  const usageCounterChanges=[];
  const oldIcons=objects(original.document.navConfig).filter(n=>['icon','component'].includes(n.type));
  const newIcons=objects(rest.navConfig).filter(n=>['icon','component'].includes(n.type));
  for(const old of oldIcons){
   const next=newIcons.find(n=>n.id===old.id);assert.ok(next);
   if(next.view===old.view)continue;
   assert.ok(Number.isSafeInteger(next.view)&&next.view>=(old.view??0),'Usage counts must not become invalid or decrease');
   assert.ok(old.view===undefined||Number.isSafeInteger(old.view));
   usageCounterChanges.push({id:old.id,before:old.view??null,after:next.view});
  }
  const exactDesktopEqualityPassed=digest(rest)===digest(original.document);
  await writeFile(new URL('artifacts/itab-2.3.31/history-desktop-edit-deltas.json',root),JSON.stringify({checkedAt:current.at,exactDesktopEqualityPassed,usageCounterChanges,source:'source/vendor/itab-2.3.31/chunks/urlTo-DyWfY2GI.js: m.view?m.view++:m.view=1',scope:'Only original icon/component usage counters excluded from the semantic desktop comparison; all other fields remain strict'},null,2)+'\n');
  assert.deepEqual(withoutUsageCounters(rest),withoutUsageCounters(original.document),'Existing layout, links and settings must not change');
  assert.ok(Number(saved.revision)>Number(original.revision));
  const other=rows=>rows.filter(r=>!(r.owner_id==='historyadmin'&&r.kind==='desktop'));
  assert.deepEqual(other(current.documents),other(before.documents),'Other users and apps must remain unchanged');
  assert.deepEqual(current.unchanged,before.unchanged,'Notes and history must remain unchanged');
  const report={checkedAt:current.at,origin:config.origin,readOnlyVerification:true,groupId:group[0].id,linkId:links[0].id,beforeRevision:original.revision,afterRevision:saved.revision,exactDesktopEqualityPassed,usageCounterChanges,oldDesktopExceptUsageCountersUnchanged:true,otherDocumentsUnchanged:true,notesAndHistoryUnchanged:true,editedGroupAndLinkPersisted:true,passed:true,scope:'One synthetic desktop group/link browser workflow; original per-icon usage counter deltas explicitly recorded, not byte-identical desktop or all operations'};
  await writeFile(new URL('artifacts/itab-2.3.31/history-desktop-edit-db.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
