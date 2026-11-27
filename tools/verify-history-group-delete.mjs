// Read-only verification of the explicitly confirmed synthetic group deletion.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const phase=process.argv[2];assert.ok(['before','check','after'].includes(phase));
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const groupId='nav_xow-av0M_X',linkId='sVdwd2XhUN',file=new URL('group-delete-ui-before.json',state);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function desktop(rows){const row=rows.find(r=>r.owner_id==='historyadmin'&&r.kind==='desktop');assert.ok(row);return row;}
try{
 const db=await pool.connect();let current;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const documents=(await db.query('SELECT owner_id,kind,revision,document FROM aitab_lite.documents ORDER BY owner_id,kind')).rows;
  const stable={};for(const table of ['administrators','members','notes_v2','notes_state','notes_receipts','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;stable[table]={count:rows.length,sha256:hash(rows)};
  }current={database:config.poolOptions.database,checkedAt:new Date().toISOString(),documents,stable};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  const row=desktop(current.documents),group=row.document.navConfig.find(g=>g.id===groupId);assert.ok(group);
  assert.equal(group.name,'DDLI 桌面组合验收已编辑');assert.equal(group.children.length,1);
  assert.equal(group.children[0].id,linkId);assert.equal(group.children[0].url,'https://example.com/ddlitab-desktop-edited');
  assert.equal(row.document.navConfig.length,7);
  await writeFile(file,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({beforeCaptured:true,targetGroup:group.name,groupId,children:1,otherGroups:6,revision:row.revision});
 }else if(phase==='check'){
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,current.database);
  assert.ok(isDeepStrictEqual(current.documents,before.documents)&&isDeepStrictEqual(current.stable,before.stable),'State changed while awaiting confirmation; re-review rather than deleting');
  console.log({pendingTargetUnchanged:true,groupId,revision:desktop(current.documents).revision});
 }else{
  const before=JSON.parse(await readFile(file,'utf8'));assert.equal(before.database,current.database);
  const old=desktop(before.documents),saved=desktop(current.documents);
  assert.ok(!saved.document.navConfig.some(g=>g.id===groupId));assert.equal(saved.document.navConfig.length,old.document.navConfig.length-1);
  const expected=structuredClone(before.documents),row=desktop(expected);row.document.navConfig=row.document.navConfig.filter(g=>g.id!==groupId);row.revision=saved.revision;
  assert.ok(Number(saved.revision)>Number(old.revision));assert.ok(isDeepStrictEqual(current.documents,expected),'No other group, account document or desktop setting may change');
  assert.ok(isDeepStrictEqual(current.stable,before.stable),'Accounts, notes, history or site settings changed');
  const report={checkedAt:current.checkedAt,origin:config.origin,groupId,linkId,beforeGroups:old.document.navConfig.length,afterGroups:saved.document.navConfig.length,beforeRevision:old.revision,afterRevision:saved.revision,onlySyntheticGroupAndItsOneLinkRemoved:true,otherGroupsAndAccountsUnchanged:true,notesTodosAndHistoryUnchanged:true,readOnlyVerification:true,passed:true,scope:'One user-confirmed synthetic group deletion; not desktop reset, last-group deletion or concurrent delete races'};
  await writeFile(new URL('artifacts/itab-2.3.31/history-group-delete-db.json',root),JSON.stringify(report,null,2)+'\n');console.log(report);
 }
}finally{await pool.end();}
