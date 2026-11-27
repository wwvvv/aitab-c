import test from 'node:test';import assert from 'node:assert/strict';
import {snapshotVisibleNotes,planNotesRestore} from '../src/history-notes.mjs';
import {mergeNote} from '../src/notes-v2-merge.mjs';
const options={cursor:20,now:1000,requestId:'11111111-1111-4111-8111-111111111111'};
const note=(id,extra={})=>({id,title:String(id),content:'current',fixed:false,ct:10,version:4,deleted:false,conflictOf:null,...extra});
test('snapshot captures visible content only, without server version, device or dirty metadata',()=>{
 const result=snapshotVisibleNotes([note('a',{is_dirty:true,clientSeq:99,deviceId:'old'}),note('dead',{deleted:true})]);
 assert.deepEqual(result,[{id:'a',title:'a',content:'current',fixed:false,ct:10,conflictOf:null}]);
});
test('restore updates, explicitly resurrects, adds and tombstones with monotonic versions and cursors',()=>{
 const current=[note('edit'),note('revive',{deleted:true,version:9}),note('remove'),note('already-dead',{deleted:true}),note('unchanged')];
 const before=structuredClone(current),target=snapshotVisibleNotes([note('edit',{content:'old'}),note('revive'),note('new'),note('unchanged')]);
 const result=planNotesRestore(current,target,options);
 assert.deepEqual(current,before);assert.equal(result.cursor,24);
 assert.deepEqual(result.changes.map(x=>[x.note.id,x.note.version,x.note.deleted,x.cursor]),[['edit',5,false,21],['revive',10,false,22],['new',1,false,23],['remove',5,true,24]]);
 const updated=new Map(current.map(x=>[x.id,x]));for(const {note:n} of result.changes)updated.set(n.id,n);
 assert.deepEqual(planNotesRestore([...updated.values()],target,{...options,cursor:24}),{changes:[],cursor:24});
});
test('stale device edit after a restore is preserved as a conflict, not silently overwritten',()=>{
 const restored=planNotesRestore([note('a')],snapshotVisibleNotes([note('a',{content:'restored'})]),options).changes[0].note;
 const result=mergeNote(restored,{action:'update',id:'a',version:4,clientSeq:8,title:'a',content:'offline edit',fixed:false,conflictOf:null},{deviceId:'other-device',now:1001,newId:()=> 'replica'});
 assert.equal(result.result.status,'conflict');assert.equal(result.result.note.content,'restored');assert.equal(result.result.replica.content,'offline edit');
});
test('ambiguous IDs, deleted snapshot rows and exhausted counters reject without mutating input',()=>{
 const target=snapshotVisibleNotes([note('a',{content:'old'})]);
 assert.throws(()=>planNotesRestore([note(1),note('1')],target,options));
 assert.throws(()=>planNotesRestore([note('a')],[note('a',{deleted:true})],options));
 assert.throws(()=>planNotesRestore([note('a',{version:Number.MAX_SAFE_INTEGER})],target,options));
 assert.throws(()=>planNotesRestore([note('a')],target,{...options,cursor:Number.MAX_SAFE_INTEGER}));
});
