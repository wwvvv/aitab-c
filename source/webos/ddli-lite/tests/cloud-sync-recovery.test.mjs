import test from 'node:test';
import assert from 'node:assert/strict';
import {createCloudSync} from '../src/browser/cloud-sync.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';

const wire=()=>syncReadResult({desktop:{schemaVersion:1,baseConfig:{},navConfig:[{id:'g',name:'Home',children:[{id:'icon',size:'mini'}]}],unionConfig:[]},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:0,appsRevision:0,notesCursor:1,notesEnabled:false},timestamp:0});
const normalized=remote=>{const value=structuredClone(remote);Object.assign(value.desktop.navConfig[0].children[0],{size:'1x1',pos:'14:1,1'});return value;};
function fixture(change=()=>{},remoteChanged=false){
 const remote=wire(),ack=normalized(remote),local=structuredClone(ack),choices=[],applied=[],writes=[],backups=[];
 change(local);
 if(remoteChanged){remote.desktop.baseConfig.theme='remote';remote.dataHash='different';}
 const sync=createCloudSync({client:{async sync(operation,input){if(operation==='read')return structuredClone(remote);writes.push(input);throw Error('Unexpected write');}},capture:async()=>structuredClone(local),apply:async value=>applied.push(value),choose:async options=>{choices.push(options);return 'cancel';},backup:async(snapshot,owner)=>backups.push({snapshot,owner}),check:async()=>{},owner:()=> 'member',localTimestamp:()=>100,recoverBaseline:async value=>value.dataHash===ack.dataHash?ack:null});
 sync.seed(remote,false);
 return {sync,choices,applied,writes,backups,local};
}

test('a confirmed normalized cache reopens without another choice or remote write',async()=>{
 const f=fixture();await f.sync.pull({userId:'member'});
 assert.deepEqual(f.choices,[]);assert.deepEqual(f.writes,[]);
 assert.equal(f.applied[0].dataHash,wire().dataHash);assert.equal(f.sync.state,'ready');
});

test('refresh and subsequent poll ignore wallpaper delivery aliases, but protect actual edits',async()=>{
 const url='https://files.itab.link/wallpaper/wallspic/a.jpg?x-oss-process=image/resize,w_2560';
 const remote=wire();remote.desktop.baseConfig.wallpaper={src:url,thumb:url.replace('2560','307')};
 const local=structuredClone(remote),wall=local.desktop.baseConfig.wallpaper;
 for(const key of ['src','thumb'])wall[key]=wall[key].replace('https://files.itab.link/','/aitab-assets/live/');
 let prompts=0;const backups=[];
 const sync=createCloudSync({client:{async sync(op,known){assert.equal(op,'read','no alias-only upload');return known?{notModified:true}:structuredClone(remote);}},
  capture:async()=>structuredClone(local),apply:async()=>{},choose:async()=>{prompts++;return 'cancel';},check:async()=>{},owner:()=> 'member',
  backup:async snapshot=>backups.push(snapshot),localTimestamp:()=>100,recoverBaseline:async()=>structuredClone(remote)});
 const user={userId:'member'};
 for(let i=0;i<2;i++){sync.seed(remote,false);await sync.pull(user);await sync.pull(user);}
 assert.equal(prompts,0);
 assert.deepEqual(backups,[]);
 for(const [key,value] of [['src',wall.src.replace('a.jpg','b.jpg')],['thumb',wall.thumb.replace('307','640')]]){
  const previous=wall[key];wall[key]=value;sync.seed(remote,false);
  await sync.pull(user);assert.equal(backups.at(-1).desktop.baseConfig.wallpaper[key],value);wall[key]=previous;
 }
 assert.equal(prompts,0);
 assert.equal(remote.desktop.baseConfig.wallpaper.src,url);
});

test('confirmed recovery never hides subsequent drag, task or note edits',async()=>{
 for(const change of [s=>s.desktop.navConfig[0].children[0].pos='14:2,1',s=>s.apps.todo.push({id:'t',content:'keep'}),s=>s.notes.push({id:'n',content:'keep'})]){
  const f=fixture(change);
  await f.sync.pull({userId:'member'});
  assert.deepEqual(f.backups,[{snapshot:f.local,owner:'member'}]);assert.deepEqual(f.choices,[]);assert.deepEqual(f.writes,[]);assert.deepEqual(f.applied,[wire()]);
 }
});

test('an acknowledgement cannot authorize a different cloud snapshot',async()=>{
 const f=fixture(()=>{},true);
 await f.sync.pull({userId:'member'});
 assert.equal(f.applied[0].desktop.baseConfig.theme,'remote');assert.deepEqual(f.choices,[]);assert.deepEqual(f.writes,[]);assert.equal(f.backups.length,1);
});

// Use the same cache cleaner as the browser bridge, with account and recovery
// records sharing the database so an over-broad clear destroys the fixture.
test('platform login clears active caches without changing a retained recovery snapshot or hash',async()=>{
 const {clearPersonalCache}=await import('../src/browser/personal-cache.mjs');
 const key='ddli2331-login-recovery-v1',snapshot=wire(),before=structuredClone(snapshot);
 const db=new Map([[key,[{owner:'previous',snapshot}]],['notes',['previous note']]]);
 const storage=new Map([['navConfig','previous layout']]);
 const bridge=createNativeBridge({client:{login:async()=>({userId:'new-member'})},
  clearCache:()=>clearPersonalCache({database:{removeItem:k=>db.delete(k)},storage:{removeItem:k=>storage.delete(k)},notesTable:{clear:async()=>{}}}),
  rememberUser:u=>storage.set('ddli2331-cache-owner',u.userId)});
 const result=await bridge.request('/user/login',{});
 assert.equal(result.data._id,'new-member');assert.equal(storage.get('ddli2331-cache-owner'),'new-member');
 assert.equal(storage.has('navConfig'),false);assert.equal(db.has('notes'),false);
 const saved=db.get(key)[0].snapshot;
 assert.deepEqual(saved,before);assert.equal(saved.dataHash,before.dataHash);
});
