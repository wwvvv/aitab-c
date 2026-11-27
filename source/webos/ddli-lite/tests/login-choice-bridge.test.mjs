import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
const snapshot=theme=>({desktop:{schemaVersion:1,baseConfig:{theme},navConfig:[],unionConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:1,notesEnabled:false},timestamp:1});
function fixture(choice,{owner=null,localTimestamp=2}={}){
 let cleared=0,hydrated=0,logout=0,writes=0,backups=0;const user={userId:'a'};let local=snapshot('local'),cloud=syncReadResult(snapshot('cloud'));
 const client={user,login:async()=>user,refresh:async()=>user,logout:async()=>{logout++},sync:async(op,input)=>{if(op==='read')return structuredClone(cloud);writes++;cloud=syncReadResult({...cloud,...input.modules,timestamp:cloud.timestamp+1,expected:{...input.expected,desktopRevision:2}});return cloud;}};
 const loginChoice={transition:async f=>f(),markDestructive:()=>{},capture:async()=>local,backup:async()=>{backups++;},owner:()=>owner,choose:async()=>choice};
 return {bridge:createNativeBridge({client,loginChoice,syncClock:{read:()=>localTimestamp,write:()=>{}},clearCache:async()=>{cleared++},hydrate:async()=>{hydrated++}}),state:()=>({cleared,hydrated,logout,writes}),get backups(){return backups;}};
}
test('cancel leaves local and cloud untouched and revokes new session',async()=>{const f=fixture(null);await assert.rejects(f.bridge.request('/user/login',{username:'a'}),/取消/);assert.deepEqual(f.state(),{cleared:0,hydrated:0,logout:1,writes:0});});
test('choosing cloud hydrates only after confirmation',async()=>{const f=fixture('cloud');await f.bridge.request('/user/login',{username:'a'});assert.deepEqual(f.state(),{cleared:1,hydrated:1,logout:0,writes:0});});
test('newer cloud skips selection and same-account recovery backup',async()=>{const f=fixture(null,{localTimestamp:0});await f.bridge.request('/user/login',{username:'a'});assert.equal(f.backups,0);assert.equal(f.state().writes,0);});
test('another account cache is retained and cannot be uploaded',async()=>{const f=fixture('local',{owner:'other'});await assert.rejects(f.bridge.request('/user/login',{username:'a'}),/无法使用/);assert.equal(f.backups,1);assert.equal(f.state().writes,0);assert.equal(f.state().cleared,0);});
test('choosing local replaces once then hydrates',async()=>{const f=fixture('local');await f.bridge.request('/user/login',{username:'a'});assert.deepEqual(f.state(),{cleared:1,hydrated:1,logout:0,writes:1});});
