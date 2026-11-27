import test from 'node:test';
import assert from 'node:assert/strict';
import {clearPersonalCache,personalKeys,hasPendingNotesCheckpoints} from '../src/browser/personal-cache.mjs';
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

test('logout checkpoint scan is account-scoped and rejects corrupt current-account entries',()=>{
 const owner='account-A',prefix=value=>'ddli2331-notes-checkpoint-v1:'+encodeURIComponent(JSON.stringify(value))+':';
 const local=new Map([['ddli2331-cache-owner',owner],[prefix('account-B')+'other',JSON.stringify({schema:1,owner:'account-B',base:[],notes:[{id:'b',is_dirty:true}]})]]);
 const storage={get length(){return local.size;},key:i=>[...local.keys()][i]??null,getItem:k=>local.get(k)??null};
 assert.equal(hasPendingNotesCheckpoints(storage),false,'another account is neither read as current nor cleared');
 const key=prefix(owner)+'tab';local.set(key,JSON.stringify({schema:1,owner,base:[],notes:[]}));assert.equal(hasPendingNotesCheckpoints(storage),false);
 local.set(key,JSON.stringify({schema:1,owner,base:[],notes:[{id:'a',is_dirty:true}]}));assert.equal(hasPendingNotesCheckpoints(storage),true);
 for(const raw of ['{broken',JSON.stringify({schema:1,owner,base:[],notes:[{id:'a',is_dirty:false}]})]){
  local.set(key,raw);assert.throws(()=>hasPendingNotesCheckpoints(storage),/无法核对/);assert.equal(local.get(key),raw);
 }
});
