// Isolated in-memory probe: no network, containers, real accounts or databases.
// Replays the actual bridge logout order and actual debounced save scheduler.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createNativeBridge} from '../source/webos/ddli-lite/src/browser/native-bridge.mjs';
import {createSaveScheduler} from '../source/webos/ddli-lite/src/browser/save-scheduler.mjs';
import {createLogoutController} from '../source/webos/ddli-lite/src/browser/history-controller.mjs';
const events=[],user={userId:'isolated-test-user'},content='isolated unsent todo';
let authenticated=true,server=[],localDisk=[content],inMemory=[content],scheduled;
const scheduler=createSaveScheduler({
 setTimer:callback=>{scheduled=callback;return 1;},clearTimer:()=>{},
 save:async()=>{events.push('attempt-save');if(!authenticated)throw Object.assign(Error('session revoked'),{status:401});server=[...inMemory];},
});
const bridge=createNativeBridge({requireLogoutPreflight:true,client:{refresh:async()=>{events.push('refresh');return user;},logout:async()=>{events.push('revoke');authenticated=false;}},
 clearCache:async()=>{events.push('clear-cache');localDisk=[];}});
scheduler.schedule('todo',false);
const pendingBefore=scheduler.pending;assert.equal(pendingBefore,1);assert.equal(typeof scheduled,'function');
const safeLogout=createLogoutController({initialize:async()=>{},capture:()=>JSON.stringify(inMemory),persistNotes:async()=>{},persistTodos:async()=>{},
 flushConfig:()=>scheduler.flush(),probe:async()=>false,flushV2:async()=>{},hasLegacyChanges:()=>false,saveLegacy:async()=>{},verifyCache:async()=>{},logout:options=>bridge.logout(options)});
await safeLogout();
let pendingFlushRejected=false;try{await scheduler.flush();}catch{pendingFlushRejected=true;events.push('pending-flush-failed');}
// The real iTab logout adapter calls location.reload() after bridge.logout().
events.push('simulated-page-reload');inMemory=[];
const report={checkedAt:new Date().toISOString(),isolatedInMemory:true,realAccountsOrDatabasesUsed:false,
 pendingBefore,events,sessionRevoked:!authenticated,pendingFlushRejected,
 serverHasUnsentEdit:server.includes(content),localDiskHasUnsentEdit:localDisk.includes(content),
 afterReloadMemoryHasUnsentEdit:inMemory.includes(content),
 passed:server.includes(content)||localDisk.includes(content)||inMemory.includes(content),
 scope:'Actual logout controller, createNativeBridge and createSaveScheduler with isolated fixtures; page reload is simulated, not a real-browser logout test'};
await writeFile(new URL('../artifacts/itab-2.3.31/logout-unsynced-probe.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(report);assert.ok(report.passed,'Pending unsynchronized edit was not preserved in the isolated scenario');
