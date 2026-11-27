import {isDeepStrictEqual} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {createSessionTransaction} from './documents.mjs';
import {lockNotesState,advanceSyncTimestamp} from './notes-v2-state.mjs';
import {snapshotVisibleNotes,planNotesRestore} from './history-notes.mjs';
import {HISTORY_LIMIT,parseHistoryCreate,parseHistoryRestore} from './history-protocol.mjs';
import {validDesktop,validApps} from '../../ddli-api/src/lib/contracts.mjs';
import {retireMiniGamesDesktop} from './app-center-games-cutover.mjs';
import {removeRetiredDesktop} from './retired-components.mjs';
const reject=status=>{throw Object.assign(Error('History request rejected'),{status});};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const snapshotId=value=>{if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))reject(400);return value.toLowerCase();};
const MAX_SNAPSHOT_BYTES=32*1024*1024;
export function createHistory(pool){
 const transaction=createSessionTransaction(pool);
 async function current(db,owner,state){
  const rows=(await db.query('SELECT kind,revision,document FROM aitab_lite.documents WHERE owner_id=$1 ORDER BY kind FOR UPDATE',[owner])).rows;
  const desktop=rows.find(row=>row.kind==='desktop'),apps=rows.find(row=>row.kind==='apps');
  if(!desktop||!apps)reject(409); // Do not invent an empty snapshot for an uninitialized account.
  if(!validDesktop(desktop.document)||!validApps(apps.document))reject(502);
  const expected={desktopRevision:Number(desktop.revision),appsRevision:Number(apps.revision),notesCursor:Number(state.cursor),notesEnabled:state.enabled};
  for(const key of ['desktopRevision','appsRevision','notesCursor'])if(!Number.isSafeInteger(expected[key])||expected[key]<1)reject(502);
  const notes=state.enabled?snapshotVisibleNotes((await db.query('SELECT document FROM aitab_lite.notes_v2 WHERE owner_id=$1 ORDER BY note_id',[owner])).rows.map(row=>row.document)):structuredClone(apps.document.notes);
  const snapshot={schemaVersion:1,desktop:desktop.document,apps:apps.document,notes,expected};
  if(Buffer.byteLength(JSON.stringify(snapshot))>MAX_SNAPSHOT_BYTES)reject(413);
  return snapshot;
 }
 async function ownedSnapshot(db,owner,id){
  const row=(await db.query('SELECT id,label,reason,created_at,snapshot FROM aitab_lite.history_snapshots WHERE owner_id=$1 AND id=$2',[owner,id])).rows[0];
  if(!row)reject(404);return row;
 }
 return {
  receipt(token,requestId){requestId=snapshotId(requestId);return transaction(token,async(db,owner)=>{
   await lockNotesState(db,owner);
   const row=(await db.query('SELECT action,result FROM aitab_lite.history_receipts WHERE owner_id=$1 AND request_id=$2',[owner,requestId])).rows[0];
   return row?{found:true,action:row.action,result:row.result}:{found:false};
  });},
  create(token,input){const request=parseHistoryCreate(input),hash=digest({action:'create',...request});
   return transaction(token,async(db,owner)=>{
    const state=await lockNotesState(db,owner);
    const receipt=(await db.query('SELECT request_hash,action,result FROM aitab_lite.history_receipts WHERE owner_id=$1 AND request_id=$2',[owner,request.requestId])).rows[0];
    if(receipt){if(receipt.request_hash!==hash||receipt.action!=='create')reject(409);return receipt.result;}
    const snapshot=await current(db,owner,state),id=randomUUID();
    const inserted=(await db.query(`INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot)
      SELECT $1,$2,COALESCE(MAX(ordinal),0)+1,$3,'manual',$4::jsonb FROM aitab_lite.history_snapshots WHERE owner_id=$1
      RETURNING created_at`,[owner,id,request.label,JSON.stringify(snapshot)])).rows[0];
    const result={requestId:request.requestId,snapshotId:id,label:request.label,createdAt:new Date(inserted.created_at).toISOString(),reason:'manual'};
    await db.query('INSERT INTO aitab_lite.history_receipts(owner_id,request_id,request_hash,action,result) VALUES($1,$2,$3,\'create\',$4::jsonb)',[owner,request.requestId,hash,JSON.stringify(result)]);
    await db.query(`DELETE FROM aitab_lite.history_snapshots WHERE owner_id=$1 AND id IN
      (SELECT id FROM aitab_lite.history_snapshots WHERE owner_id=$1 ORDER BY ordinal DESC OFFSET $2)`,[owner,HISTORY_LIMIT]);
    return result;
   });
  },
  restore(token,input){const request=parseHistoryRestore(input),hash=digest({action:'restore',...request});
   return transaction(token,async(db,owner)=>{
    const state=await lockNotesState(db,owner);
    const receipt=(await db.query('SELECT request_hash,action,result FROM aitab_lite.history_receipts WHERE owner_id=$1 AND request_id=$2',[owner,request.requestId])).rows[0];
    if(receipt){if(receipt.request_hash!==hash||receipt.action!=='restore')reject(409);return receipt.result;}
    const live=await current(db,owner,state);
    if(!isDeepStrictEqual(live.expected,request.expected))reject(409);
    // Read target before retention can evict it while adding the safety point.
    const target=(await ownedSnapshot(db,owner,request.snapshotId)).snapshot;
    if(target?.schemaVersion!==1||!validDesktop(target.desktop)||!validApps(target.apps)||!Array.isArray(target.notes)||typeof target.expected?.notesEnabled!=='boolean')reject(502);
    const desktop=request.scopes.includes('desktop')?removeRetiredDesktop(retireMiniGamesDesktop(target.desktop)):live.desktop;
    const apps=structuredClone(live.apps);
    if(request.scopes.includes('todos')){apps.todo=structuredClone(target.apps.todo);apps.todoFolder=structuredClone(target.apps.todoFolder);}
    let notesPlan={changes:[],cursor:live.expected.notesCursor};
    if(request.scopes.includes('notes')){
     if(state.enabled){
      const rows=(await db.query('SELECT document FROM aitab_lite.notes_v2 WHERE owner_id=$1 ORDER BY note_id',[owner])).rows.map(row=>row.document);
      const notes=target.expected.notesEnabled?target.notes:target.apps.notes.map(note=>({...note,ct:Math.max(1,Math.floor(note.ct))}));
      notesPlan=planNotesRestore(rows,notes,{cursor:live.expected.notesCursor,now:Date.now(),requestId:request.requestId});
     }else{
      if(target.expected.notesEnabled)reject(409); // Never silently downgrade V2 content.
      apps.notes=structuredClone(target.apps.notes);
     }
    }
    if(!validDesktop(desktop)||!validApps(apps)||Buffer.byteLength(JSON.stringify(desktop))>500000)reject(413);
    const next={...live.expected};
    for(const [kind,document,previous,key] of [['desktop',desktop,live.desktop,'desktopRevision'],['apps',apps,live.apps,'appsRevision']]){
     if(isDeepStrictEqual(document,previous))continue;
     if(!Number.isSafeInteger(next[key]+1))reject(409);
     const changed=await db.query('UPDATE aitab_lite.documents SET document=$3::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=$1 AND kind=$2 AND revision=$4 RETURNING revision',[owner,kind,JSON.stringify(document),next[key]]);
     if(changed.rowCount!==1)reject(409);next[key]=Number(changed.rows[0].revision);
    }
    for(const change of notesPlan.changes)await db.query(`INSERT INTO aitab_lite.notes_v2(owner_id,note_id,cursor,document) VALUES($1,$2,$3,$4::jsonb)
     ON CONFLICT(owner_id,note_id) DO UPDATE SET cursor=EXCLUDED.cursor,document=EXCLUDED.document`,[owner,change.note.id,change.cursor,JSON.stringify(change.note)]);
    if(notesPlan.changes.length)await db.query('UPDATE aitab_lite.notes_state SET cursor=$2 WHERE owner_id=$1',[owner,notesPlan.cursor]);
    next.notesCursor=notesPlan.cursor;
    if(next.desktopRevision!==live.expected.desktopRevision||next.appsRevision!==live.expected.appsRevision||notesPlan.changes.length)await advanceSyncTimestamp(db,owner);
    const backupSnapshotId=randomUUID();
    await db.query(`INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot)
     SELECT $1,$2,COALESCE(MAX(ordinal),0)+1,$3,'before-restore',$4::jsonb FROM aitab_lite.history_snapshots WHERE owner_id=$1`,[owner,backupSnapshotId,'恢复前自动保存',JSON.stringify(live)]);
    const result={requestId:request.requestId,snapshotId:request.snapshotId,backupSnapshotId,scopes:request.scopes,expected:next};
    await db.query("INSERT INTO aitab_lite.history_receipts(owner_id,request_id,request_hash,action,result) VALUES($1,$2,$3,'restore',$4::jsonb)",[owner,request.requestId,hash,JSON.stringify(result)]);
    await db.query(`DELETE FROM aitab_lite.history_snapshots WHERE owner_id=$1 AND id IN
     (SELECT id FROM aitab_lite.history_snapshots WHERE owner_id=$1 ORDER BY ordinal DESC OFFSET $2)`,[owner,HISTORY_LIMIT]);
    return result;
   });
  },
  list(token){return transaction(token,async(db,owner)=>{await lockNotesState(db,owner);const rows=(await db.query('SELECT id,label,reason,created_at FROM aitab_lite.history_snapshots WHERE owner_id=$1 ORDER BY ordinal DESC LIMIT $2',[owner,HISTORY_LIMIT])).rows;
   return {limit:HISTORY_LIMIT,snapshots:rows.map(row=>({snapshotId:row.id,label:row.label,reason:row.reason,createdAt:new Date(row.created_at).toISOString()}))};
  });},
  preview(token,id){id=snapshotId(id);return transaction(token,async(db,owner)=>{
   const state=await lockNotesState(db,owner),row=await ownedSnapshot(db,owner,id),live=await current(db,owner,state);
   return {snapshotId:row.id,label:row.label,reason:row.reason,createdAt:new Date(row.created_at).toISOString(),snapshot:row.snapshot,expected:live.expected};
  });},
 };
}
