import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';import {createRequire} from 'node:module';import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
try{
 const receipt=(await pool.query("SELECT result FROM aitab_lite.history_receipts WHERE owner_id='historyadmin' AND action='restore' ORDER BY created_at DESC LIMIT 1")).rows[0].result;
 assert.deepEqual(receipt.scopes,['notes']);
 const snapshots=(await pool.query("SELECT id,snapshot FROM aitab_lite.history_snapshots WHERE owner_id='historyadmin' AND id=ANY($1::uuid[])",[[receipt.snapshotId,receipt.backupSnapshotId]])).rows;
 const target=snapshots.find(s=>s.id===receipt.snapshotId).snapshot,before=snapshots.find(s=>s.id===receipt.backupSnapshotId).snapshot;
 const docs=(await pool.query("SELECT kind,document FROM aitab_lite.documents WHERE owner_id='historyadmin'")).rows;
 const apps=docs.find(d=>d.kind==='apps').document,desktop=docs.find(d=>d.kind==='desktop').document;
 assert.deepEqual(apps,before.apps);assert.deepEqual(desktop,before.desktop);
 const row=(await pool.query("SELECT document,cursor FROM aitab_lite.notes_v2 WHERE owner_id='historyadmin' AND document->>'title'='V2 历史恢复验收 1630'")).rows[0];
 assert.ok(row);const note=row.document;
 const saved=target.notes.find(n=>n.id===note.id),previous=before.notes.find(n=>n.id===note.id);
 assert.ok(saved.content.includes('第一版'));assert.ok(previous.content.includes('第二版'));assert.equal(note.content,saved.content);
 const priorVersion=Number((await pool.query("SELECT max((result->>'version')::bigint) AS version FROM aitab_lite.notes_receipts WHERE owner_id='historyadmin' AND note_id=$1",[note.id])).rows[0].version);
 assert.ok(note.version>priorVersion);assert.ok(Number(row.cursor)>before.expected.notesCursor);
 assert.equal(receipt.expected.notesEnabled,true);assert.ok(receipt.expected.notesCursor>before.expected.notesCursor);
 const count=Number((await pool.query("SELECT count(*) FROM aitab_lite.history_snapshots WHERE owner_id='historyadmin'")).rows[0].count);assert.ok(count<=5);
 const report={timestamp:new Date().toISOString(),database:config.poolOptions.database,passed:true,scopes:receipt.scopes,noteId:note.id,version:note.version,priorClientVersion:priorVersion,cursor:Number(row.cursor),beforeCursor:before.expected.notesCursor,desktopAndAppsUnchanged:true,contentMatchesHistoricalNote:true,safetyContainsSecondEdition:true,snapshotCount:count,requestId:receipt.requestId};
 await writeFile(new URL('artifacts/itab-2.3.31/history-v2-browser-restore.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{await pool.end();}
