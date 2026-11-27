// Only caches owned by this site's native UI. Never enumerate/delete other origins.
export const personalKeys=['ddli2331-cache-owner','ddli2331-guest-template','notesEnableV2','notesIdbRev','isNotesInited','token','asyncTime','navConfig','baseConfig','unionConfig','notes','todo','todoFolder','configHistory','userInfo','itabAsyncTime','aitabAsyncTime'];
// Login/logout never inspects pending recovery records; switching accounts only
// removes the old account's local namespace, not old server-side data.
export async function clearPersonalCache({storage, database, notesTable}) {
 if (!notesTable || typeof notesTable.clear !== 'function') throw Error('Notes cache adapter required');
 await notesTable.clear();
 const cursors=[];
 for(let i=0;i<(storage.length||0);i++){
  const key=storage.key(i);if(typeof key==='string'&&(key.startsWith('notesLastSyncSince')||key.startsWith('ddli2331-notes-checkpoint-v1:')||key.startsWith('ddli2331-todo-checkpoint-v1:')))cursors.push(key);
 }
 for(const key of cursors)storage.removeItem(key);
 for(const key of personalKeys)storage.removeItem(key);
 for(const key of ['notes','todo','todoFolder','configHistory'])await database.removeItem(key);
}
