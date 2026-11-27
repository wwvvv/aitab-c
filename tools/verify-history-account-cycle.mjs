// Read-only checks for the approved temporary account's UI login cycle.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),state=new URL('runtime/history2331/',root);
const config=buildConfig(JSON.parse(await readFile(new URL('config.json',state),'utf8')));
const instance=JSON.parse(await readFile(new URL('instance.json',state),'utf8'));
assert.equal(config.origin,'http://127.0.0.1:18149');assert.equal(instance.origin,config.origin);
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
assert.equal(config.poolOptions.database,instance.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const phase=process.argv[2];assert.ok(['before','precreate','created','prelogout','guest','relogin','reload'].includes(phase));
const title='V2 重登写入验收 2032',body='退出再登录后，新建便签仍能保存。';
const beforeFile=new URL('account-cycle-ui-before.json',state),fixtureFile=new URL('account-cycle-ui-fixture.json',state);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptKey=row=>JSON.stringify([row.owner_id,row.device_id,row.note_id,row.client_seq]);
try{
 const db=await pool.connect();let current;
 try{
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const stable={};for(const table of ['administrators','members','documents','history_snapshots','history_receipts','schema_version','site_settings']){
   const rows=(await db.query(`SELECT to_jsonb(t) AS row FROM aitab_lite.${table} t ORDER BY to_jsonb(t)::text`)).rows;stable[table]={count:rows.length,sha256:hash(rows)};
  }
  current={at:new Date().toISOString(),database:instance.database,stable,
   notes:(await db.query('SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 ORDER BY owner_id,note_id')).rows,
   receipts:(await db.query('SELECT * FROM aitab_lite.notes_receipts ORDER BY owner_id,device_id,note_id,client_seq')).rows,
   states:(await db.query('SELECT * FROM aitab_lite.notes_state ORDER BY owner_id')).rows};
 }finally{await db.query('ROLLBACK');db.release();}
 if(phase==='before'){
  const protectedNote=current.notes.filter(row=>row.owner_id==='historyadmin'&&row.note_id==='uzLZBL241eOZDSWAhCJZ-');
  assert.equal(protectedNote.length,1);assert.equal(protectedNote[0].document.version,3);
  assert.equal(protectedNote[0].document.content,'关页基线：只有这一页参与测试。\n\n刚输入就关页：重新打开后这一行不能丢。');
  assert.ok(!current.notes.some(row=>row.document.title===title),'Fixture title already exists');
  await writeFile(beforeFile,JSON.stringify(current),{flag:'wx',mode:0o600});
  console.log({beforeCaptured:true,existingNotes:current.notes.length,sevenOtherTables:7,allSnapshotsReadOnly:true});
 }else{
  const before=JSON.parse(await readFile(beforeFile,'utf8'));assert.equal(before.database,current.database);
  let expected=before,fixture=null;
  if(phase==='created'){
   const added=current.notes.filter(row=>!before.notes.some(old=>old.owner_id===row.owner_id&&old.note_id===row.note_id));
   assert.equal(added.length,1);const addedNote=added[0];
   assert.equal(addedNote.owner_id,'historyadmin');assert.equal(addedNote.document.title,title);assert.equal(addedNote.document.content,body);assert.equal(addedNote.document.deleted,false);
   const originalNotesUnchanged=before.notes.every(old=>isDeepStrictEqual(old,current.notes.find(row=>row.owner_id===old.owner_id&&row.note_id===old.note_id)));
   const originalReceiptsUnchanged=before.receipts.every(old=>isDeepStrictEqual(old,current.receipts.find(row=>receiptKey(row)===receiptKey(old))));
   const newReceipts=current.receipts.filter(row=>!before.receipts.some(old=>receiptKey(old)===receiptKey(row)));
   const newReceiptsOnlyForTestNote=newReceipts.length>0&&newReceipts.every(row=>row.owner_id==='historyadmin'&&row.note_id===addedNote.note_id);
   const otherStatesUnchanged=before.states.every(old=>{const row=current.states.find(value=>value.owner_id===old.owner_id);return row&&(old.owner_id==='historyadmin'?Number(row.cursor)>Number(old.cursor)&&isDeepStrictEqual({...row,cursor:old.cursor},old):isDeepStrictEqual(row,old));});
   const sevenOtherTablesUnchanged=isDeepStrictEqual(before.stable,current.stable);
   const passed=originalNotesUnchanged&&originalReceiptsUnchanged&&newReceiptsOnlyForTestNote&&otherStatesUnchanged&&sevenOtherTablesUnchanged;
   fixture={id:addedNote.note_id,title,body,createdAt:current.at};
   const report={checkedAt:current.at,origin:config.origin,phase,fixture,version:addedNote.document.version,cursor:addedNote.cursor,originalNotesUnchanged,originalReceiptsUnchanged,newReceiptsOnlyForTestNote,otherStatesUnchanged,sevenOtherTablesUnchanged,readOnlyVerification:true,passed,scope:'New test note created through existing approved account; no password changes or new accounts'};
   await writeFile(new URL('artifacts/itab-2.3.31/history-account-cycle-created.json',root),JSON.stringify(report,null,2)+'\n');
   assert.ok(passed,'Do not mask unrelated data changes');
   await writeFile(fixtureFile,JSON.stringify({fixture,snapshot:current}),{flag:'wx',mode:0o600});console.log(report);
  }else{
   if(phase!=='precreate'){const saved=JSON.parse(await readFile(fixtureFile,'utf8'));fixture=saved.fixture;expected=saved.snapshot;}
   const sevenOtherTablesUnchanged=isDeepStrictEqual(expected.stable,current.stable);
   const notesUnchanged=isDeepStrictEqual(expected.notes,current.notes),statesUnchanged=isDeepStrictEqual(expected.states,current.states),receiptsUnchanged=isDeepStrictEqual(expected.receipts,current.receipts);
   const passed=sevenOtherTablesUnchanged&&notesUnchanged&&statesUnchanged&&receiptsUnchanged;
   const report={checkedAt:current.at,origin:config.origin,phase,fixture,notesUnchanged,statesUnchanged,receiptsUnchanged,sevenOtherTablesUnchanged,readOnlyVerification:true,passed,
    scope:'Database data comparison; browser guest/login state separately evidenced; sessions/login counters excluded'};
   await writeFile(new URL(`artifacts/itab-2.3.31/history-account-cycle-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');console.log(report);
   assert.ok(passed,'Inspect drift; never rewrite source data to pass');
  }
 }
}finally{await pool.end();}
