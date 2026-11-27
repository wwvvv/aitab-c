import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNotesSync,parseNotesPush} from '../src/notes-v2-protocol.mjs';
const note=()=>({action:'add',id:'note-1',title:'便签',content:'正文',fixed:false,ct:123,
  version:0,clientSeq:1,conflictOf:null});
const push=notes=>({deviceId:'browser-1',notes});
const invalid=fn=>assert.throws(fn,error=>error.status===400);
test('V2 probe and incremental cursor have distinct exact request shapes',()=>{
  assert.deepEqual(parseNotesSync({probe:true}),{probe:true});
  assert.deepEqual(parseNotesSync({since:0}),{since:0});
  for(const value of [{},{since:-1},{since:0.5},{since:'1'},{since:Infinity},
    {probe:false},{probe:true,since:0},{since:0,userId:'someone-else'}]) invalid(()=>parseNotesSync(value));
});
test('native legacy add/delete sequence is retained in order, with canonical IDs',()=>{
  const input=push([{...note(),id:123},{action:'delete',id:'123',version:0,clientSeq:2,conflictOf:null}]);
  const result=parseNotesPush(input);
  assert.deepEqual(result.notes.map(n=>[n.id,n.action,n.clientSeq]),[['123','add',1],['123','delete',2]]);
  assert.equal(input.notes[0].id,123);
});
test('V2 rejects owner injection, malformed versions and metadata as notes',()=>{
  for(const value of [{...note(),owner:'other'},{...note(),id:'__itabNotesMeta__'},{...note(),id:'__aitabNotesMeta__'},
    {...note(),version:1},{...note(),clientSeq:0},{...note(),fixed:'false'},
    {...note(),action:'update',version:0},{...note(),id:''},{...note(),content:{}},
    {...note(),ct:-1},{...note(),clientSeq:Number.MAX_SAFE_INTEGER+1}]) invalid(()=>parseNotesPush(push([value])));
  invalid(()=>parseNotesPush({...push([note()]),userId:'other'}));
  invalid(()=>parseNotesPush(push([{action:'delete',id:'n',version:1,clientSeq:1,content:'x'}])));
});
test('V2 accepts native update and bounds count and multilingual batch size',()=>{
  const update={...note(),action:'update',version:3};delete update.ct;
  assert.equal(parseNotesPush(push([update])).notes[0].version,3);
  assert.equal(parseNotesPush(push([{...note(),content:'中'.repeat(400000)}])).notes.length,1);
  invalid(()=>parseNotesPush(push([{...note(),content:'x'.repeat(716801)}])));
  invalid(()=>parseNotesPush(push(Array.from({length:31},note))));
  invalid(()=>parseNotesPush(push([])));
  invalid(()=>parseNotesPush({...push([note()]),deviceId:'x\n'}));
});
