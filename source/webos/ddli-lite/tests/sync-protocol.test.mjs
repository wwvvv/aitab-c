import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyApps,csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
import {parseSyncWrite,parseSyncQuery,syncHashes,syncReadResult} from '../src/sync-protocol.mjs';
import {createSyncHandler} from '../src/sync-handler.mjs';

const desktop={schemaVersion:1,navConfig:[],baseConfig:{}},apps=emptyApps(),notes=[];
const expected={desktopRevision:0,appsRevision:0,notesCursor:1,notesEnabled:false};
const snapshot={desktop,apps,notes,expected,timestamp:0};
const requestId='00000000-0000-4000-8000-000000000001';
const write={requestId,baseTimestamp:0,baseDataHash:syncHashes(snapshot).dataHash,expected,modules:{desktop,apps,notes}};
const origin='https://example.invalid',csrfSecret='test-secret-at-least-32-characters-long',token='a'.repeat(43);
const headers={'x-dtab-client':'newtab-v1',cookie:'ddli_web_token='+token,'x-dtab-csrf':csrfFor(token,csrfSecret)};
test('hashes use canonical object key order and conditional reads retain metadata',()=>{
 assert.deepEqual(syncHashes({desktop:{...desktop,baseConfig:{b:1,a:2}},apps,notes}),syncHashes({desktop:{baseConfig:{a:2,b:1},navConfig:[],schemaVersion:1},apps,notes}));
 const full=syncReadResult(snapshot),same=syncReadResult(snapshot,{knownTimestamp:0,knownDataHash:full.dataHash});
 assert.deepEqual(same,{notModified:true,expected,timestamp:0,dataHash:full.dataHash,moduleHashes:full.moduleHashes});
 assert.equal(syncReadResult(snapshot,{knownTimestamp:1,knownDataHash:full.dataHash}).notModified,undefined);
});
test('write and conditional query reject ambiguous or malformed inputs',()=>{
 assert.deepEqual(parseSyncWrite(write).modules,write.modules);
 assert.deepEqual(parseSyncWrite({...write,modules:{},removedModules:['notes']}).removedModules,['notes']);
 for(const input of [{...write,removedModules:['notes']},{...write,removedModules:['notes','notes']},{...write,baseDataHash:'bad'},{...write,expected:{...expected,extra:1}}])assert.throws(()=>parseSyncWrite(input),{status:400});
 assert.deepEqual(parseSyncQuery(new URLSearchParams('knownTimestamp=0')), {knownTimestamp:0});
 for(const query of ['knownTimestamp=00','knownTimestamp=1&knownTimestamp=2','other=1'])assert.throws(()=>parseSyncQuery(new URLSearchParams(query)),{status:400});
});
test('handler enforces session and CSRF and retains 409 conflicts',async()=>{
 const calls=[],sync={read:async(...args)=>{calls.push(args);return syncReadResult(snapshot,args[1]);},write:async()=>{throw Object.assign(Error('private'),{status:409});}};
 const handle=createSyncHandler({sync,origin,csrfSecret});
 const get=await handle(new Request(origin+'/dtab/sync?knownTimestamp=0',{headers}));
 assert.equal(get.status,200);assert.equal((await get.json()).data.notModified,true);assert.deepEqual(calls,[[token,{knownTimestamp:0}]]);
 const post=(extra={})=>new Request(origin+'/dtab/sync',{method:'POST',headers:{...headers,origin,'content-type':'application/json',...extra},body:JSON.stringify(write)});
 const conflict=await handle(post({'x-dtab-csrf':csrfFor(token,csrfSecret)}));assert.equal(conflict.status,409);assert.ok(!(await conflict.text()).includes('private'));
 assert.equal((await handle(new Request(origin+'/dtab/sync',{headers:{...headers,cookie:''}}))).status,401);
 assert.equal((await handle(post({'x-dtab-csrf':''}))).status,403);
});
