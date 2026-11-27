import test from 'node:test';
import assert from 'node:assert/strict';
import {createLayoutSync,applyLayout} from '../src/browser/layout-sync.mjs';

const desktop=(name='local')=>({schemaVersion:1,baseConfig:{name},navConfig:[name],unionConfig:[`${name}-union`]});
function fixture({push=async()=>({revision:2}),confirm=async()=>false,remote=desktop('remote')}={}){
 const values=new Map([['ddli2331-cache-owner','u1']]),drafts=new Map(),calls=[];
 const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 const sessionStorage={getItem:key=>drafts.get(key)??null,setItem:(key,value)=>drafts.set(key,value),removeItem:key=>drafts.delete(key)};
 let reloads=0;
 const client={user:{userId:'u1'},refresh:async()=>({userId:'u1'}),sync:async(action,payload)=>{calls.push({action,payload});return action==='pull'?{revision:1,desktop:remote}:push(payload);}};
 const sync=createLayoutSync({client,storage,sessionStorage,confirm,reload:()=>reloads++,uuid:()=> 'op-1'});
 return {sync,storage,sessionStorage,calls,reloads:()=>reloads,client};
}
test('startup pull applies remote layout; save pushes snapshot and acknowledges revision',async()=>{
 const f=fixture();
 await f.sync.start('u1');
 assert.equal(f.sync.revision,1);
 assert.deepEqual(JSON.parse(f.storage.getItem('baseConfig')),desktop('remote').baseConfig);
 const local=desktop('local');
 await f.sync.save(local);
 assert.deepEqual(f.calls.at(-1),{action:'push',payload:{expectedRevision:1,operationId:'op-1',desktop:local}});
 assert.equal(f.sync.revision,2);
});
test('two tabs retain independent revisions despite shared localStorage updates',async()=>{
 const shared=new Map([['ddli2331-cache-owner','u1']]);
 const storage=()=>({getItem:key=>shared.get(key)??null,setItem:(key,value)=>shared.set(key,value),removeItem:key=>shared.delete(key)});
 const make=(rev,remote)=>{const calls=[],client={user:{userId:'u1'},refresh:async()=>({userId:'u1'}),sync:async(action,payload)=>{calls.push({action,payload});return action==='pull'?{revision:rev,desktop:remote}:{revision:rev+1};}};return {calls,sync:createLayoutSync({client,storage:storage(),sessionStorage:new MapStorage(),uuid:()=>`op-${rev}`})};};
 const a=make(4,desktop('a')),b=make(9,desktop('b'));
 await a.sync.start('u1');await b.sync.start('u1');
 await a.sync.save(desktop('a-edit'));
 await b.sync.save(desktop('b-edit'));
 assert.equal(a.calls.at(-1).payload.expectedRevision,4);
 assert.equal(b.calls.at(-1).payload.expectedRevision,9);
 assert.deepEqual(b.calls.at(-1).payload.desktop,desktop('b-edit'));
});
function MapStorage(){const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};}
test('409 confirmation yes applies latest pull, reloads, and blocks later saves',async()=>{
 let pushes=0;
 const f=fixture({push:async()=>{pushes++;throw Object.assign(Error('conflict'),{status:409});},confirm:async()=>true,remote:desktop('latest')});
 await f.sync.start('u1');
 await assert.rejects(f.sync.save(desktop()),error=>error.code==='LAYOUT_CONFLICT'&&error.userConfirmed);
 assert.equal(f.reloads(),1);
 assert.deepEqual(JSON.parse(f.storage.getItem('baseConfig')),desktop('latest').baseConfig);
 await assert.rejects(f.sync.save(desktop()),error=>error.code==='LAYOUT_CONFLICT');
 assert.equal(pushes,1);
});
test('409 cancellation preserves draft across startup and re-prompts without pushing',async()=>{
 let prompts=0,pushes=0;
 const f=fixture({push:async()=>{pushes++;throw Object.assign(Error('conflict'),{status:409});},confirm:async()=>{prompts++;return false;}});
 await f.sync.start('u1');
 const draft=desktop('mine');
 await assert.rejects(f.sync.save(draft),error=>error.code==='LAYOUT_CONFLICT'&&!error.userConfirmed);
 assert.deepEqual(JSON.parse(f.sessionStorage.getItem('ddli2331-layout-conflict:u1')),draft);
 const restarted=createLayoutSync({client:f.client,storage:f.storage,sessionStorage:f.sessionStorage,confirm:async()=>{prompts++;return false;},uuid:()=> 'op-new'});
 await restarted.start('u1');
 assert.deepEqual(JSON.parse(f.storage.getItem('baseConfig')),draft.baseConfig);
 assert.equal(restarted.conflicted,true);
 assert.equal(pushes,1);
 await assert.rejects(restarted.save(draft),error=>error.code==='LAYOUT_CONFLICT'&&!error.userConfirmed);
 assert.equal(pushes,1);
 assert.equal(prompts,2);
});
test('account switch prevents pending layout pushes',async()=>{
 const f=fixture();await f.sync.start('u1');f.storage.setItem('ddli2331-cache-owner','u2');
 await assert.rejects(f.sync.save(desktop()),/账号已切换/);
 assert.equal(f.calls.filter(call=>call.action==='push').length,0);
});
test('applyLayout writes layout fields and removes absent optional union config',()=>{
 const values=new Map([['unionConfig','stale']]);
 const storage={setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
 const value={schemaVersion:1,baseConfig:{a:1},navConfig:[]};
 applyLayout(storage,value);
 assert.equal(values.get('baseConfig'),'{"a":1}');
 assert.equal(values.get('navConfig'),'[]');
 assert.equal(values.has('unionConfig'),false);
});
