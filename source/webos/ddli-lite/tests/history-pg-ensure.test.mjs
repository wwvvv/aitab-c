import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureCheckedPgRunning} from '../../../../tools/history-pg-ensure.mjs';

const id='a'.repeat(64),differentId='b'.repeat(64);
function fixture({initial='exited',changeOnRecheck=false,otherIdOnRecheck=false,failValidation=false,failStart=false,failReady=false}={}){
 let state=initial,inspections=0;const events=[];
 const args={
  async inspectResources(){events.push('inspect');inspections++;if(inspections===2&&changeOnRecheck)state='running';
   return {pg:{Id:inspections===2&&otherIdOnRecheck?differentId:id,state}};},
  validateResources(value,{allowStopped=false}={}){
   events.push('validate');if(failValidation)throw Object.assign(Error('foreign'),{code:'HISTORY_PG_RESOURCE_MISMATCH'});
   if(!['running',...(allowStopped?['exited']:[])].includes(value.pg.state))throw Object.assign(Error('stopped'),{code:'HISTORY_PG_NOT_RUNNING'});
   return {state:value.pg.state};
  },
  async startById(value){events.push('start');assert.equal(value,id);if(failStart)throw Error('docker failed');state='running';},
  async waitReady(){events.push('wait');if(failReady)throw Error('not ready');return {readOnly:true};},
 };
 return {args,events};
}
test('running project PG is inspected but never restarted',async()=>{
 const f=fixture({initial:'running'}),result=await ensureCheckedPgRunning(f.args);
 assert.equal(result.sharedPgStartRequested,false);assert.deepEqual(f.events,['inspect','validate','inspect','validate','wait']);
});
test('verified stopped PG is checked twice, started by immutable ID, then readied',async()=>{
 const f=fixture(),result=await ensureCheckedPgRunning(f.args);
 assert.equal(result.sharedPgStartRequested,true);assert.deepEqual(f.events,['inspect','validate','inspect','validate','start','inspect','validate','wait']);
});
test('PG started by another operator during recheck is not restarted',async()=>{
 const f=fixture({changeOnRecheck:true}),result=await ensureCheckedPgRunning(f.args);
 assert.equal(result.sharedPgStartRequested,false);assert.ok(!f.events.includes('start'));assert.equal(f.events.at(-1),'wait');
});
test('foreign resources, changed container ID and invalid state cannot trigger start',async()=>{
 for(const options of [{failValidation:true},{otherIdOnRecheck:true},{initial:'paused'}]){
  const f=fixture(options);await assert.rejects(ensureCheckedPgRunning(f.args));
  assert.ok(!f.events.includes('start'));assert.ok(!f.events.includes('wait'));
 }
});
test('an invalid container ID never reaches the start operation',async()=>{
 const f=fixture();f.args.inspectResources=async()=>{f.events.push('inspect');return {pg:{Id:'not-an-id',state:'exited'}};};
 await assert.rejects(ensureCheckedPgRunning(f.args),{code:'HISTORY_PG_ID_INVALID'});
 assert.deepEqual(f.events,['inspect']);
});
test('failed start or subsequent readiness never triggers a stop and is reported as uncertain',async()=>{
 for(const options of [{failStart:true},{failReady:true}]){
  const f=fixture(options);await assert.rejects(ensureCheckedPgRunning(f.args),error=>error.sharedPgStartRequested===true);
  assert.equal(f.events.filter(event=>event==='start').length,1);assert.ok(!f.events.includes('stop'));
 }
});
