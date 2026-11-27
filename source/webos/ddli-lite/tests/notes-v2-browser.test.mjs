import test from 'node:test';import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {prepareNotesMode} from '../src/browser/startup.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
const cloud=notesEnabled=>syncReadResult({desktop:{schemaVersion:1,baseConfig:{},navConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:0,notesEnabled},timestamp:1});
const reply=data=>Response.json({code:200,data});
test('V2 client uses same-origin cookie and CSRF; changed session rejects late data',async()=>{
 let finish;const calls=[];
 const client=createSessionClient({fetchImpl:async(path,options)=>{
  calls.push({path,options});
  if(path==='/dtab/auth/login')return reply({authenticated:true,user:{userId:JSON.parse(options.body).username},csrfToken:'csrf'});
  return new Promise(resolve=>{finish=()=>resolve(reply({results:[]}));});
 }});
 await client.login('a','test');const pending=client.notes('push',{deviceId:'x',notes:[]});
 assert.equal(calls.at(-1).path,'/dtab/notes/push');assert.equal(calls.at(-1).options.credentials,'same-origin');
 assert.equal(calls.at(-1).options.headers['X-Dtab-CSRF'],'csrf');
 const failure=assert.rejects(pending,/Session changed/);await client.login('b','test');finish();await failure;
 await assert.rejects(client.notes('../other',{}),/Unknown notes/);
});
test('V2 and legacy notes modes follow the synced account state',async()=>{
 let current={userId:'a'},enabled=true;const events=[];
 const client={login:async name=>{current={userId:name};return current;},refresh:async()=>current,
 sync:async()=>cloud(enabled),
 notes:async op=>op==='sync'?{updates:[],serverTime:0}:{results:[]}};
 const bridge=createNativeBridge({client,setNotesMode:async value=>events.push(['mode',value]),clearCache:async()=>events.push(['clear']),hydrate:async()=>events.push(['hydrate'])});
 await bridge.request('/user/login',{username:'a'});assert.deepEqual(events.slice(-2),[['mode',true],['hydrate']]);
 enabled=false;events.length=0;await bridge.request('/user/login',{username:'b'});
 assert.deepEqual(events.slice(-2),[['mode',false],['hydrate']]);
 assert.equal(bridge.handles('/aitab/notes/push'),true);await bridge.request('/aitab/notes/push',{deviceId:'b',notes:[]});
 assert.deepEqual(events.at(-1),['mode',true]);
});
test('account transition invalidates in-flight V2 replies and queued old-account pushes',async()=>{
 let current={userId:'a'},finish;let requests=0;
 const client={login:async name=>{current={userId:name};return current;},refresh:async()=>current,
  sync:async()=>cloud(false),
  notes:async()=>{requests++;return new Promise(resolve=>{finish=resolve;});}};
 const bridge=createNativeBridge({client});await bridge.request('/user/login',{username:'a'});
 const inFlight=bridge.request('/aitab/notes/sync',{since:0});
 for(let i=0;i<10&&!finish;i++)await Promise.resolve();assert.equal(typeof finish,'function');
 const failed=assert.rejects(inFlight,e=>e.code==='DDLI_ACCOUNT_TRANSITION');
 const switching=bridge.request('/user/login',{username:'b'});
 const queued=assert.rejects(bridge.request('/aitab/notes/push',{}),e=>e.code==='DDLI_ACCOUNT_TRANSITION');
 finish({updates:[],deletes:[],serverTime:1});await Promise.all([failed,switching,queued]);assert.equal(requests,1);
});
test('startup restores account V2 but keeps an uncompleted local upgrade, fails closed on fetch errors',async()=>{
 const storage=new Map(),writes=[];storage.setItem=(key,value)=>{writes.push([key,value]);storage.set(key,value)};
 await prepareNotesMode({user:{userId:'a'},storage,fetchImpl:async()=>reply({notesV2:true,apps:{notes:[]}})});
 assert.equal(storage.get('notesEnableV2'),'true');
 await prepareNotesMode({user:{userId:'a'},storage,fetchImpl:async()=>reply({notesV2:false,apps:{notes:[]}})});
 assert.equal(storage.get('notesEnableV2'),'true');assert.equal(writes.length,2);
 await assert.rejects(prepareNotesMode({user:{userId:'a'},storage,fetchImpl:async()=>Response.json({code:503},{status:503})}),/无法确认/);
 assert.equal(storage.get('notesEnableV2'),'true');
});
