import test from 'node:test';
import assert from 'node:assert/strict';
import {getAppCapabilities,setAppCapabilities} from '../src/pg/runtime-capabilities.mjs';

function database({grants=['cloud_storage']}={}) {
  const calls=[];
  const withClientImpl=async(_env,fn)=>fn({query:async(sql,args=[])=>{
    calls.push({sql,args});
    if(sql.includes('SELECT 1 FROM aitab_lite.catalog_apps'))return {rows:[{ok:1}]};
    if(sql.includes('SELECT capability FROM aitab_lite.app_capability_grants'))return {rows:grants.map(capability=>({capability}))};
    return {rows:[]};
  }});
  return {calls,withClientImpl};
}

test('capability read exposes only app flags, never user cloud rows',async()=>{
  const db=database();
  const result=await getAppCapabilities({}, {appId:'app-1',withClientImpl:db.withClientImpl});
  assert.deepEqual(result,{appId:'app-1',capabilities:{cloud_storage:true,ai_text:false}});
  assert.equal(db.calls.some(x=>x.sql.includes('rt_cloud_records')),false);
});

test('capability writes are audited atomically and accept only known booleans',async()=>{
  const db=database({grants:[]});
  const result=await setAppCapabilities({}, {appId:'app-1',capabilities:{cloud_storage:true,ai_text:false},actor:{id:'admin-1',roles:['platform_admin']},requestId:'req-1',withClientImpl:db.withClientImpl});
  assert.deepEqual(result,{appId:'app-1',capabilities:{cloud_storage:true,ai_text:false}});
  assert.equal(db.calls[0].sql,'BEGIN');
  assert.equal(db.calls.some(x=>x.sql.startsWith('INSERT INTO aitab_lite.app_capability_grants')) ,true);
  assert.equal(db.calls.some(x=>x.sql.startsWith('DELETE FROM aitab_lite.app_capability_grants')) ,true);
  const audit=db.calls.find(x=>x.sql.includes('INSERT INTO aitab_lite.audit_events'));
  assert.deepEqual(JSON.parse(audit.args[4]),{capabilities:{cloud_storage:true,ai_text:false}});
  assert.equal(audit.args.includes('req-1'),true);
  assert.equal(db.calls.at(-1).sql,'COMMIT');
  await assert.rejects(()=>setAppCapabilities({}, {appId:'app-1',capabilities:{cloud_storage:true,ai_text:false,unexpected:true},actor:{id:'admin-1'},withClientImpl:db.withClientImpl}),{code:'BAD_INPUT'});
});
