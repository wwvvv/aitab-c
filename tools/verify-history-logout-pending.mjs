// Read-only verification of one synthetic note during the 18149 logout test.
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
const phase=process.argv[2];assert.ok(['before','offline','blocked','synced','afterlogout','relogin'].includes(phase));
const id='vw_-hwFKjaSW_d2cEdp0H',title='V2 重登写入验收 2032',base='退出再登录后，新建便签仍能保存。',marker='离线退出保护验收：这条测试文字不能丢。';
const beforeFile=new URL('logout-pending-ui-before.json',state),savedFile=new URL('logout-pending-ui-synced.json',state);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool({...config.poolOptions,statement_timeout:5000});
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptKey=row=>JSON.stringify([row.owner_id,row.device_id,row.note_id,row.client_seq]);
const target=rows=>{const matches=rows.filter(row=>row.owner_id==='historyadmin'&&row.note_id===id);assert.equal(matches.length,1);return matches[0];};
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
  const row=target(current.notes);assert.equal(row.document.title,title);assert.equal(row.document.content,base);assert.equal(row.document.deleted,false);
  assert.ok(!current.notes.some(row=>row.document.content?.includes(marker)));
  await writeFile(beforeFile,JSON.stringify(current),{flag:'wx',mode:0o600});console.log({beforeCaptured:true,testNote:id,version:row.document.version,cursor:row.cursor,otherNotes:current.notes.length-1});
 }else{
  const before=JSON.parse(await readFile(beforeFile,'utf8'));assert.equal(before.database,current.database);const old=target(before.notes),row=target(current.notes);
  const sevenOtherTablesUnchanged=isDeepStrictEqual(before.stable,current.stable);
  let notesAsExpected,receiptsAsExpected,statesAsExpected;
  if(phase==='synced'){
   const expected=structuredClone(before.notes),expectedTarget=target(expected);expectedTarget.cursor=row.cursor;
   for(const field of ['content','version','ut','deviceId','clientSeq']){
    if(Object.hasOwn(row.document,field))expectedTarget.document[field]=row.document[field];else delete expectedTarget.document[field];
   }
   notesAsExpected=isDeepStrictEqual(expected,current.notes)&&row.document.title===title&&row.document.content===base+'\n\n'+marker&&Number(row.document.version)>Number(old.document.version);
   const newReceipts=current.receipts.filter(value=>!before.receipts.some(previous=>receiptKey(previous)===receiptKey(value)));
   receiptsAsExpected=before.receipts.every(previous=>isDeepStrictEqual(previous,current.receipts.find(value=>receiptKey(value)===receiptKey(previous))))&&newReceipts.length>0&&newReceipts.every(value=>value.owner_id==='historyadmin'&&value.note_id===id);
   statesAsExpected=current.states.length===before.states.length&&before.states.every(previous=>{
    const value=current.states.find(item=>item.owner_id===previous.owner_id);return value&&(previous.owner_id==='historyadmin'?Number(value.cursor)>Number(previous.cursor)&&isDeepStrictEqual({...value,cursor:previous.cursor},previous):isDeepStrictEqual(value,previous));
   });
  }else{
   const expected=['afterlogout','relogin'].includes(phase)?JSON.parse(await readFile(savedFile,'utf8')):before;
   notesAsExpected=isDeepStrictEqual(expected.notes,current.notes);receiptsAsExpected=isDeepStrictEqual(expected.receipts,current.receipts);statesAsExpected=isDeepStrictEqual(expected.states,current.states);
  }
  const passed=sevenOtherTablesUnchanged&&notesAsExpected&&receiptsAsExpected&&statesAsExpected;
  const report={checkedAt:current.at,origin:config.origin,phase,noteId:id,title,version:row.document.version,cursor:row.cursor,markerPresent:row.document.content.includes(marker),
   notesAsExpected,receiptsAsExpected,statesAsExpected,sevenOtherTablesUnchanged,readOnlyVerification:true,passed,
   scope:'One preexisting synthetic note; browser logout status is separate evidence; sessions/login counters excluded'};
  await writeFile(new URL(`artifacts/itab-2.3.31/history-logout-pending-${phase}.json`,root),JSON.stringify(report,null,2)+'\n');console.log(report);
  assert.ok(passed,'Preserve observed failure; do not write directly to the database to pass');
  if(phase==='synced')await writeFile(savedFile,JSON.stringify(current),{flag:'wx',mode:0o600});
 }
}finally{await pool.end();}
