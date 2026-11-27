import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {session,guardedBatch} from './security.mjs';
import {validDesktop,validApps,emptyApps} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {retireMiniGamesDesktop} from '../../webos/ddli-lite/src/app-center-games-cutover.mjs';
import {removeRetiredDesktop} from '../../webos/ddli-lite/src/retired-components.mjs';
import {parseNotesPush,parseNotesSync} from '../../webos/ddli-lite/src/notes-v2-protocol.mjs';
import {mergeNote} from '../../webos/ddli-lite/src/notes-v2-merge.mjs';
import {notesSyncPage,NOTES_PAGE_ROWS} from '../../webos/ddli-lite/src/notes-v2-page.mjs';
import {snapshotVisibleNotes,planNotesRestore} from '../../webos/ddli-lite/src/history-notes.mjs';
import {HISTORY_LIMIT,parseHistoryCreate,parseHistoryRestore} from '../../webos/ddli-lite/src/history-protocol.mjs';
import {parseSyncWrite,syncHashes,syncReadResult,stableStringify} from '../../webos/ddli-lite/src/sync-protocol.mjs';

const reject=status=>{throw Object.assign(Error('Personal request rejected'),{status});};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const cleanDesktop=value=>removeRetiredDesktop(retireMiniGamesDesktop(value));
const uuid=value=>parseHistoryCreate({requestId:value}).requestId;
const bytes=value=>Buffer.byteLength(JSON.stringify(value));
const parse=value=>JSON.parse(value);
const validators={desktop:validDesktop,apps:validApps};
// Chunk by UTF-16 units well below D1's row limit, without splitting a surrogate pair.
function chunks(text){
 const result=[];
 for(let start=0;start<text.length;){let end=Math.min(start+100000,text.length);
  if(end<text.length&&text.charCodeAt(end-1)>=0xd800&&text.charCodeAt(end-1)<=0xdbff)end--;
  result.push({content:text.slice(start,end),reference:text.slice(Math.max(0,start-2048),Math.min(text.length,end+2048))});start=end;
 }
 return result;
}
function grouped(rows,key){const map=new Map();for(const row of rows){const k=key(row);map.set(k,(map.get(k)||'')+row.content);}return map;}
const receiptKey=r=>JSON.stringify([r.note_id,Number(r.client_seq)]);

