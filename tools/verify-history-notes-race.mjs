// Maintenance verifier. UI creates/edits only new synthetic notes; SQL is read-only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),privateDir=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',privateDir),'utf8')));
const instance=JSON.parse(await readFile(new URL('instance.json',privateDir),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(instance.origin,config.origin);
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.equal(instance.database,config.poolOptions.database);
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const phase=process.argv[2];assert.ok(['before','seeded','observe','after'].includes(phase));
const title='V2 双页并发验收 1942',markerA='并发页面A：保留这一份文字。',markerB='并发页面B：另一份也不能丢。';
const beforeFile=new URL('notes-race-ui-before.json',privateDir),fixtureFile=new URL('notes-race-ui-fixture.json',privateDir);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg');
const pool=new Pool({...config.poolOptions,statement_timeout:5000});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptKey=row=>JSON.stringify([row.owner_id,row.device_id,row.note_id,row.client_seq]);
try{
 const db=await pool.connect();let current;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const stable={};
  for(const table of ['administrators','members','documents','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;
   stable[table]={count:rows.length,sha256:hash(rows)};
  }
  const notes=(await db.query('SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 ORDER BY owner_id,note_id')).rows;
  const states=(await db.query('SELECT * FROM aitab_lite.notes_state ORDER BY owner_id')).rows;
  const receipts=(await db.query('SELECT * FROM aitab_lite.notes_receipts ORDER BY owner_id,device_id,note_id,client_seq')).rows;
  current={at:new Date().toISOString(),database:instance.database,stable,notes,states,receipts};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  assert.ok(!current.notes.some(row=>row.document.title===title),'Fixture title already exists; do not reuse a previous scenario');
  await writeFile(beforeFile,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({beforeCaptured:true,title,stableTables:7,existingNotes:current.notes.length});
 }else{
  const before=JSON.parse(await readFile(beforeFile,'utf8'));assert.equal(before.database,current.database);
  let fixture;
  if(phase==='seeded'){
   const candidates=current.notes.filter(row=>row.owner_id==='historyadmin'&&row.document.title===title&&!row.document.deleted);
   assert.equal(candidates.length,1);const note=candidates[0];
   assert.equal(note.document.content,'并发基线：两个页面都从这版开始。');
   fixture={id:note.note_id,title,version:note.document.version,cursor:note.cursor,seededAt:current.at,markerA,markerB};
   await writeFile(fixtureFile,JSON.stringify(fixture,null,2)+'\n',{flag:'wx',mode:0o600});
  }else fixture=JSON.parse(await readFile(fixtureFile,'utf8'));
  const added=current.notes.filter(row=>!before.notes.some(old=>old.owner_id===row.owner_id&&old.note_id===row.note_id));
  const allowed=added.every(row=>row.owner_id==='historyadmin'&&(row.note_id===fixture.id||row.document.conflictOf===fixture.id));
  const originalNotesUnchanged=before.notes.every(old=>isDeepStrictEqual(old,current.notes.find(row=>row.owner_id===old.owner_id&&row.note_id===old.note_id)));
  const originalReceiptsUnchanged=before.receipts.every(old=>isDeepStrictEqual(old,current.receipts.find(row=>receiptKey(row)===receiptKey(old))));
  const addedReceipts=current.receipts.filter(row=>!before.receipts.some(old=>receiptKey(row)===receiptKey(old)));
  const receiptsOnlyForFixture=addedReceipts.every(row=>row.owner_id==='historyadmin'&&(row.note_id===fixture.id||added.some(note=>note.note_id===row.note_id)));
  const statesUnchangedExceptAdminCursor=current.states.length===before.states.length&&before.states.every(old=>{
   const saved=current.states.find(row=>row.owner_id===old.owner_id);if(!saved)return false;
   if(old.owner_id!=='historyadmin')return isDeepStrictEqual(old,saved);
   return Number(saved.cursor)>=Number(old.cursor)&&isDeepStrictEqual({...saved,cursor:old.cursor},old);
  });
  const unchangedStable=isDeepStrictEqual(before.stable,current.stable);
  const samples=added.map(row=>({id:row.note_id,title:row.document.title,content:row.document.content,version:row.document.version,cursor:row.cursor,conflictOf:row.document.conflictOf,deleted:row.document.deleted}));
  const content=samples.filter(note=>!note.deleted).map(note=>note.content).join('\n');
  const bothEditsPreserved=content.includes(markerA)&&content.includes(markerB);
  const dataBoundariesPassed=allowed&&originalNotesUnchanged&&originalReceiptsUnchanged&&receiptsOnlyForFixture&&statesUnchangedExceptAdminCursor&&unchangedStable;
  const report={checkedAt:current.at,origin:config.origin,phase,fixture,samples,receiptStatuses:addedReceipts.map(row=>({noteId:row.note_id,clientSeq:row.client_seq,status:row.result.status})),
   dataBoundariesPassed,originalNotesUnchanged,originalReceiptsUnchanged,receiptsOnlyForFixture,statesUnchangedExceptAdminCursor,sevenOtherTablesUnchanged:unchangedStable,
   bothEditsPreserved,readOnlyVerification:true,twoIndependentBrowsers:false,passed:dataBoundariesPassed&&(phase!=='after'||bothEditsPreserved),
   scope:'New synthetic note in two tabs of ONE browser; not independent devices, account creation, immediate close, crash or deletion'};
  await writeFile(new URL(`artifacts/itab-2.3.31/history-notes-race-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');
  console.log(report);assert.ok(report.passed,'Inspect preserved scenario report; never overwrite existing notes to make this pass');
 }
}finally{await pool.end();}
