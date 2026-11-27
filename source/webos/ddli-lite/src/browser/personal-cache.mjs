// Only caches owned by this site's native UI. Never enumerate/delete other origins.
export const personalKeys=['ddli2331-cache-owner','ddli2331-guest-template','notesEnableV2','notesIdbRev','isNotesInited','token','asyncTime','navConfig','baseConfig','unionConfig','notes','todo','todoFolder','configHistory','userInfo','itabAsyncTime','aitabAsyncTime'];
export function hasPendingNotesCheckpoints(storage){
 const owner=storage.getItem('ddli2331-cache-owner');
 const prefix='ddli2331-notes-checkpoint-v1:'+encodeURIComponent(JSON.stringify(owner))+':';
 for(let i=0;i<(storage.length||0);i++){
  const key=storage.key(i);if(typeof key!=='string'||!key.startsWith(prefix))continue;
  const raw=storage.getItem(key);if(raw==null)continue;
  let entry;try{entry=JSON.parse(raw);}catch{throw Error('无法核对便签本机恢复记录');}
  if(entry?.schema!==1||entry.owner!==owner||!Array.isArray(entry.base)||!Array.isArray(entry.notes))throw Error('无法核对便签本机恢复记录');
  if(entry.notes.some(note=>!note||!note.is_dirty))throw Error('无法核对便签本机恢复记录');
  if(entry.notes.length)return true;
 }
 return false;
}
export async function clearPersonalCache({storage, database, notesTable}) {
 if (!notesTable || typeof notesTable.clear !== 'function') throw Error('Notes cache adapter required');
 await notesTable.clear();
 // The original notes store migrates every notesLastSyncSince* key into its
 // sync cursor. A previous account's cursor must not leak into the next one.
 const cursors=[];
 for(let i=0;i<(storage.length||0);i++){
  const key=storage.key(i);if(typeof key==='string'&&(key.startsWith('notesLastSyncSince')||key.startsWith('ddli2331-notes-checkpoint-v1:')||key.startsWith('ddli2331-todo-checkpoint-v1:')))cursors.push(key);
 }
 for(const key of cursors)storage.removeItem(key);
 for(const key of personalKeys)storage.removeItem(key);
 for(const key of ['notes','todo','todoFolder','configHistory'])await database.removeItem(key);
}

