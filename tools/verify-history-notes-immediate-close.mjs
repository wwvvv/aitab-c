// Read-only database checks for one new note, offline immediate close/reopen.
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
assert.equal(instance.database,config.poolOptions.database);assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const phase=process.argv[2];assert.ok(['before','seeded','check','closed','reopened'].includes(phase));
const title='V2 立即关页验收 2002',baseline='关页基线：只有这一页参与测试。',marker='刚输入就关页：重新打开后这一行不能丢。';
const beforeFile=new URL('notes-immediate-ui-before.json',state),fixtureFile=new URL('notes-immediate-ui-fixture.json',state);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key=row=>JSON.stringify([row.owner_id,row.device_id,row.note_id,row.client_seq]);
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
  assert.ok(!current.notes.some(row=>row.document.title===title));
  await writeFile(beforeFile,JSON.stringify(current),{flag:'wx',mode:0o600});console.log({beforeCaptured:true,title,existingNotes:current.notes.length});
 }else{
  const before=JSON.parse(await readFile(beforeFile,'utf8'));assert.equal(before.database,current.database);
  const added=current.notes.filter(row=>!before.notes.some(old=>old.owner_id===row.owner_id&&old.note_id===row.note_id));
  assert.equal(added.length,1);const note=added[0];assert.equal(note.owner_id,'historyadmin');assert.equal(note.document.title,title);assert.equal(note.document.deleted,false);
  let fixture;if(phase==='seeded'){
   assert.equal(note.document.content,baseline);fixture={id:note.note_id,title,baseline,marker,version:note.document.version,cursor:note.cursor,seededAt:current.at};
   await writeFile(fixtureFile,JSON.stringify(fixture,null,2)+'\n',{flag:'wx',mode:0o600});
  }else fixture=JSON.parse(await readFile(fixtureFile,'utf8'));
  assert.equal(note.note_id,fixture.id);
  const originalNotesUnchanged=before.notes.every(old=>isDeepStrictEqual(old,current.notes.find(row=>row.owner_id===old.owner_id&&row.note_id===old.note_id)));
  const originalReceiptsUnchanged=before.receipts.every(old=>isDeepStrictEqual(old,current.receipts.find(row=>key(row)===key(old))));
  const newReceipts=current.receipts.filter(row=>!before.receipts.some(old=>key(row)===key(old)));
  const receiptsOnlyForNewNote=newReceipts.every(row=>row.owner_id==='historyadmin'&&row.note_id===fixture.id);
  const statesUnchangedExceptAdminCursor=current.states.length===before.states.length&&before.states.every(old=>{
   const row=current.states.find(value=>value.owner_id===old.owner_id);return row&&(old.owner_id==='historyadmin'?Number(row.cursor)>=Number(old.cursor)&&isDeepStrictEqual({...row,cursor:old.cursor},old):isDeepStrictEqual(row,old));
  });
  const markerPresent=note.document.content.includes(marker),sevenOtherTablesUnchanged=isDeepStrictEqual(before.stable,current.stable);
  // The unchanged native Tiptap markdown serializer represents these two
  // paragraphs with a blank line. Keep an exact canonical-format assertion;
  // don't normalize away arbitrary text or use marker presence alone.
  const contentMatches=phase==='reopened'?note.document.content===baseline+'\n\n'+marker&&note.document.version>fixture.version:!markerPresent&&note.document.content===baseline&&note.document.version===fixture.version;
  const passed=contentMatches&&originalNotesUnchanged&&originalReceiptsUnchanged&&receiptsOnlyForNewNote&&statesUnchangedExceptAdminCursor&&sevenOtherTablesUnchanged;
  const report={checkedAt:current.at,origin:config.origin,phase,noteId:fixture.id,title,baselineVersion:fixture.version,version:note.document.version,cursor:note.cursor,content:note.document.content,markerPresent,
   originalNotesUnchanged,originalReceiptsUnchanged,receiptsOnlyForNewNote,statesUnchangedExceptAdminCursor,sevenOtherTablesUnchanged,readOnlyVerification:true,passed,
   nativeMarkdownParagraphSeparator:'two line feeds',scope:'One newly added note; offline immediate normal tab close/reopen, not renderer crash, power loss, independent browsers or account credentials'};
  await writeFile(new URL(`artifacts/itab-2.3.31/history-notes-immediate-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');console.log(report);assert.ok(passed,'Preserve the failed scenario; do not write the missing text through SQL or HTTP');
 }
}finally{await pool.end();}
