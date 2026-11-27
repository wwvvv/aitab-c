import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdmin} from '../src/admin.mjs';
function fixture(expiredAfterLock){
 const calls=[];let released=false;
 const db={release(){released=true;},async query(sql){
  calls.push(sql);
  if(sql.startsWith('SELECT 1 FROM aitab_lite.sessions'))return {rowCount:expiredAfterLock?0:1,rows:expiredAfterLock?[]:[{'?column?':1}]};
  if(sql.startsWith('UPDATE aitab_lite.site_settings'))return {rowCount:1,rows:[{revision:2}]};
  return {rowCount:1,rows:[{member_id:'admin',id:'admin'}]};
 }};
 return {calls,admin:createAdmin({pool:{connect:async()=>db}}),get released(){return released;}};
}
test('admin checks actual session expiry again after an authentication lock wait',async()=>{
 for(const operation of ['settings','saveSettings','list']){
  const f=fixture(true),args=operation==='saveSettings'?['x'.repeat(43),{expectedRevision:1,registrationOpen:false}]:['x'.repeat(43)];
  await assert.rejects(f.admin[operation](...args),error=>error.status===401,operation);
  assert.ok(f.calls.includes('ROLLBACK'));assert.ok(!f.calls.includes('COMMIT'));assert.equal(f.released,true);
  assert.ok(!f.calls.some(sql=>sql.includes('FROM aitab_lite.administrators')||sql.startsWith('UPDATE')),'No operation or role lookup after expiry');
 }
});
test('admin still completes an authorized write when its session is live after the lock',async()=>{
 const f=fixture(false);assert.equal((await f.admin.saveSettings('x'.repeat(43),{expectedRevision:1,registrationOpen:false})).revision,2);
 assert.ok(f.calls.some(sql=>sql.startsWith('SELECT 1 FROM aitab_lite.sessions')));
 assert.ok(f.calls.includes('COMMIT'));assert.equal(f.released,true);
});