// Reads are one D1 transaction. The version assertion and all writes are another;
// competing personal operations retry from a fresh, consistent snapshot.
export function createPersonalServices({db}) {
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
 async function load(token,{device='',requestId='',snapshotId='',notes=false,since=null,noteIds=[],receiptItems=[]}={}){
  const owner=(await session(db,token)).id;
  for(;;){
   let selected=noteIds,more=false,version=null;
   if(notes||since!==null||snapshotId){
    const pre=(await guardedBatch(db,token,[
     stmt('SELECT version FROM personal_versions WHERE owner_id=?',owner),
     stmt(`SELECT n.note_id,n.cursor,COALESCE((SELECT SUM(length(CAST(c.content AS BLOB))) FROM notes_v2_chunks c WHERE c.owner_id=n.owner_id AND c.note_id=n.note_id),length(CAST(n.document AS BLOB))) AS size FROM notes_v2 n WHERE n.owner_id=? AND ? IS NOT NULL AND n.cursor>? ORDER BY n.cursor,n.note_id LIMIT ?`,owner,since,since,NOTES_PAGE_ROWS+1),
     stmt(`SELECT COALESCE(SUM(json_extract(document,'$.snapshotBytes')),0) AS size FROM notes_v2 WHERE owner_id=? AND ?=1 AND json_extract(document,'$.deleted')=0`,owner,notes?1:0),
     stmt('SELECT COALESCE(SUM(length(CAST(content AS BLOB))),0) AS size FROM history_snapshot_chunks WHERE owner_id=? AND id=?',owner,snapshotId),
     stmt('SELECT 1 FROM history_receipts WHERE owner_id=? AND request_id=?',owner,requestId)
    ])).map(r=>r.results||[]);
    if(pre[4].length)return load(token,{requestId});
    version=Number(pre[0][0]?.version||0);
    if(notes&&Number(pre[2][0]?.size||0)>32*1024*1024||Number(pre[3][0]?.size||0)>32*1024*1024)reject(413);
    if(since!==null){let total=0;selected=[];
     for(const row of pre[1]){const size=Number(row.size);
      if(selected.length&&(total+size>4*1024*1024||selected.length>=NOTES_PAGE_ROWS)){more=true;break;}
      selected.push(row.note_id);total+=size;
     }
    }
   }
   const ids=JSON.stringify(selected),items=JSON.stringify(receiptItems);
   const versionFilter='(? IS NULL OR COALESCE((SELECT version FROM personal_versions WHERE owner_id=?),0)=?)';
   const noteFilter=`( ?=1 OR (?=2 AND json_extract(document,'$.deleted')=0) OR note_id IN (SELECT value FROM json_each(?)) )`;
   const chunkFilter=`( ?=1 OR (?=2 AND EXISTS(SELECT 1 FROM notes_v2 n WHERE n.owner_id=notes_v2_chunks.owner_id AND n.note_id=notes_v2_chunks.note_id AND json_extract(n.document,'$.deleted')=0)) OR note_id IN (SELECT value FROM json_each(?)) )`;
   const noteMode=notes==='visible'?2:notes?1:0;
   const receiptFilter=`note_id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND (client_seq=(SELECT MAX(r2.client_seq) FROM notes_receipts r2 WHERE r2.owner_id=notes_receipts.owner_id AND r2.device_id=notes_receipts.device_id AND r2.note_id=notes_receipts.note_id) OR EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.id')=notes_receipts.note_id AND json_extract(j.value,'$.clientSeq')=notes_receipts.client_seq))`;
   const queries=[
    stmt('SELECT version,timestamp FROM personal_versions WHERE owner_id=?',owner),
    stmt('SELECT kind,revision,document,updated_at FROM documents WHERE owner_id=?',owner),
    stmt('SELECT enabled,cursor,legacy_snapshot FROM notes_state WHERE owner_id=?',owner),
    stmt(`SELECT note_id,cursor,document FROM notes_v2 WHERE owner_id=? AND ${noteFilter} AND ${versionFilter} ORDER BY cursor,note_id`,owner,noteMode,noteMode,ids,version,owner,version),
    stmt(`SELECT note_id,client_seq,request_hash,action,result FROM notes_receipts WHERE owner_id=? AND device_id=? AND ${receiptFilter}`,owner,device,items,items),
    stmt('SELECT id,ordinal,label,reason,created_at FROM history_snapshots WHERE owner_id=? ORDER BY ordinal DESC',owner),
    stmt('SELECT id,label,reason,created_at,snapshot FROM history_snapshots WHERE 0'),
    stmt('SELECT request_hash,action,result FROM history_receipts WHERE owner_id=? AND request_id=?',owner,requestId),
    stmt(`SELECT note_id,part,content FROM notes_v2_chunks WHERE owner_id=? AND ${chunkFilter} AND ${versionFilter} ORDER BY note_id,part`,owner,noteMode,noteMode,ids,version,owner,version),
    stmt(`SELECT c.note_id,c.client_seq,c.part,c.content FROM notes_receipt_chunks c WHERE c.owner_id=? AND c.device_id=? AND EXISTS(SELECT 1 FROM notes_receipts WHERE owner_id=c.owner_id AND device_id=c.device_id AND note_id=c.note_id AND client_seq=c.client_seq AND ${receiptFilter}) ORDER BY c.note_id,c.client_seq,c.part`,owner,device,items,items),
    stmt('SELECT part,content FROM history_snapshot_chunks WHERE 0'),
   ];
   const rows=(await guardedBatch(db,token,queries)).map(r=>r.results||[]);
   const actual=Number(rows[0][0]?.version||0);if(version!==null&&actual!==version)continue;
   if(snapshotId){
    const target=(await guardedBatch(db,token,[
     stmt('SELECT version FROM personal_versions WHERE owner_id=?',owner),
     stmt(`SELECT id,label,reason,created_at,snapshot FROM history_snapshots WHERE owner_id=? AND id=? AND ${versionFilter}`,owner,snapshotId,actual,owner,actual),
     stmt(`SELECT part,content FROM history_snapshot_chunks WHERE owner_id=? AND id=? AND ${versionFilter} ORDER BY part`,owner,snapshotId,actual,owner,actual)
    ])).map(r=>r.results||[]);
    if(Number(target[0][0]?.version||0)!==actual)continue;rows[6]=target[1];rows[10]=target[2];
   }
   const docs=new Map(rows[1].map(r=>[r.kind,{revision:Number(r.revision),document:parse(r.document)}]));
   const state=rows[2][0]||{enabled:0,cursor:1,legacy_snapshot:null};
   const noteChunks=grouped(rows[8],r=>r.note_id),receiptChunks=grouped(rows[9],receiptKey),snapshotChunks=rows[10].map(r=>r.content).join('');
   return {owner,version:actual,timestamp:Math.max(Number(rows[0][0]?.timestamp||0),...rows[1].map(r=>Number(r.updated_at)||0)),docs,more,state:{enabled:!!state.enabled,cursor:Number(state.cursor),legacySnapshot:state.legacy_snapshot},
    notes:rows[3].map(r=>({cursor:Number(r.cursor),document:parse(noteChunks.get(r.note_id)??r.document)})),
    receipts:rows[4].map(r=>({...r,client_seq:Number(r.client_seq),result:parse(receiptChunks.get(receiptKey(r))??r.result)})),
    snapshots:rows[5],target:rows[6][0]?{...rows[6][0],snapshot:parse(snapshotChunks||rows[6][0].snapshot)}:null,
    receipt:rows[7][0]?{...rows[7][0],result:parse(rows[7][0].result)}:null};
  }
 }
 async function commit(token,s,statements,timestamp=Math.max(s.timestamp+1,Date.now())){
  try{
   await guardedBatch(db,token,[
    stmt('INSERT OR IGNORE INTO personal_versions(owner_id,version,timestamp) VALUES(?,0,0)',s.owner),
    stmt('INSERT INTO personal_guards(valid) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM personal_versions WHERE owner_id=? AND version=?)',s.owner,s.version),
    stmt('UPDATE personal_versions SET version=version+1,timestamp=? WHERE owner_id=?',timestamp,s.owner),...statements]);
   return true;
  }catch(error){if(String(error?.message||error).includes('personal_version_conflict'))return false;throw error;}
 }
 async function commitSyncReceipt(token,s,id,hash,result){
  try{
   await guardedBatch(db,token,[
    stmt('INSERT OR IGNORE INTO personal_versions(owner_id,version,timestamp) VALUES(?,0,0)',s.owner),
    stmt('INSERT INTO personal_guards(valid) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM personal_versions WHERE owner_id=? AND version=?)',s.owner,s.version),
    ...syncReceiptOps(s.owner,id,hash,result)
   ]);
   return true;
  }catch(error){if(String(error?.message||error).includes('personal_version_conflict'))return false;throw error;}
 }
 const syncReceiptOps=(owner,id,hash,result)=>[
  stmt("INSERT OR IGNORE INTO history_receipts(owner_id,request_id,request_hash,action,result) VALUES(?,?,?,'sync',?)",owner,id,hash,JSON.stringify(result)),
  stmt("INSERT INTO personal_guards(valid) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM history_receipts WHERE owner_id=? AND request_id=? AND request_hash=? AND action='sync')",owner,id,hash)
 ];
 const stateWrite=(owner,state)=>stmt(`INSERT INTO notes_state(owner_id,enabled,cursor,legacy_snapshot) VALUES(?,?,?,?)
  ON CONFLICT(owner_id) DO UPDATE SET enabled=excluded.enabled,cursor=excluded.cursor,legacy_snapshot=excluded.legacy_snapshot`,owner,state.enabled?1:0,state.cursor,state.legacySnapshot);
 const noteWrites=(owner,changes)=>{
  const operations=[];for(const {cursor,note} of new Map(changes.map(c=>[c.note.id,c])).values()){
   operations.push(stmt(`INSERT INTO notes_v2(owner_id,note_id,cursor,document,reference_text) VALUES(?,?,?,?,'')
    ON CONFLICT(owner_id,note_id) DO UPDATE SET cursor=excluded.cursor,document=excluded.document,reference_text=excluded.reference_text`,owner,note.id,cursor,JSON.stringify({deleted:note.deleted,snapshotBytes:bytes({id:note.id,title:note.title,content:note.content,fixed:note.fixed,ct:note.ct,conflictOf:note.conflictOf??null})})));
   operations.push(stmt('DELETE FROM notes_v2_chunks WHERE owner_id=? AND note_id=?',owner,note.id));
   for(const [part,chunk] of chunks(JSON.stringify(note)).entries())operations.push(stmt('INSERT INTO notes_v2_chunks(owner_id,note_id,part,content,reference_text) VALUES(?,?,?,?,?)',owner,note.id,part,chunk.content,chunk.reference));
  }return operations;
 };
 const docWrite=(owner,kind,revision,document,now=Date.now())=>stmt(`INSERT INTO documents(owner_id,kind,revision,document,updated_at) VALUES(?,?,?,?,?)
  ON CONFLICT(owner_id,kind) DO UPDATE SET revision=excluded.revision,document=excluded.document,updated_at=excluded.updated_at`,owner,kind,revision,JSON.stringify(document),now);
 function stored(s,kind){const row=s.docs.get(kind);if(!row)return null;
  if(!Number.isSafeInteger(row.revision)||row.revision<1||!validators[kind](row.document))reject(502);
  return {revision:row.revision,document:kind==='desktop'?cleanDesktop(row.document):row.document};}
 const documents={
  async read(token,kind){if(!Object.hasOwn(validators,kind))reject(400);const s=await load(token);return {owner:s.owner,stored:stored(s,kind),...(kind==='apps'?{notesV2:s.state.enabled}:{})};},
  async write(token,kind,expectedRevision,document){
   if(!Object.hasOwn(validators,kind))reject(400);if(kind==='desktop')document=cleanDesktop(document);
   if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||expectedRevision>=Number.MAX_SAFE_INTEGER||!validators[kind](document)||bytes(document)>500000)reject(400);
   for(;;){const s=await load(token),old=stored(s,kind),revision=old?.revision||0;
    if(kind==='apps'&&s.state.enabled&&!isDeepStrictEqual(document.notes,old?.document.notes||[]))return {owner:s.owner,conflict:true,currentRevision:revision,notesV2:true};
    if(revision!==expectedRevision)return {owner:s.owner,conflict:true,currentRevision:revision};
    if(await commit(token,s,[docWrite(s.owner,kind,revision+1,document)]))return {owner:s.owner,revision:revision+1};
   }
  }
 };
 const notes={
  async sync(token,input){const q=parseNotesSync(input),s=await load(token,{since:q.probe?null:q.since});if(q.probe)return {empty:!s.state.enabled};if(q.since>s.state.cursor)reject(409);
   const page=notesSyncPage(s.notes,q.since,s.state.cursor);if(s.more&&!page.hasMore){page.hasMore=true;page.serverTime=s.notes.at(-1).cursor;}return page;},
  async push(token,input){const batch=parseNotesPush(input);
   for(;;){const replicas=batch.notes.map(()=>randomUUID()),requested=batch.notes.map(item=>item.id);
    if(new Set([...replicas,...requested]).size!==new Set(requested).size+replicas.length)continue;
    const s=await load(token,{device:batch.deviceId,noteIds:[...requested,...replicas],receiptItems:batch.notes}),now=Date.now(),changes=[],receipts=[],results=[];
    if(s.notes.some(row=>replicas.includes(row.document.id)))continue;
    if(!Number.isSafeInteger(now)||now<1)throw Error('Invalid server time');
    const wasEnabled=s.state.enabled,current=new Map(s.notes.map(r=>[r.document.id,r.document]));let cursor=s.state.cursor;
    function put(note){if(!Number.isSafeInteger(++cursor))reject(409);current.set(note.id,note);changes.push({cursor,note});}
    if(!s.state.enabled){const legacy=s.docs.get('apps')?.document;
     for(const note of legacy?.notes||[]){const item=parseNotesPush({deviceId:'legacy-migration',notes:[{action:'add',id:note.id,title:note.title,content:note.content,fixed:note.fixed,ct:Math.max(1,Math.floor(note.ct)),version:0,clientSeq:1,conflictOf:null}]}).notes[0];
      put(mergeNote(null,item,{deviceId:'legacy-migration',now,newId:randomUUID}).changes[0]);}
     s.state.enabled=true;s.state.legacySnapshot=JSON.stringify(legacy||null);
    }
    if(replicas.some(id=>current.has(id)))continue;
    for(const [index,item] of batch.notes.entries()){const hash=digest(item),matching=s.receipts.filter(r=>r.note_id===item.id),receipt=matching.find(r=>r.client_seq===item.clientSeq);
     if(receipt){if(receipt.request_hash!==hash)reject(409);results.push(receipt.result);continue;}
     const last=matching.reduce((a,b)=>!a||a.client_seq<b.client_seq?b:a,null);if(last&&last.client_seq>=item.clientSeq)reject(409);
     const old=current.get(item.id)||null,legacyDelete=item.action==='delete'&&item.version===0&&last?.action==='add'&&last.result.status==='ok'&&last.result.version===old?.version&&last.client_seq+1===item.clientSeq;
     const replicaId=replicas[index];
     const merged=mergeNote(old,item,{deviceId:batch.deviceId,now,newId:()=>replicaId,legacyDelete});for(const note of merged.changes)put(note);
     const record={note_id:item.id,client_seq:item.clientSeq,request_hash:hash,action:item.action,result:merged.result};s.receipts.push(record);receipts.push(record);results.push(merged.result);
    }
    s.state.cursor=cursor;
    const operations=[...noteWrites(s.owner,changes),stateWrite(s.owner,s.state)];
    for(const r of receipts){
     operations.push(stmt("INSERT INTO notes_receipts(owner_id,device_id,note_id,client_seq,request_hash,action,result) VALUES(?,?,?,?,?,?,'{}')",s.owner,batch.deviceId,r.note_id,r.client_seq,r.request_hash,r.action));
     for(const [part,chunk] of chunks(JSON.stringify(r.result)).entries())operations.push(stmt('INSERT INTO notes_receipt_chunks(owner_id,device_id,note_id,client_seq,part,content) VALUES(?,?,?,?,?,?)',s.owner,batch.deviceId,r.note_id,r.client_seq,part,chunk.content));
    }
    if(await commit(token,s,operations,changes.length||!wasEnabled?undefined:s.timestamp))return {results};
   }
  }
 };
 function current(s){const desktop=stored(s,'desktop'),apps=stored(s,'apps');if(!desktop||!apps)reject(409);
  // History stores the exact pre-cutover desktop, as does the original service.
  const raw=s.docs.get('desktop').document;
  const expected={desktopRevision:desktop.revision,appsRevision:apps.revision,notesCursor:s.state.cursor,notesEnabled:s.state.enabled};
  for(const key of ['desktopRevision','appsRevision','notesCursor'])if(!Number.isSafeInteger(expected[key])||expected[key]<1)reject(502);
  const snapshot={schemaVersion:1,desktop:raw,apps:apps.document,notes:s.state.enabled?snapshotVisibleNotes(s.notes.map(r=>r.document)):structuredClone(apps.document.notes),expected};
  if(bytes(snapshot)>32*1024*1024)reject(413);return snapshot;
 }
 function replay(s,hash,action){if(!s.receipt)return null;if(s.receipt.request_hash!==hash||s.receipt.action!==action)reject(409);return s.receipt.result;}
 function snapshotOps(s,id,label,reason,snapshot,now){
  const operations=[stmt("INSERT INTO history_snapshots(owner_id,id,ordinal,label,reason,created_at,snapshot,reference_text) VALUES(?,?,?,?,?,?,'{}','')",s.owner,id,(Number(s.snapshots[0]?.ordinal)||0)+1,label,reason,now)];
  for(const [part,chunk] of chunks(JSON.stringify(snapshot)).entries())operations.push(stmt('INSERT INTO history_snapshot_chunks(owner_id,id,part,content,reference_text) VALUES(?,?,?,?,?)',s.owner,id,part,chunk.content,chunk.reference));
  operations.push(stmt('DELETE FROM history_snapshots WHERE owner_id=? AND id IN (SELECT id FROM history_snapshots WHERE owner_id=? ORDER BY ordinal DESC LIMIT -1 OFFSET ?)',s.owner,s.owner,HISTORY_LIMIT));return operations;
 }
 const receiptWrite=(owner,id,hash,action,result)=>stmt('INSERT INTO history_receipts(owner_id,request_id,request_hash,action,result) VALUES(?,?,?,?,?)',owner,id,hash,action,JSON.stringify(result));
 const history={
  async receipt(token,id){const s=await load(token,{requestId:uuid(id)});return s.receipt?{found:true,action:s.receipt.action,result:s.receipt.result}:{found:false};},
  async list(token){const s=await load(token);return {limit:HISTORY_LIMIT,snapshots:s.snapshots.slice(0,HISTORY_LIMIT).map(r=>({snapshotId:r.id,label:r.label,reason:r.reason,createdAt:new Date(r.created_at).toISOString()}))};},
  async preview(token,id){const s=await load(token,{snapshotId:uuid(id),notes:'visible'});if(!s.target)reject(404);const live=current(s),r=s.target;return {snapshotId:r.id,label:r.label,reason:r.reason,createdAt:new Date(r.created_at).toISOString(),snapshot:r.snapshot,expected:live.expected};},
  async create(token,input){const request=parseHistoryCreate(input),hash=digest({action:'create',...request});
   for(;;){const s=await load(token,{requestId:request.requestId,notes:'visible'}),old=replay(s,hash,'create');if(old)return old;
    const snapshot=current(s),id=randomUUID(),now=Date.now(),result={requestId:request.requestId,snapshotId:id,label:request.label,createdAt:new Date(now).toISOString(),reason:'manual'};
    if(await commit(token,s,[...snapshotOps(s,id,request.label,'manual',snapshot,now),receiptWrite(s.owner,request.requestId,hash,'create',result)],s.timestamp))return result;
   }
  },
  async restore(token,input){const request=parseHistoryRestore(input),hash=digest({action:'restore',...request});
   for(;;){const s=await load(token,{requestId:request.requestId,snapshotId:request.snapshotId,notes:true}),old=replay(s,hash,'restore');if(old)return old;
    const live=current(s);if(!isDeepStrictEqual(live.expected,request.expected))reject(409);if(!s.target)reject(404);
    const target=s.target.snapshot;if(target?.schemaVersion!==1||!validDesktop(target.desktop)||!validApps(target.apps)||!Array.isArray(target.notes)||typeof target.expected?.notesEnabled!=='boolean')reject(502);
    const desktop=request.scopes.includes('desktop')?cleanDesktop(target.desktop):live.desktop,apps=structuredClone(live.apps);
    if(request.scopes.includes('todos')){apps.todo=structuredClone(target.apps.todo);apps.todoFolder=structuredClone(target.apps.todoFolder);}
    let plan={changes:[],cursor:live.expected.notesCursor};
    if(request.scopes.includes('notes')){if(s.state.enabled){const targetNotes=target.expected.notesEnabled?target.notes:target.apps.notes.map(note=>({...note,ct:Math.max(1,Math.floor(note.ct))}));
      plan=planNotesRestore(s.notes.map(r=>r.document),targetNotes,{cursor:live.expected.notesCursor,now:Date.now(),requestId:request.requestId});
     }else{if(target.expected.notesEnabled)reject(409);apps.notes=structuredClone(target.apps.notes);}}
    if(!validDesktop(desktop)||!validApps(apps)||bytes(desktop)>500000)reject(413);
    const next={...live.expected},operations=[];
    for(const [kind,document,previous,key] of [['desktop',desktop,live.desktop,'desktopRevision'],['apps',apps,live.apps,'appsRevision']]){
     if(isDeepStrictEqual(document,previous))continue;if(!Number.isSafeInteger(next[key]+1))reject(409);operations.push(docWrite(s.owner,kind,++next[key],document));}
    operations.push(...noteWrites(s.owner,plan.changes));if(plan.changes.length){s.state.cursor=plan.cursor;operations.push(stateWrite(s.owner,s.state));}next.notesCursor=plan.cursor;
    const backupSnapshotId=randomUUID(),result={requestId:request.requestId,snapshotId:request.snapshotId,backupSnapshotId,scopes:request.scopes,expected:next};
    operations.push(...snapshotOps(s,backupSnapshotId,'恢复前自动保存','before-restore',live,Date.now()),receiptWrite(s.owner,request.requestId,hash,'restore',result));
    if(await commit(token,s,operations,isDeepStrictEqual(next,live.expected)?s.timestamp:undefined))return result;
   }
  }
 };
 function createSync({initialDesktop}){
  if(!validDesktop(initialDesktop)||bytes(initialDesktop)>500000)throw Error('Invalid sync configuration');
  const defaults=structuredClone(initialDesktop);
  function snapshot(s){
   const desktop=stored(s,'desktop'),apps=stored(s,'apps'),document=apps?.document||emptyApps();
   const expected={desktopRevision:desktop?.revision||0,appsRevision:apps?.revision||0,notesCursor:s.state.cursor,notesEnabled:s.state.enabled};
   if(!Number.isSafeInteger(expected.notesCursor)||expected.notesCursor<1||!Number.isSafeInteger(s.timestamp)||s.timestamp<0)reject(502);
   const value={desktop:desktop?.document||cleanDesktop(structuredClone(defaults)),apps:document,
    notes:s.state.enabled?snapshotVisibleNotes(s.notes.map(r=>r.document)):structuredClone(document.notes),expected,timestamp:s.timestamp};
   if(bytes(value)>32*1024*1024)reject(413);return value;
  }
  return {
   async read(token,known={}){return syncReadResult(snapshot(await load(token,{notes:'visible'})),known);},
   async write(token,input){
    const request=parseSyncWrite(input),hash=createHash('sha256').update(stableStringify({action:'sync',...request})).digest('hex');
    for(;;){
     const s=await load(token,{requestId:request.requestId,notes:true}),old=replay(s,hash,'sync');if(old)return old;
     const live=snapshot(s),hashes=syncHashes(live);
     if(request.baseTimestamp!==live.timestamp||request.baseDataHash!==hashes.dataHash||!isDeepStrictEqual(request.expected,live.expected))reject(409);
     const modules=request.modules,removed=new Set(request.removedModules);
     const desktop=removed.has('desktop')?{schemaVersion:1,navConfig:[],baseConfig:{}}:Object.hasOwn(modules,'desktop')?cleanDesktop(modules.desktop):live.desktop;
     const apps=structuredClone(removed.has('apps')?emptyApps():modules.apps??live.apps);
     const hasNotes=removed.has('notes')||Object.hasOwn(modules,'notes');
     let notes=removed.has('notes')?[]:hasNotes?structuredClone(modules.notes):structuredClone(live.notes);
     if(s.state.enabled){
      if(Object.hasOwn(modules,'apps')&&!isDeepStrictEqual(apps.notes,live.apps.notes))reject(409);
      apps.notes=structuredClone(live.apps.notes);
     }else{
      if(hasNotes&&(Object.hasOwn(modules,'apps')||removed.has('apps'))&&!isDeepStrictEqual(apps.notes,notes))reject(400);
      if(hasNotes)apps.notes=structuredClone(notes);else notes=structuredClone(apps.notes);
     }
     if(!validDesktop(desktop)||!validApps(apps))reject(400);
     if(bytes(desktop)>500000||bytes(apps)>500000)reject(413);
     const now=Math.max(s.timestamp+1,Date.now());if(!Number.isSafeInteger(now)||now>=Number.MAX_SAFE_INTEGER)reject(409);
     const plan=s.state.enabled?planNotesRestore(s.notes.map(r=>r.document),notes,{cursor:s.state.cursor,now,requestId:request.requestId}):{changes:[],cursor:s.state.cursor};
     if(s.state.enabled){
      const rows=new Map(s.notes.map(row=>[row.document.id,row]));
      for(const change of plan.changes)rows.set(change.note.id,{cursor:change.cursor,document:change.note});
      notes=snapshotVisibleNotes([...rows.values()].sort((a,b)=>a.cursor-b.cursor||a.document.id.localeCompare(b.document.id)).map(row=>row.document));
     }
     const targetHashes=syncHashes({desktop,apps,notes});
     if(targetHashes.dataHash===hashes.dataHash){
      const result={requestId:request.requestId,expected:live.expected,timestamp:live.timestamp,...hashes};
      if(await commitSyncReceipt(token,s,request.requestId,hash,result))return result;
      continue;
     }
     const next={...live.expected},operations=[];
     for(const [kind,document,key] of [['desktop',desktop,'desktopRevision'],['apps',apps,'appsRevision']]){
      const previous=stored(s,kind);if(previous&&isDeepStrictEqual(document,previous.document))continue;
      if(!Number.isSafeInteger(next[key]+1))reject(409);
      operations.push(docWrite(s.owner,kind,++next[key],document,now));
     }
     operations.push(...noteWrites(s.owner,plan.changes));
     if(plan.changes.length){s.state.cursor=plan.cursor;operations.push(stateWrite(s.owner,s.state));}next.notesCursor=plan.cursor;
     const backup={schemaVersion:1,desktop:s.docs.get('desktop')?.document||structuredClone(defaults),apps:live.apps,notes:live.notes,expected:live.expected};
     const backupSnapshotId=randomUUID(),result={requestId:request.requestId,expected:next,timestamp:now,...targetHashes,backupSnapshotId};
     operations.push(...snapshotOps(s,backupSnapshotId,'同步前自动保存','before-sync',backup,now),...syncReceiptOps(s.owner,request.requestId,hash,result));
     if(await commit(token,s,operations,now))return result;
    }
   }
  };
 }
 return {documents,notes,history,createSync};
}
