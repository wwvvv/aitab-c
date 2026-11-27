import {createHash} from 'node:crypto';
export const notesStoreModulePath='/chunks/store-CuC1e9UV.js';
export const notesContentModulePath='/chunks/Content-C5CDrI3p.js';
// Synchronous safety copy for the gap between pagehide and IndexedDB commit.
// It contains only dirty notes, is partitioned by account AND tab, and is
// removed by compare-and-delete only after a successful durable transaction.
export function createItabNotesCheckpoint(storage,tabId){
 const prefix='ddli2331-notes-checkpoint-v1:',ownerKey='ddli2331-cache-owner';
 const owner=()=>storage.getItem(ownerKey);
 const scope=value=>prefix+encodeURIComponent(JSON.stringify(value))+':';
 const keys=match=>{const found=[];for(let index=0;index<storage.length;index++){const key=storage.key(index);if(key?.startsWith(match))found.push(key);}return found;};
 function validRows(rows){return Array.isArray(rows)&&rows.every(row=>row&&typeof row==='object'&&typeof row.id==='string'&&row.id.length>0&&row.id.length<=128&&(!row.content||typeof row.content==='string')&&(!row.title||typeof row.title==='string'));}
 return {
  owner,
  save(base,rows){
   const account=owner(),notes=rows.filter(row=>row?.is_dirty),ids=new Set(notes.map(row=>String(row.id)));
   const key=scope(account)+tabId,raw=JSON.stringify({schema:1,owner:account,base:base.filter(row=>ids.has(String(row.id))),notes});
   const previous=storage.getItem(key);try{storage.setItem(key,raw);return {key,raw,owner:account,written:true};}
   catch(error){return {key,raw,previous,owner:account,written:false,errorName:String(error?.name||'StorageError')};}
  },
  read(){
   const account=owner(),entries=[];
   for(const key of keys(scope(account))){
    const raw=storage.getItem(key);if(raw==null)continue;
    const data=JSON.parse(raw);
    if(data?.schema!==1||data.owner!==account||!validRows(data.base)||!validRows(data.notes)||data.notes.some(row=>!row.is_dirty))throw Error('Invalid notes recovery checkpoint');
    entries.push({key,raw,owner:account,data});
   }return entries;
  },
  remove(entry){const raw=entry?.written===false?entry.previous:entry?.raw;if(entry&&raw!=null&&storage.getItem(entry.key)===raw){storage.removeItem(entry.key);return true;}return false;},
  clearAll(){for(const key of keys(prefix))storage.removeItem(key);}
 };
}
// Three-way reconciliation of ONE account's tab cache and shared IndexedDB.
// All dependencies are arguments/local declarations: this function is embedded
// verbatim into the digest-pinned original module, not served as a new UI.
export function mergeItabNotesCaches(base,local,stored,newId){
 const copy=value=>JSON.parse(JSON.stringify(value));
 const map=rows=>new Map(rows.map(row=>[String(row.id),row]));
 const previous=map(base),mine=map(local),disk=map(stored),result=new Map(),replicas=[];
 const same=(a,b)=>!!a&&!!b&&JSON.stringify([a.title||'',a.content??'',!!a.fixed,!!a.deleted])===JSON.stringify([b.title||'',b.content??'',!!b.fixed,!!b.deleted]);
 const equal=(a,b)=>a===b||!!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(key=>JSON.stringify(a[key])===JSON.stringify(b[key]));
 const ids=new Set([...disk.keys(),...mine.keys(),...previous.keys()]);
 function preserve(note){
  if(!note||note.deleted)return;
  const title=String(note.title||'').startsWith('副本: ')?note.title:`副本: ${note.title||''}`;
  const desired={...copy(note),title,deleted:false};
  const found=[...stored,...local,...replicas].find(row=>String(row.conflictOf)===String(note.id)&&!row.deleted&&same(row,desired));
  if(found){replicas.push(copy(found));return;}
  let id;for(let attempts=0;attempts<4096;attempts++){id=String(newId());if(id&&!ids.has(id))break;id=null;}
  if(!id)throw Error('Unable to allocate local conflict note');ids.add(id);
  replicas.push({...desired,id,conflictOf:note.id,version:0,clientSeq:1,is_dirty:true});
 }
 for(const id of ids){
  const old=previous.get(id),a=mine.get(id),b=disk.get(id);let chosen;
  if(equal(a,b))chosen=a;
  else if(equal(a,old))chosen=b;
  else if(equal(b,old))chosen=a;
  else if(!a){if(b?.is_dirty)preserve(b);}
  else if(!b){if(a.is_dirty)preserve(a);}
  else if(same(a,b)){
   // A higher-version clean record acknowledges this exact payload. Do not
   // resurrect its old dirty operation and reuse the same receipt sequence.
   const versionA=Number(a.version)||0,versionB=Number(b.version)||0;
   chosen=versionA!==versionB?(versionA>versionB?a:b):Number(a.clientSeq||0)>=Number(b.clientSeq||0)?a:b;
   if(versionA===versionB&&Number(a.clientSeq||0)===Number(b.clientSeq||0)&&(!a.is_dirty||!b.is_dirty))chosen=!a.is_dirty?a:b;
  }else if(a.is_dirty||b.is_dirty){
   if(a.is_dirty&&same(b,old)&&Number(a.clientSeq)>Number(b.clientSeq))chosen={...a,version:Math.max(Number(a.version)||0,Number(b.version)||0)};
   else if(b.is_dirty&&same(a,old)&&Number(b.clientSeq)>Number(a.clientSeq))chosen={...b,version:Math.max(Number(a.version)||0,Number(b.version)||0)};
   else if(!a.is_dirty&&Number(a.version)>Number(b.version)){chosen=a;preserve(b);}
   else {chosen=b;preserve(a);}
  }else chosen=Number(a.version)>Number(b.version)?a:b;
  if(chosen)result.set(id,copy(chosen));
 }
 for(const row of replicas)if(!result.has(String(row.id)))result.set(String(row.id),row);
 return [...result.values()];
}
export function adaptItabNotesContent(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='9cb77138b27939f8a886c206c4f2b92557f6645a1a867f63a6ebb4f041564192')throw Error('ITAB_NOTES_CONTENT_CHANGED');
 let source=bytes.toString();const seam='return i(()=>{var e;return null==(e=Me.value)?void 0:e.id}';
 if(source.split(seam).length!==2)throw Error('ITAB_NOTES_CONTENT_SEAM_CHANGED');
 // The store already resolves remote/local conflicts. Mirror its accepted title
 // into the original editor without producing another dirty write.
 const observer='i(()=>{var e,l;return[null==(e=Me.value)?void 0:e.id,null==(l=Me.value)?void 0:l.content]},([e,l],t)=>{const n=null==t?void 0:t[0],o=null==t?void 0:t[1];tl(),void 0!==n&&e===n&&Be.value&&l!==o&&$e()}),';
 const replacements=[[observer,''],['n[2]=e=>Me.value.content=e','n[2]=ddliEditNoteBody'],['n[6]=e=>Me.value.content=e','n[6]=ddliEditNoteBody']];
 for(const [before,after] of replacements){if(source.split(before).length!==2)throw Error('ITAB_NOTES_CONTENT_SEAM_CHANGED');source=source.replace(before,after);}
 if(source.split(',onInput:$e').length!==3)throw Error('ITAB_NOTES_CONTENT_SEAM_CHANGED');
 source=source.replaceAll(',onInput:$e','');
 // Both original editors emit model updates for user input. Tiptap explicitly
 // sets emitUpdate:false when receiving changed props from the store.
 const watcher='function ddliEditNoteBody(value){const note=Me.value;if(!note?.id||note.content===value)return;note.content=value;$e();tl()};function ddliSyncNoteTitle(){const note=Me.value;if(!note?.id)return;const external=!Ne;Qe(note);if(external){if(String(note.title||"").trim())qe(note);else Ke(note)}};i(()=>Me.value?.title,ddliSyncNoteTitle);';
 return Buffer.from(source.replace(seam,watcher+seam));
}
export function adaptItabNotesStore(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='5569c4c0fa429bf058295dc3f6cb402e24098e5b9674a8ebcd840c1c96e5f624')throw Error('ITAB_NOTES_MODULE_CHANGED');
 let source=bytes.toString();
 const replacements=[
  ['title:"iTab操作小技巧"','title:"AiTab 操作小技巧"'],
  ['m="__itabNotesMeta__";function p(t){return!(!t||t.id!==m&&"sync"!==t._meta)}','m="__aitabNotesMeta__";function p(t){return!(!t||t.id!==m&&t.id!=="__itabNotesMeta__"&&"sync"!==t._meta)}'],
  // A sync marker also represents a deliberately empty legacy list.
  ['if(r.length||P.value>0){','if(r.length||P.value>0||i(n).some(p)){'],
  ['if(Array.isArray(s)&&s.length)return $(s),await H(),await a.removeItem("notes"),void(c>0&&M());','if(Array.isArray(s)&&s.length){const imported=E(s);P.value=Math.max(P.value,imported.since);return $(imported.notes),await H(),await a.removeItem("notes"),void(c>0&&M())}'],
  ['if(Array.isArray(d)&&d.length)return $(d),await H(),void(c>0&&M());','if(Array.isArray(d)&&d.length){const imported=E(d);P.value=Math.max(P.value,imported.since);return $(imported.notes),await H(),void(c>0&&M())}'],
  ['function dt(t,e,{keepLut:n=!0}={}){if(!e)return;if(e.deleted)return void ct(t);const i=ut(t);',
   'function dt(t,e,{keepLut:n=!0}={}){if(!e)return;const i=ut(t);if(i&&Number(e.version)<Number(i.version))return;if(i?.is_dirty&&Number(i.clientSeq)>Number(e.clientSeq)){if(Number(e.version)>Number(i.version))i.version=Number(e.version);return}if(e.deleted)return void ct(t);'],
  ['applyPushResult:function(t){if(!t)return;const{status:e,id:n,note:i,replica:o}=t;',
   'applyPushResult:function(t){if(!t)return;const{status:e,id:n,note:i,replica:o}=t;const pending=ut(n);if(e!=="ok"&&pending?.is_dirty&&Number(pending.clientSeq)>Number(t.clientSeq))return;'],
 ];
 for(const [before,after] of replacements){if(source.split(before).length!==2)throw Error('ITAB_NOTES_SEAM_CHANGED');source=source.replace(before,after);}
 // Each read/write transaction merges against the last snapshot seen by THIS
 // tab. The original full-table clear plus blind storage refresh lost one of
 // two simultaneous edits before either reached the incremental API.
 const beforePersist=source.slice(source.indexOf('let z=Promise.resolve();'),source.indexOf('function K('));
 if(!beforePersist.startsWith('let z=Promise.resolve();async function H()')||source.split(beforePersist).length!==2)throw Error('ITAB_NOTES_PERSIST_SEAM_CHANGED');
 const persist='let z=Promise.resolve();let ddliNotesDisk=[],ddliNotesRecovery=[];'+mergeItabNotesCaches.toString()+';'+createItabNotesCheckpoint.toString()+`;
 const ddliNotesCheckpoint=typeof localStorage==="undefined"?null:createItabNotesCheckpoint(localStorage,u());
 let ddliNotesStoreOwner=ddliNotesCheckpoint?.owner();
 function ddliBindNotesOwner(userId){if(userId&&ddliNotesCheckpoint&&String(userId)===ddliNotesCheckpoint.owner())ddliNotesStoreOwner=ddliNotesCheckpoint.owner()}
 function ddliRecoverNotes(rows){let next=h(rows).filter(row=>!p(row));ddliNotesRecovery=ddliNotesCheckpoint?.read()||[];for(const entry of ddliNotesRecovery)next=mergeItabNotesCaches(entry.data.base.filter(row=>!p(row)),entry.data.notes.filter(row=>!p(row)),next,()=>u());return next}
 function ddliCheckpointNow(){
  if(ddliNotesCheckpoint&&ddliNotesCheckpoint.owner()!==ddliNotesStoreOwner)throw Error("Notes cache identity changed");
  const checkpoint=ddliNotesCheckpoint?.save(ddliNotesDisk,h(y.value));
  if(checkpoint?.written===false)console.warn("DDLI_NOTES_CHECKPOINT_UNAVAILABLE",checkpoint.errorName);
  return checkpoint;
 }
 async function H(){
  const checkpoint=ddliCheckpointNow();
  const checkOwner=()=>{if(checkpoint&&ddliNotesCheckpoint.owner()!==checkpoint.owner)throw Error("Notes cache identity changed")};
  const run=async()=>{checkOwner();
  const table=await k(),snapshot=h(y.value).filter(note=>note&&!p(note));let saved,since;
  await table.db.transaction("rw",table,async()=>{
   checkOwner();const disk=E(await table.toArray());checkOwner();
   saved=x()?mergeItabNotesCaches(ddliNotesDisk,snapshot,disk.notes,()=>u()):snapshot;
   since=Math.max(Number(P.value)||0,Number(disk.since)||0);
   await table.clear();if(saved.length)await table.bulkPut(saved);await table.put({id:m,_meta:"sync",since});checkOwner();
  });
  ddliNotesCheckpoint?.remove(checkpoint);for(const entry of ddliNotesRecovery)ddliNotesCheckpoint?.remove(entry);ddliNotesRecovery=[];
  const current=h(y.value),next=x()?mergeItabNotesCaches(snapshot,current,saved,()=>u()):current;
  ddliNotesDisk=h(saved);J++;try{P.value=Math.max(Number(P.value)||0,since);if(JSON.stringify(current)!==JSON.stringify(next))$(next)}finally{J--}
  if(JSON.stringify(next)!==JSON.stringify(saved))et();
 };z=z.then(run,run);return z.then(()=>{const stamp=Math.max(Date.now(),Q+1,A()+1);Q=stamp;try{o.set(v,stamp)}catch{}})};
 `;
 source=source.replace(beforePersist,persist);
 const beforeRefresh=source.slice(source.indexOf('async function tt()'),source.indexOf('const et='));
 if(!beforeRefresh.startsWith('async function tt(){if(G||!L.value)')||source.split(beforeRefresh).length!==2)throw Error('ITAB_NOTES_REFRESH_SEAM_CHANGED');
 source=source.replace(beforeRefresh,`async function tt(){if(G||!L.value)return;if(W<=Q)return void(W=0);if(J)return;G=!0;et.cancel();const stamp=W;try{
  await z;const table=await k(),disk=E(await table.toArray()),current=h(y.value);
  const next=x()?mergeItabNotesCaches(ddliNotesDisk,current,disk.notes,()=>u()):disk.notes;
  ddliNotesDisk=h(disk.notes);J++;try{P.value=Math.max(Number(P.value)||0,Number(disk.since)||0);if(JSON.stringify(current)!==JSON.stringify(next))$(next);Q=Math.max(Q,stamp);if(W<=Q)W=0}finally{J--}
  if(JSON.stringify(next)!==JSON.stringify(disk.notes)){await H();if(x())U()}
 }catch{}finally{G=!1;if(W>Q)queueMicrotask(()=>Y())}}`);
 const init='const{notes:r,since:u}=E(n);P.value=u;';
 if(source.split(init).length!==2)throw Error('ITAB_NOTES_INIT_SEAM_CHANGED');
 source=source.replace(init,'const{notes:ddliInitialRows,since:u}=E(n);const r=ddliRecoverNotes(ddliInitialRows);ddliNotesDisk=h(ddliInitialRows);P.value=u;');
 const initializeWrite='(t||e||l)&&await H()';
 if(source.split(initializeWrite).length!==2)throw Error('ITAB_NOTES_RECOVERY_SEAM_CHANGED');
 source=source.replace(initializeWrite,'(t||e||l||ddliNotesRecovery.length||i(n).some(row=>row?.id==="__itabNotesMeta__"))&&await H()');
 const clear='return z=z.then(n,n),await z,it(()=>{st()}),H()';
 if(source.split(clear).length!==2)throw Error('ITAB_NOTES_CLEAR_SEAM_CHANGED');
 source=source.replace(clear,'return z=z.then(n,n),await z,ddliNotesDisk=[],ddliNotesRecovery=[],ddliNotesCheckpoint?.clearAll(),ddliNotesStoreOwner=ddliNotesCheckpoint?.owner(),it(()=>{st()}),H()');
 const changed='e=>{e&&x()&&t(()=>import("./sync-c56rjk-T.js")';
 if(source.split(changed).length!==2)throw Error('ITAB_NOTES_OWNER_SEAM_CHANGED');
 source=source.replace(changed,'e=>{ddliBindNotesOwner(e);e&&x()&&t(()=>import("./sync-c56rjk-T.js")');
 // Browser/host tab destruction may never deliver pagehide. Capture each local
 // operation after its sequence and payload are complete, not only on flush.
 const mutationSeams=[
  ['markDirty:function(t){const e=q(y.value,t);if(e<0)return null;const n=y.value[e];return n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now(),n}',
   'markDirty:function(t){const e=q(y.value,t);if(e<0)return null;const n=y.value[e];return n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now(),J||ddliCheckpointNow(),n}'],
  ['removeNote:function(t){const e=q(y.value,t);if(e<0)return;if(!x())return void y.value.splice(e,1);const n=y.value[e];n.deleted=!0,n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now()}',
   'removeNote:function(t){const e=q(y.value,t);if(e<0)return;if(!x())return void y.value.splice(e,1);const n=y.value[e];n.deleted=!0,n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now(),J||ddliCheckpointNow()}'],
  ['toggleFixed:function(t){const e=q(y.value,t);if(e<0)return;const n=y.value[e];return n.fixed=!n.fixed,x()&&(n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now()),n}',
   'toggleFixed:function(t){const e=q(y.value,t);if(e<0)return;const n=y.value[e];return n.fixed=!n.fixed,x()&&(n.is_dirty=!0,n.clientSeq=(Number(n.clientSeq)||0)+1,n.lut=Date.now()),J||ddliCheckpointNow(),n}'],
  ['y.value.push(n),n}function ut(', 'y.value.push(n),J||ddliCheckpointNow(),n}function ut('],
 ];
 for(const [before,after] of mutationSeams){if(source.split(before).length!==2)throw Error('ITAB_NOTES_MUTATION_SEAM_CHANGED');source=source.replace(before,after);}
 return Buffer.from(source);
}
