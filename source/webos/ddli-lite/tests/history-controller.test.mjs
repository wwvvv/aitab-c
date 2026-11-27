import test from 'node:test';import assert from 'node:assert/strict';
import {createHistoryController} from '../src/browser/history-controller.mjs';
function fixture(overrides={}){
 const calls=[];let content='unchanged';
 const controller=createHistoryController({randomUUID:()=> 'request',capture:async()=>content,
  flush:async()=>calls.push('flush'),confirm:async()=>['notes'],refresh:async()=>calls.push('refresh'),
  bridge:{history:async(action,input,user)=>{calls.push({action,input,user});return action==='preview'?{userId:'owner',expected:{notesCursor:3}}:{snapshotId:'point'};}},...overrides});
 return {controller,calls,edit:()=>content='edited'};
}
test('history controller flushes, previews, confirms selected scopes and refreshes once',async()=>{
 const {controller,calls}=fixture();await controller.restore('point');
 assert.deepEqual(calls.map(c=>typeof c==='string'?c:c.action),['flush','preview','flush','restore','refresh']);
 assert.deepEqual(calls[3],{action:'restore',input:{requestId:'request',snapshotId:'point',scopes:['notes'],expected:{notesCursor:3}},user:'owner'});
 await assert.rejects(controller.restore('point'),/尚未完成/);
});
test('cancel and changed local content cannot submit restore',async()=>{
 const cancelled=fixture({confirm:async()=>null});assert.deepEqual(await cancelled.controller.restore('point'),{cancelled:true});assert.ok(!cancelled.calls.some(c=>c.action==='restore'));
 let f;f=fixture({confirm:async()=>{f.edit();return ['desktop'];}});
 await assert.rejects(f.controller.restore('point'),/内容已改变/);assert.ok(!f.calls.some(c=>c.action==='restore'));
});
test('failed flush or invalid scope never reaches restore; failed refresh cannot repeat commit',async()=>{
 for(const overrides of [{flush:async()=>{throw Error('offline');}},{confirm:async()=>['unknown']},{confirm:async()=>[]}]){
  const f=fixture(overrides);await assert.rejects(f.controller.restore('point'));assert.ok(!f.calls.some(c=>c.action==='restore'));
 }
 const f=fixture({refresh:async()=>{throw Error('reload failed');}});await assert.rejects(f.controller.restore('point'),/reload failed/);
 await assert.rejects(f.controller.restore('point'),/尚未完成/);assert.equal(f.calls.filter(c=>c.action==='restore').length,1);
});
test('double clicks are rejected and manual create flushes before server snapshot',async()=>{
 let resolve;const gate=new Promise(r=>resolve=r);const f=fixture({flush:()=>gate});
 const first=f.controller.create('label');await assert.rejects(f.controller.create(),/尚未完成/);resolve();await first;
 assert.deepEqual(f.calls[0],{action:'create',input:{requestId:'request',label:'label'},user:undefined});
});


test('create reports edits made during snapshot request without a second write',async()=>{
 let f,writes=0;
 f=fixture({bridge:{history:async(action)=>{assert.equal(action,'create');writes++;f.edit();return {snapshotId:'point'};}}});
 const result=await f.controller.create();assert.equal(result.snapshotId,'point');assert.equal(result.changedDuringSave,true);assert.equal(writes,1);
 const unchanged=fixture();assert.equal((await unchanged.controller.create()).changedDuringSave,false);
});
