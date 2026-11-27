import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
const envelope=(desktop={schemaVersion:1,navConfig:[],baseConfig:{}},apps={schemaVersion:1,notes:[],todo:[],todoFolder:[]},expected={desktopRevision:1,appsRevision:1,notesCursor:0,notesEnabled:false})=>syncReadResult({desktop,apps,notes:apps.notes,expected,timestamp:1});
function syncFixture(initial,onPush=()=>{}){
 let current=initial;
 return async(op,input)=>{
  if(op==='read')return structuredClone(current);
  await onPush(input);
  const expected={...current.expected,desktopRevision:current.expected.desktopRevision+(input.modules.desktop?1:0),appsRevision:current.expected.appsRevision+(input.modules.apps?1:0)};
  current=syncReadResult({...current,...input.modules,expected,timestamp:current.timestamp+1});
  return structuredClone(current);
 };
}
test('native login hydrates server documents and saves through sync client',async()=>{
  const calls=[];let conflict=false;
  const user={userId:'u1',username:'alice'};
  const client={login:async(u,p)=>{calls.push(['login',u,p]);return user;},refresh:async()=>user,
    sync:syncFixture(envelope({schemaVersion:1,navConfig:[],baseConfig:{theme:'old'}},{schemaVersion:1,notes:[],todo:[],todoFolder:[]},{desktopRevision:2,appsRevision:4,notesCursor:0,notesEnabled:false}),async input=>{calls.push(['push',input]);if(conflict)throw Object.assign(Error('offline'),{status:503});})};
  let hydrated;
  const bridge=createNativeBridge({client,hydrate:async value=>{hydrated=value;}});
  const login=await bridge.request('/user/login',{username:'alice',password:'secret'});
  assert.equal(login.data._id,'u1'); assert.equal(login.token,'ddli-cookie-session');
  assert.deepEqual(login.data.aitabAsyncTime,{baseConfig:3,navConfig:3,unionConfig:5,notes:5,todo:5,todoFolder:5});
  assert.equal(Object.hasOwn(login.data,'itabAsyncTime'),false);
  assert.deepEqual((await bridge.request('/user/info')).data.aitabAsyncTime,login.data.aitabAsyncTime);
  assert.deepEqual((await bridge.request('/user/update',{'aitabAsyncTime.baseConfig':10})).data,{});
  await assert.rejects(bridge.request('/user/update',{'itabAsyncTime.notes':10,'aitabAsyncTime.todo':11}),/尚未开放/);
  await assert.rejects(bridge.request('/user/update',{'aitabAsyncTime.baseConfig':10,other:1}),/尚未开放/);
  assert.equal(hydrated.baseConfig.theme,'old'); assert.deepEqual(hydrated.notes,[]);
  await bridge.request('/aitab/update',{baseConfig:{theme:'new'}});
  assert.equal(calls.at(-1)[1].modules.desktop.schemaVersion,1);assert.equal(calls.at(-1)[1].modules.desktop.baseConfig.theme,'new');
  const current=await bridge.request('/aitab/config');
  assert.equal(current.data.baseConfig.theme,'new');
  assert.deepEqual(await bridge.request('/aitab/config'),current);
  for(const route of ['config','update','notes/sync','notes/push']){assert.ok(bridge.handles(`/aitab/${route}`));assert.ok(!bridge.handles(`/itab/${route}`));}
  assert.ok(!bridge.handles('/aitab/version'));
  conflict=true;await assert.rejects(bridge.request('/aitab/update',{navConfig:[{id:'new'}]}),e=>e.status===503);
  await assert.rejects(bridge.request('/user/phone-login',{}),/尚未开放/);
  await assert.rejects(bridge.request('/aitab/update',{unknown:1}),/尚未支持/);
});

test('logout refreshes CSRF, revokes server session before clearing owned caches',async()=>{
 const order=[];const bridge=createNativeBridge({client:{refresh:async()=>order.push('refresh'),logout:async()=>order.push('revoke')},clearCache:async()=>order.push('clear')});
 await bridge.logout();assert.deepEqual(order,['refresh','revoke','clear']);
 const failing=createNativeBridge({client:{refresh:async()=>{},logout:async()=>{throw Error('offline')}},clearCache:async()=>order.push('bad-clear')});
 await assert.rejects(failing.logout(),/offline/);assert.ok(!order.includes('bad-clear'));
});

