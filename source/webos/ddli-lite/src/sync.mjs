import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {validDesktop,validApps,emptyApps} from '../../ddli-api/src/lib/contracts.mjs';
import {createSessionTransaction} from './documents.mjs';
import {lockNotesState,advanceSyncTimestamp} from './notes-v2-state.mjs';
import {snapshotVisibleNotes,planNotesRestore} from './history-notes.mjs';
import {HISTORY_LIMIT} from './history-protocol.mjs';
import {parseSyncWrite,syncHashes,syncReadResult,stableStringify} from './sync-protocol.mjs';
import {retireMiniGamesDesktop} from './app-center-games-cutover.mjs';
import {removeRetiredDesktop} from './retired-components.mjs';

const reject=status=>{throw Object.assign(Error('Sync request rejected'),{status});};
const cleanDesktop=value=>removeRetiredDesktop(retireMiniGamesDesktop(value));
const emptyDesktop=()=>({schemaVersion:1,navConfig:[],baseConfig:{}});
const bytes=value=>Buffer.byteLength(JSON.stringify(value));

export function createSync(pool,{initialDesktop}={}){
 if(!validDesktop(initialDesktop))throw Error('Invalid initial desktop');
 const defaults=cleanDesktop(structuredClone(initialDesktop));
 const transaction=createSessionTransaction(pool);
 async function current(db,owner,state){
  const rows=(await db.query('SELECT kind,revision,document FROM aitab_lite.documents WHERE owner_id=$1 ORDER BY kind FOR UPDATE',[owner])).rows;
  const desktop=rows.find(row=>row.kind==='desktop'),apps=rows.find(row=>row.kind==='apps');
  for(const [row,validate] of [[desktop,validDesktop],[apps,validApps]])if(row&&(!Number.isSafeInteger(Number(row.revision))||Number(row.revision)<1||!validate(row.document)))reject(502);
  const cursor=Number(state.cursor),timestamp=Number(state.sync_timestamp);
  if(!Number.isSafeInteger(cursor)||cursor<1||!Number.isSafeInteger(timestamp)||timestamp<0||typeof state.enabled!=='boolean')reject(502);
  const values={desktop:desktop?cleanDesktop(desktop.document):structuredClone(defaults),apps:apps?apps.document:emptyApps()};
  const noteRows=state.enabled?(await db.query('SELECT document FROM aitab_lite.notes_v2 WHERE owner_id=$1 ORDER BY note_id',[owner])).rows.map(row=>row.document):[];
  const notes=state.enabled?snapshotVisibleNotes(noteRows):structuredClone(values.apps.notes);
  const expected={desktopRevision:desktop?Number(desktop.revision):0,appsRevision:apps?Number(apps.revision):0,notesCursor:cursor,notesEnabled:state.enabled};
  const snapshot={...values,notes,expected,timestamp};
  if(bytes(snapshot)>32*1024*1024)reject(413);
  return {snapshot,noteRows};
 }
 return Object.freeze({
  read(token,known={}){return transaction(token,async(db,owner)=>{
   const state=await lockNotesState(db,owner),{snapshot}=await current(db,owner,state);
   return syncReadResult(snapshot,known);
  });},
  write(token,input){
   const request=parseSyncWrite(input),hash=createHash('sha256').update(stableStringify(request)).digest('hex');
   return transaction(token,async(db,owner)=>{
    const state=await lockNotesState(db,owner);
    const receipt=(await db.query('SELECT request_hash,result FROM aitab_lite.sync_receipts WHERE owner_id=$1 AND request_id=$2',[owner,request.requestId])).rows[0];
    if(receipt){if(receipt.request_hash!==hash)reject(409);return receipt.result;}
    const {snapshot:live,noteRows}=await current(db,owner,state);
    if(!isDeepStrictEqual(live.expected,request.expected)||live.timestamp!==request.baseTimestamp||syncHashes(live).dataHash!==request.baseDataHash)reject(409);
    const removed=new Set(request.removedModules),has=name=>Object.hasOwn(request.modules,name);
    const desktop=cleanDesktop(removed.has('desktop')?emptyDesktop():has('desktop')?request.modules.desktop:live.desktop);
    const apps=structuredClone(removed.has('apps')?emptyApps():has('apps')?request.modules.apps:live.apps);
    let notes=removed.has('notes')?[]:has('notes')?request.modules.notes:state.enabled?live.notes:apps.notes;
    if(state.enabled){
     if(has('apps')&&!isDeepStrictEqual(apps.notes,live.apps.notes))reject(409);
     apps.notes=structuredClone(live.apps.notes);
    }
    else if(has('notes')||removed.has('notes')){
     if((has('apps')||removed.has('apps'))&&!isDeepStrictEqual(apps.notes,notes))reject(400);
     apps.notes=structuredClone(notes);
    }
    if(!validDesktop(desktop)||!validApps(apps)||bytes(desktop)>500000)reject(400);
    const plan=state.enabled?planNotesRestore(noteRows,notes,{cursor:live.expected.notesCursor,now:Date.now(),requestId:request.requestId}):{changes:[],cursor:live.expected.notesCursor};
    if(!state.enabled)notes=structuredClone(apps.notes);
    if(isDeepStrictEqual(desktop,live.desktop)&&isDeepStrictEqual(apps,live.apps)&&!plan.changes.length){
     const result={requestId:request.requestId,expected:live.expected,timestamp:live.timestamp,...syncHashes(live)};
     await db.query('INSERT INTO aitab_lite.sync_receipts(owner_id,request_id,request_hash,result) VALUES($1,$2,$3,$4::jsonb)',[owner,request.requestId,hash,JSON.stringify(result)]);
     return result;
    }
    const backupSnapshotId=randomUUID();
    const backup={schemaVersion:1,desktop:live.desktop,apps:live.apps,notes:live.notes,expected:live.expected};
    await db.query(`INSERT INTO aitab_lite.history_snapshots(owner_id,id,ordinal,label,reason,snapshot)
      SELECT $1,$2,COALESCE(MAX(ordinal),0)+1,$3,'before-restore',$4::jsonb FROM aitab_lite.history_snapshots WHERE owner_id=$1`,[owner,backupSnapshotId,'同步前自动保存',JSON.stringify(backup)]);
    const expected={...live.expected};
    for(const [kind,document,previous,key] of [['desktop',desktop,live.desktop,'desktopRevision'],['apps',apps,live.apps,'appsRevision']]){
     if(expected[key]!==0&&isDeepStrictEqual(document,previous))continue;
     if(!Number.isSafeInteger(expected[key]+1))reject(409);
     const result=expected[key]===0?await db.query(`INSERT INTO aitab_lite.documents(owner_id,kind,revision,document) VALUES($1,$2,1,$3::jsonb) ON CONFLICT(owner_id,kind) DO NOTHING RETURNING revision`,[owner,kind,JSON.stringify(document)]):await db.query('UPDATE aitab_lite.documents SET document=$3::jsonb,revision=revision+1,updated_at=now() WHERE owner_id=$1 AND kind=$2 AND revision=$4 RETURNING revision',[owner,kind,JSON.stringify(document),expected[key]]);
     if(result.rowCount!==1)reject(409);expected[key]=Number(result.rows[0].revision);
    }
    for(const change of plan.changes)await db.query(`INSERT INTO aitab_lite.notes_v2(owner_id,note_id,cursor,document) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(owner_id,note_id) DO UPDATE SET cursor=EXCLUDED.cursor,document=EXCLUDED.document`,[owner,change.note.id,change.cursor,JSON.stringify(change.note)]);
    if(plan.changes.length)await db.query('UPDATE aitab_lite.notes_state SET cursor=$2 WHERE owner_id=$1',[owner,plan.cursor]);
    expected.notesCursor=plan.cursor;
    if(state.enabled)notes=snapshotVisibleNotes((await db.query('SELECT document FROM aitab_lite.notes_v2 WHERE owner_id=$1 ORDER BY note_id',[owner])).rows.map(row=>row.document));
    const timestamp=await advanceSyncTimestamp(db,owner);
    const result={requestId:request.requestId,backupSnapshotId,expected,timestamp,...syncHashes({desktop,apps,notes})};
    await db.query('INSERT INTO aitab_lite.sync_receipts(owner_id,request_id,request_hash,result) VALUES($1,$2,$3,$4::jsonb)',[owner,request.requestId,hash,JSON.stringify(result)]);
    await db.query('DELETE FROM aitab_lite.history_snapshots WHERE owner_id=$1 AND id IN (SELECT id FROM aitab_lite.history_snapshots WHERE owner_id=$1 ORDER BY ordinal DESC OFFSET $2)',[owner,HISTORY_LIMIT]);
    return result;
   });
  },
 });
}
