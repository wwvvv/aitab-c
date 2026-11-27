import test from 'node:test';import assert from 'node:assert/strict';
import {createIdentityGuard,watchIdentity} from '../src/browser/identity-guard.mjs';import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
test('old tab rejects changed account before reading, writing, or revoking new session',async()=>{
 let user={userId:'alice'},reads=0,writes=0,revokes=0,reloads=0;
 const client={refresh:async()=>user,sync:async op=>{if(op==='push'){writes++;return;}reads++;return syncReadResult({desktop:{schemaVersion:1,baseConfig:{},navConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:0,notesEnabled:false},timestamp:1});},logout:async()=>{revokes++}};
 const guard=createIdentityGuard({onMismatch:()=>reloads++});guard.bind(user);const bridge=createNativeBridge({client,guard});await bridge.request('/user/info');assert.equal(reads,1);
 user={userId:'bob'};
 for(const action of [()=>bridge.request('/aitab/update',{notes:[]}),()=>bridge.request('/user/info'),()=>bridge.logout()])await assert.rejects(action(),e=>e.code==='DDLI_IDENTITY_CHANGED');
 assert.equal(reads,1);assert.equal(writes,0);assert.equal(revokes,0);assert.equal(reloads,1);
});
function events(){const map=new Map();return {map,addEventListener:(k,f)=>map.set(k,f),removeEventListener:(k,f)=>{if(map.get(k)===f)map.delete(k)}};}
test('storage ownership change blocks old tab without deleting current account cache',()=>{
 const target=events(),doc={...events(),visibilityState:'visible'},storage={},guard=createIdentityGuard();guard.bind({userId:'alice'});let stopped=false;
 const cleanup=watchIdentity({target,doc,storage,guard,fetchImpl:async()=>{throw Error('not called')},setTimer:()=>1,clearTimer:()=>{}});
 target.map.get('storage')({storageArea:storage,key:'ddli2331-cache-owner',newValue:'bob',stopImmediatePropagation:()=>{stopped=true}});assert.equal(guard.blocked,true);assert.equal(stopped,true);cleanup();assert.equal(target.map.size,0);
});
test('focus detects revoked session; offline checks do not erase or invalidate identity',async()=>{
 const target=events(),doc={...events(),visibilityState:'visible'},guard=createIdentityGuard();guard.bind({userId:'alice'});let offline=true;
 const cleanup=watchIdentity({target,doc,storage:{},guard,setTimer:()=>1,clearTimer:()=>{},fetchImpl:async()=>{if(offline)throw Error('offline');return {status:401,json:async()=>({code:401})}}});
 await target.map.get('focus')();assert.equal(guard.blocked,false);offline=false;await target.map.get('focus')();assert.equal(guard.blocked,true);cleanup();
});