test('old-page writes submitted during account transition cannot write into new account',async()=>{
 let current={userId:'a',username:'a'},release;const gate=new Promise(r=>{release=r});const writes=[];
 const client={login:async name=>{if(name==='b')await gate;current={userId:name,username:name};return current;},refresh:async()=>current,
  sync:syncFixture(envelope(),async input=>{writes.push({user:current.userId,input});})};
 const bridge=createNativeBridge({client});await bridge.request('/user/login',{username:'a'});
 const login=bridge.request('/user/login',{username:'b'});
 const rejected=assert.rejects(bridge.request('/aitab/update',{baseConfig:{oldAccountData:true}}),e=>e.code==='DDLI_ACCOUNT_TRANSITION');
 release();await login;await rejected;assert.deepEqual(writes,[]);
 await bridge.request('/aitab/update',{baseConfig:{newAccountData:true}});assert.equal(writes[0].user,'b');
});

test('switch invalidates older queued work and a failed switch does not leave queue locked',async()=>{
 let current={userId:'a'},release,hold=false;const gate=new Promise(r=>{release=r});const writes=[];
 const client={login:async name=>{if(name==='fail')throw Error('bad password');current={userId:name};return current;},refresh:async()=>{if(hold)await gate;return current;},
  sync:syncFixture(envelope(),async()=>{writes.push(current.userId);})};
 const bridge=createNativeBridge({client});await bridge.request('/user/login',{username:'a'});
 hold=true;const first=bridge.request('/user/info');await Promise.resolve();
 const second=bridge.request('/aitab/update',{baseConfig:{old:true}});
 const failedFirst=assert.rejects(first,e=>e.code==='DDLI_ACCOUNT_TRANSITION'),failedSecond=assert.rejects(second,e=>e.code==='DDLI_ACCOUNT_TRANSITION');
 const switched=bridge.request('/user/login',{username:'b'});release();hold=false;
 await Promise.all([failedFirst,failedSecond,switched]);assert.deepEqual(writes,[]);
 await assert.rejects(bridge.request('/user/login',{username:'fail'}),/bad password/);
 await bridge.request('/user/login',{username:'b'});await bridge.request('/aitab/update',{baseConfig:{new:true}});assert.deepEqual(writes,['b']);
});

test('history bridge binds previews to identity and blocks stale native writes after restoring',async()=>{
 const user={userId:'a'},calls=[];let hydrates=0;
 const client={login:async()=>user,refresh:async()=>user,
  sync:syncFixture(envelope(),async()=>assert.fail('stale save must not reach service')),
  history:async(action,input)=>{calls.push({action,input});return {snapshotId:'point',expected:{notesCursor:3}};},
  notes:async()=>assert.fail('stale push must not reach service')};
 const bridge=createNativeBridge({client,hydrate:async()=>{hydrates++;}});
 await bridge.request('/user/login',{username:'a'});
 const preview=await bridge.history('preview',{snapshotId:'point'});assert.equal(preview.userId,'a');
 await assert.rejects(bridge.history('restore',{},'b'),/账号已有变化/);assert.equal(calls.length,1);
 await bridge.history('restore',{snapshotId:'point'},preview.userId);
 assert.equal(hydrates,1); // No raw history JSON is written into native stores.
 await assert.rejects(bridge.request('/aitab/update',{todo:[]}),/重新打开页面/);
 await assert.rejects(bridge.request('/aitab/notes/push',{}),/重新打开页面/);
 await assert.rejects(bridge.resetDesktop({},{}),/重新打开页面/);
});

test('history bridge does not treat a definitive conflict as a committed restore',async()=>{
 let wrote=0;const user={userId:'a'};
 const bridge=createNativeBridge({client:{login:async()=>user,refresh:async()=>user,
  sync:syncFixture(envelope(),async()=>{wrote++;}),
  history:async()=>{throw Object.assign(Error('changed'),{status:409});}}});
 await bridge.request('/user/login',{username:'a'});
 await assert.rejects(bridge.history('restore',{},'a'),e=>e.status===409);
 await bridge.request('/aitab/update',{todo:[{id:'new'}]});assert.equal(wrote,1);
});

