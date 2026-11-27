import test from 'node:test';
import assert from 'node:assert/strict';
import {hasSnapshotEdits} from '../src/browser/sync-snapshot-change.mjs';
const snapshot=()=>({desktop:{navConfig:[{id:'group',children:[{id:'item',pos:'11:1,1;14:1,1',config:{pos:'data'}}]}]},apps:{todo:[{id:'t',text:'keep',done:false}]},notes:[{id:'n',content:'keep'}]});
test('additional viewport positions do not become user edits or mutate snapshots',()=>{
 const before=snapshot(),after=structuredClone(before);
 after.desktop.navConfig[0].children[0].pos='4:1,1;9:1,1;11:1,1;14:1,1';
 const saved=JSON.stringify(after);
 assert.equal(hasSnapshotEdits(before,after),false);
 assert.equal(JSON.stringify(after),saved);
});
test('dragged positions, removed columns and invalid positions remain edits',()=>{
 for(const pos of ['11:2,1;14:1,1','11:1,1','4:1,1;11:2,1;14:1,1','bad','11:1,1;11:1,1;14:1,1']){
  const before=snapshot(),after=structuredClone(before);after.desktop.navConfig[0].children[0].pos=pos;
  assert.equal(hasSnapshotEdits(before,after),true,pos);
 }
});
test('tasks, notes, widget configuration and icon removal remain edits',()=>{
 for(const change of [s=>s.apps.todo[0].done=true,s=>s.notes[0].content='new',s=>s.desktop.navConfig[0].children[0].config.pos='new',s=>s.desktop.navConfig[0].children.pop()]){
  const before=snapshot(),after=structuredClone(before);change(after);assert.equal(hasSnapshotEdits(before,after),true);
 }
});
