import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as controllers from '../src/browser/history-controller.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {createSaveScheduler} from '../src/browser/save-scheduler.mjs';
import {adaptItabIdentityModule} from '../src/itab-2331-identity.mjs';

function fixture({legacy=false,legacyPending=false,configFails=false,v2Fails=false,editDuringFlush=false,cacheFails=false}={}){
 const events=[],user={userId:'isolated'},content='unsent test todo';let authenticated=true,visible='unchanged',server=[],local=[content],legacySaved=false;
 const scheduler=createSaveScheduler({setTimer:()=>1,clearTimer:()=>{},save:async()=>{
  events.push('save-todo');if(configFails||!authenticated)throw Error('cannot save');server=[content];if(editDuringFlush)visible='new edit';
 }});
 scheduler.schedule('todo',false);
 const bridge=createNativeBridge({client:{refresh:async()=>{events.push('refresh');return user;},logout:async()=>{events.push('revoke');authenticated=false;}},
  clearCache:async()=>{events.push('clear-cache');local=[];}});
 assert.equal(typeof controllers.createLogoutController,'function','logout must have a testable, ordered preflight');
 const run=controllers.createLogoutController({
  initialize:async()=>events.push('initialize'),capture:()=>visible,
  persistNotes:async()=>events.push('persist-notes'),persistTodos:async()=>events.push('persist-todos'),
  flushConfig:()=>scheduler.flush(),probe:async()=>legacy,
  flushV2:async()=>{events.push('flush-v2');if(v2Fails)throw Error('notes offline');},
  hasLegacyChanges:()=>legacyPending,saveLegacy:async()=>{events.push('save-legacy');legacySaved=true;},
  verifyCache:async()=>{events.push('verify-cache');if(cacheFails)throw Error('other tab has unsynced edits');},
  logout:options=>bridge.logout(options),
 });
 return {run,events,get authenticated(){return authenticated;},get server(){return server;},get local(){return local;},get legacySaved(){return legacySaved;},edit:()=>{visible='new edit';}};
}
test('pending scheduler writes before session revocation and cache clearing',async()=>{
 const f=fixture();await f.run();assert.deepEqual(f.server,['unsent test todo']);
 assert.ok(f.events.indexOf('save-todo')<f.events.indexOf('revoke'));assert.ok(f.events.indexOf('revoke')<f.events.indexOf('clear-cache'));assert.equal(f.authenticated,false);
});
test('failed todo/config or V2 synchronization preserves session and local cache',async()=>{
 for(const options of [{configFails:true},{v2Fails:true},{cacheFails:true}]){
  const f=fixture(options);await assert.rejects(f.run(),e=>e.code==='DDLI_LOGOUT_SAVE_PENDING');
  assert.equal(f.authenticated,true);assert.deepEqual(f.local,['unsent test todo']);assert.ok(!f.events.includes('revoke'));assert.ok(!f.events.includes('clear-cache'));
 }
});
test('unmigrated dirty notes are saved through the legacy document, not forcibly migrated',async()=>{
 const f=fixture({legacy:true,legacyPending:true});await f.run();assert.equal(f.legacySaved,true);assert.ok(!f.events.includes('flush-v2'));
 const clean=fixture({legacy:true});await clean.run();assert.equal(clean.legacySaved,false);assert.ok(!clean.events.includes('flush-v2'));
});
test('new visible edits during flush stop logout before session revocation',async()=>{
 const f=fixture({editDuringFlush:true});await assert.rejects(f.run(),e=>e.code==='DDLI_LOGOUT_SAVE_PENDING');
 assert.equal(f.authenticated,true);assert.ok(!f.events.includes('clear-cache'));
});
test('late cache mutation during the bridge refresh is checked again before revoke',async()=>{
 const f=fixture();let checks=0;const original=f.events.push.bind(f.events);
 // Mark a visible change when the bridge begins its first logout refresh.
 f.events.push=(...items)=>{if(items[0]==='refresh'&&++checks===1)f.edit();return original(...items);};
 await assert.rejects(f.run(),e=>e.code==='DDLI_LOGOUT_SAVE_PENDING'||/内容.*变化/.test(e.message));
 assert.equal(f.authenticated,true);assert.ok(!f.events.includes('clear-cache'));
});
test('native logout adapter invokes the safe preflight, not direct cache-clearing logout',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/getClientId-50cT9c4u.js',import.meta.url));
 const adapted=adaptItabIdentityModule(original).toString();
 assert.match(adapted,/logoutWithPendingSaves/);assert.ok(!adapted.includes('await nativeBridge.logout()'));
});
test('production bridge refuses logout without its preflight check',async()=>{
 let revoked=0,cleared=0;const user={userId:'a'};
 const bridge=createNativeBridge({requireLogoutPreflight:true,client:{refresh:async()=>user,logout:async()=>revoked++},clearCache:async()=>cleared++});
 await assert.rejects(bridge.logout(),/尚未核对/);assert.equal(revoked,0);assert.equal(cleared,0);
 let checked=false;await bridge.logout({beforeRevoke:async()=>{checked=true;}});assert.equal(checked,true);assert.equal(revoked,1);assert.equal(cleared,1);
});
test('identity change during pre-revoke check prevents revocation and cache clearing',async()=>{
 let count=0,revoked=0,cleared=0;const bridge=createNativeBridge({client:{refresh:async()=>({userId:++count===1?'a':'b'}),logout:async()=>revoked++},clearCache:async()=>cleared++});
 await assert.rejects(bridge.logout({beforeRevoke:async()=>{}}),e=>e.code==='DDLI_IDENTITY_CHANGED'||e.code==='DDLI_ACCOUNT_TRANSITION');
 assert.equal(revoked,0);assert.equal(cleared,0);
});
test('invalid notes probe and repeated logout are rejected without destructive effects',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});let revoked=0;
 const make=(probe,initialize=async()=>{})=>controllers.createLogoutController({initialize,capture:()=>'',persistNotes:async()=>{},persistTodos:async()=>{},flushConfig:async()=>{},probe,
  flushV2:async()=>{},hasLegacyChanges:()=>false,saveLegacy:async()=>{},verifyCache:async()=>{},logout:async({beforeRevoke})=>{await beforeRevoke();revoked++;}});
 await assert.rejects(make(async()=>null)(),e=>e.code==='DDLI_LOGOUT_SAVE_PENDING');assert.equal(revoked,0);
 const run=make(async()=>false,()=>gate),first=run();await assert.rejects(run(),/尚未完成/);release();await first;assert.equal(revoked,1);
});
