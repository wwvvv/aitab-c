import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url));
const {Pool}=require('pg');
const root=new URL('../',import.meta.url);
const instance=JSON.parse(await readFile(new URL('runtime/history2331/instance.json',root),'utf8'));
const config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
assert.equal(config.origin,'http://127.0.0.1:18149');
assert.equal(instance.origin,config.origin);assert.equal(instance.database,config.poolOptions.database);
assert.match(instance.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
assert.equal(config.poolOptions.host,'127.0.0.1');assert.equal(config.poolOptions.port,15439);
const pool=new Pool({...config.poolOptions,statement_timeout:5000});
const noteId='BGxCZbl8b0InoeYKcM1ab',samples=[];
try{
 for(let i=0;i<4;i++){
  if(i)await new Promise(resolve=>setTimeout(resolve,5000));
  const client=await pool.connect();
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const rows=(await client.query(`SELECT m.username,n.owner_id,n.cursor,n.document FROM aitab_lite.notes_v2 n JOIN aitab_lite.members m ON m.id=n.owner_id WHERE n.note_id=$1`,[noteId])).rows;
   assert.equal(rows.length,1);const row=rows[0];assert.equal(row.username,'historyadmin');
   assert.equal(row.document.title,'V2 title return 1804');
   assert.equal(row.document.content,'正文输入回归 B：另一页同步后保留标题。');
   assert.ok(!row.document.deleted);
   const receipts=(await client.query('SELECT count(*)::int AS count FROM aitab_lite.notes_receipts WHERE owner_id=$1 AND note_id=$2',[row.owner_id,noteId])).rows[0].count;
   samples.push({at:new Date().toISOString(),cursor:row.cursor,version:row.document.version,receipts});
  }finally{await client.query('ROLLBACK');client.release();}
 }
 const stable=samples.every(s=>s.cursor===samples[0].cursor&&s.version===samples[0].version&&s.receipts===samples[0].receipts);
 const report={checkedAt:new Date().toISOString(),origin:config.origin,noteId,persistedTitleAndBodyMatch:true,onlyExpectedOwnerHasThisNoteId:true,readOnlyTransactions:true,samples,stableDuringObservation:stable,scope:'Four fresh database snapshots across at least 15 seconds; not a count of HTTP requests or proof of no redundant write during the original edit'};
 await writeFile(new URL('artifacts/itab-2.3.31/notes-browser-persistence.json',root),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify(report,null,2));assert.ok(stable,'Unexpected background note mutation; inspect rather than overwrite');
}finally{await pool.end();}
