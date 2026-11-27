import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeNote} from '../src/notes-v2-merge.mjs';
const add=()=>({action:'add',id:'n1',title:'记事',content:'原文',fixed:false,ct:50,
  version:0,clientSeq:1,conflictOf:null});
const context={deviceId:'A',now:100,newId:()=> 'replica-1'};
const initial=()=>mergeNote(null,add(),context).changes[0];
test('add/update use server versions and preserve creation time without mutating inputs',()=>{
  const old=initial(),before=structuredClone(old);
  const result=mergeNote(old,{...add(),action:'update',version:1,clientSeq:2,content:'新文'}, {...context,now:110});
  assert.deepEqual(old,before);assert.equal(result.changes[0].ct,50);
  assert.equal(result.result.version,2);assert.equal(result.result.ut,110);
  assert.equal(result.changes[0].content,'新文');
});
test('identical migration from another device acknowledges without duplicate or version inflation',()=>{
  const old=initial(),result=mergeNote(old,add(),{...context,deviceId:'B'});
  assert.deepEqual(result.changes,[]);assert.equal(result.result.status,'ok');assert.equal(result.result.version,1);
});
test('concurrent different edits preserve server winner and a full conflict replica',()=>{
  const winner=mergeNote(initial(),{...add(),action:'update',version:1,content:'A修改'},context).changes[0];
  const result=mergeNote(winner,{...add(),action:'update',version:1,content:'B修改',clientSeq:2},{...context,deviceId:'B'});
  assert.equal(result.result.status,'conflict');assert.equal(result.result.note.content,'A修改');
  assert.equal(result.result.replica.content,'B修改');assert.equal(result.result.replica.conflictOf,'n1');
  assert.equal(result.changes.length,1);assert.equal(result.changes[0].id,'replica-1');
});
test('stale delete does not erase a newer edit; matching delete creates a versioned tombstone',()=>{
  const old=initial(),del={action:'delete',id:'n1',version:0,clientSeq:2};
  const stale=mergeNote(old,del,context);
  assert.equal(stale.result.status,'conflict');assert.deepEqual(stale.changes,[]);
  const valid=mergeNote(old,{...del,version:1},context);
  assert.equal(valid.changes[0].deleted,true);assert.equal(valid.changes[0].version,2);
  assert.equal(valid.result.deleted,true);
});
test('legacy version-zero delete is allowed only with repository proof of preceding own add',()=>{
  const result=mergeNote(initial(),{action:'delete',id:'n1',version:0,clientSeq:2},{...context,legacyDelete:true});
  assert.equal(result.result.status,'ok');assert.equal(result.changes[0].deleted,true);
});
test('offline edits and old adds never resurrect a deleted ID; content goes to a conflict replica',()=>{
  const tombstone=mergeNote(initial(),{action:'delete',id:'n1',version:1,clientSeq:2},context).changes[0];
  for(const operation of [add(),{...add(),action:'update',version:1}]){
    const result=mergeNote(tombstone,operation,context);
    assert.equal(result.result.note.deleted,true);assert.equal(result.result.replica.deleted,false);
    assert.equal(result.result.replica.content,'原文');assert.notEqual(result.result.replica.id,'n1');
  }
});
test('unknown deletes retain tombstones; repeated deletes are no-op acknowledgements',()=>{
  const del={action:'delete',id:'n1',version:1,clientSeq:2};
  const first=mergeNote(null,del,context),again=mergeNote(first.changes[0],del,context);
  assert.equal(first.result.deleted,true);assert.equal(first.changes.length,1);
  assert.deepEqual(again.changes,[]);assert.equal(again.result.version,1);
});
