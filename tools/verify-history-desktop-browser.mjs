import {snapshotVisibleNotes} from '../source/webos/ddli-lite/src/history-notes.mjs';
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';import {createRequire} from 'node:module';import {buildConfig} from '../source/webos/ddli-lite/src/config.mjs';
const root=new URL('../',import.meta.url),config=buildConfig(JSON.parse(await readFile(new URL('runtime/history2331/config.json',root),'utf8')));
assert.match(config.poolOptions.database,/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/);
const require=createRequire(new URL('../source/webos/ddli-lite/package.json',import.meta.url)),{Pool}=require('pg'),pool=new Pool(config.poolOptions);
try{
 const receipt=(await pool.query("SELECT result FROM aitab_lite.history_receipts WHERE owner_id='historyadmin' AND action='restore' ORDER BY created_at DESC LIMIT 1")).rows[0].result;
 assert.deepEqual(receipt.scopes,['desktop']);
 const snapshots=(await pool.query("SELECT id,snapshot FROM aitab_lite.history_snapshots WHERE owner_id='historyadmin' AND id=ANY($1::uuid[])",[[receipt.snapshotId,receipt.backupSnapshotId]])).rows;
 const target=snapshots.find(s=>s.id===receipt.snapshotId).snapshot,before=snapshots.find(s=>s.id===receipt.backupSnapshotId).snapshot;
 const docs=(await pool.query("SELECT kind,document FROM aitab_lite.documents WHERE owner_id='historyadmin'")).rows;
 const apps=docs.find(d=>d.kind==='apps').document,desktop=docs.find(d=>d.kind==='desktop').document;
 assert.deepEqual(desktop,target.desktop);assert.deepEqual(apps,before.apps);
 assert.ok(JSON.stringify(before.desktop).includes('桌面恢复验收1650'));assert.ok(!JSON.stringify(desktop).includes('桌面恢复验收1650'));
 const notes=(await pool.query("SELECT document FROM aitab_lite.notes_v2 WHERE owner_id='historyadmin' ORDER BY note_id")).rows.map(r=>r.document);
 assert.deepEqual(snapshotVisibleNotes(notes),before.notes);
 const state=(await pool.query("SELECT enabled,cursor FROM aitab_lite.notes_state WHERE owner_id='historyadmin'")).rows[0];
 assert.equal(state.enabled,true);assert.equal(Number(state.cursor),before.expected.notesCursor);
 assert.equal(receipt.expected.notesCursor,before.expected.notesCursor);assert.equal(receipt.expected.appsRevision,before.expected.appsRevision);
 assert.ok(receipt.expected.desktopRevision>before.expected.desktopRevision);
 const count=Number((await pool.query("SELECT count(*) FROM aitab_lite.history_snapshots WHERE owner_id='historyadmin'")).rows[0].count);assert.ok(count<=5);
 const report={timestamp:new Date().toISOString(),database:config.poolOptions.database,passed:true,scopes:receipt.scopes,todos:apps.todo.length,desktopMatchesTarget:true,appsAndV2NotesMatchPreRestore:true,notesCursorUnchanged:true,renamedGroupInSafetyPoint:true,safetySnapshotExists:true,snapshotCount:count,requestId:receipt.requestId,scope:'Read-only database corroboration of browser restore; desktop-only restore under Docker; no whole-goal acceptance'};
 await writeFile(new URL('artifacts/itab-2.3.31/history-desktop-browser-restore.json',root),JSON.stringify(report,null,2));console.log(report);
}finally{await pool.end();}