test('history refresh reads current documents but never hydrates legacy notes over V2',async()=>{
 for(const notesV2 of [false,true]){
  const user={userId:'a'};let restored=false;const hydrated=[];
  const bridge=createNativeBridge({client:{login:async()=>user,refresh:async()=>user,
   sync:async()=>envelope({schemaVersion:1,navConfig:[],baseConfig:{theme:'old'}},{schemaVersion:1,notes:[{id:'legacy-cache'}],todo:[{id:'current-task'}],todoFolder:[]},{desktopRevision:1,appsRevision:2,notesCursor:0,notesEnabled:notesV2}),
   read:async kind=>kind==='desktop'?{revision:restored?3:1,desktop:{navConfig:[],baseConfig:{theme:restored?'restored':'old'}}}:{revision:2,notesV2,apps:{notes:[{id:'legacy-cache'}],todo:[{id:'current-task'}],todoFolder:[]}},
   notes:async()=>({serverTime:0,updates:[]}),history:async()=>{restored=true;return {snapshotId:'point'};}},hydrate:async data=>hydrated.push(data)});
  await bridge.request('/user/login',{username:'a'});
  await assert.rejects(bridge.refreshAfterHistory('a'),/没有待刷新/);
  await bridge.history('restore',{},'a');
  await assert.rejects(bridge.refreshAfterHistory('b'),e=>e.code==='DDLI_ACCOUNT_TRANSITION');
  assert.deepEqual(await bridge.refreshAfterHistory('a'),{userId:'a',notesV2});
  assert.equal(hydrated.at(-1).baseConfig.theme,'restored');
  assert.deepEqual(hydrated.at(-1).todo,[{id:'current-task'}]);
  assert.equal(Object.hasOwn(hydrated.at(-1),'notes'),!notesV2);
  await assert.rejects(bridge.request('/aitab/update',{todo:[]}),/重新打开/);
 }
});
test('a confirmed sync choice invalidates queued old payloads but permits new edits',async()=>{
 const user={userId:'u'},base=envelope(),writes=[];let remote=base,local={desktop:base.desktop,apps:base.apps,notes:[]},release,started;
 const gate=new Promise(resolve=>{release=resolve;}),choosing=new Promise(resolve=>{started=resolve;});
 const client={login:async()=>user,refresh:async()=>user,sync:async(operation,input)=>{
  if(operation==='read')return structuredClone(remote);
  writes.push(input);
  if(writes.length===1){remote=envelope(base.desktop,{...base.apps,todo:[{id:'t',content:'chosen cloud'}]},{...base.expected,appsRevision:2});throw Object.assign(Error('conflict'),{status:409});}
  remote=syncReadResult({...remote,...input.modules,expected:{...remote.expected,appsRevision:3},timestamp:3});return structuredClone(remote);
 }};
 const bridge=createNativeBridge({client,hydrate:async data=>{local={desktop:{schemaVersion:1,baseConfig:data.baseConfig,navConfig:data.navConfig,unionConfig:data.unionConfig||[]},apps:{schemaVersion:1,notes:data.notes,todo:data.todo,todoFolder:data.todoFolder},notes:data.notes};},
  loginChoice:{capture:async()=>structuredClone(local),owner:()=>user.userId,choose:async()=>{started();await gate;return 'cloud';},backup:async()=>{},transition:fn=>fn(),markDestructive:()=>{},pause:()=>{}}});
 await bridge.request('/user/login',{username:'u'});
 local.apps.todo=[{id:'t',content:'local before choice'}];
 const first=bridge.request('/aitab/update',{todo:local.apps.todo});await choosing;
 const old=assert.rejects(bridge.request('/aitab/update',{todo:[{id:'t',content:'queued old payload'}]}),error=>error.code==='DDLI_SYNC_STALE_WRITE');
 release();await first;await old;
 assert.equal(remote.apps.todo[0].content,'chosen cloud');assert.equal(local.apps.todo[0].content,'chosen cloud');assert.equal(writes.length,1);
 local.apps.todo=[{id:'t',content:'new deliberate edit'}];await bridge.request('/aitab/update',{todo:local.apps.todo});
 assert.equal(remote.apps.todo[0].content,'new deliberate edit');
});
