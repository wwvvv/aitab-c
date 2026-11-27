import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {adaptItabIdentityModule} from '../src/itab-2331-identity.mjs';

test('logout revokes the platform session then clears caches without waiting on old sync',async()=>{
 const events=[];let pendingSaveRan=false;
 const bridge=createNativeBridge({client:{refresh:async()=>{events.push('refresh');return {userId:'isolated'};},
  logout:async()=>{events.push('revoke');}},clearCache:async()=>events.push('clear-cache')});
 await bridge.logout({beforeRevoke:async()=>{pendingSaveRan=true;}});
 assert.deepEqual(events,['refresh','revoke','clear-cache']);
 assert.equal(pendingSaveRan,false,'legacy preflight is not part of logout');
});
test('a failed revocation keeps the local cache',async()=>{
 const events=[];
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'a'}),logout:async()=>{throw Error('offline')}},clearCache:async()=>events.push('clear')});
 await assert.rejects(bridge.logout(),/offline/);assert.deepEqual(events,[]);
});
test('the native account adapter still routes logout through the identity-only helper',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/getClientId-50cT9c4u.js',import.meta.url));
 const adapted=adaptItabIdentityModule(original).toString();
 assert.match(adapted,/logoutWithPendingSaves/);
 assert.ok(!adapted.includes('await nativeBridge.logout()'));
});
test('identity change during refresh prevents revoking the new session',async()=>{
 let revoked=0,cleared=0;
 const bridge=createNativeBridge({guard:{identity:'a',bind(){},check(){}},
  client:{refresh:async()=>({userId:'b'}),logout:async()=>revoked++},clearCache:async()=>cleared++});
 await assert.rejects(bridge.logout(),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 assert.equal(revoked,0);assert.equal(cleared,0);
});
