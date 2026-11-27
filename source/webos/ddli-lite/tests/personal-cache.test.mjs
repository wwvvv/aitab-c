import test from 'node:test';
import assert from 'node:assert/strict';
import {clearPersonalCache,personalKeys} from '../src/browser/personal-cache.mjs';
test('clears native notes table and only named local keys',async()=>{
 const local=new Map([...personalKeys.map(k=>[k,'personal']),['todayBing','public']]);const removed=[];let notesCleared=false;
 await clearPersonalCache({storage:{removeItem:k=>local.delete(k)},database:{removeItem:async k=>removed.push(k)},notesTable:{clear:async()=>{notesCleared=true}}});
 assert.equal(notesCleared,true);assert.deepEqual([...local],[['todayBing','public']]);assert.deepEqual(removed,['notes','todo','todoFolder','configHistory']);
});

test('clears only native notes cursor and DDLI checkpoint namespaces across account switches',async()=>{
 const local=new Map([['notesEnableV2','true'],['notesLastSyncSince','101'],['notesLastSyncSince_old-user','102'],['notesLastSyncSince:account','103'],['ddli2331-notes-checkpoint-v1:A:tab-1','private A'],['ddli2331-notes-checkpoint-v1:B:tab-2','private B'],['other-notesLastSyncSince','keep'],['todayBing','keep']]);
 const storage={get length(){return local.size},key:i=>[...local.keys()][i]??null,removeItem:k=>local.delete(k)};
 await clearPersonalCache({storage,database:{removeItem:async()=>{}},notesTable:{clear:async()=>{}}});
 assert.deepEqual([...local],[['other-notesLastSyncSince','keep'],['todayBing','keep']]);
});

test('notes table clear failure does not discard the cache owner and local documents',async()=>{
 const removed=[];
 await assert.rejects(clearPersonalCache({storage:{removeItem:k=>removed.push(k)},database:{removeItem:async()=>{}},notesTable:{clear:async()=>{throw Error('storage failure')}}}),/storage failure/);
 assert.deepEqual(removed,[]);
});
