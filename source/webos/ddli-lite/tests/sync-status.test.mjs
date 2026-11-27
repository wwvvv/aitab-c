import test from 'node:test';
import assert from 'node:assert/strict';
import {installCloudSync} from '../src/browser/sync-local.mjs';

function surface(t,{loggedIn=true}={}){
 const values=new Map(loggedIn?[['token','test-session']]:[]),win=new EventTarget(),doc=new EventTarget(),notices=[];
 doc.visibilityState='visible';
 const network={onLine:true},globals={window:win,document:doc,navigator:network,localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}};
 const originals=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,configurable:true});
 t.mock.timers.enable({apis:['setTimeout']});let stop;
 t.after(()=>{stop?.();for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
 return {notices,network,emit(name,detail){win.dispatchEvent(detail?new CustomEvent(name,{detail}):new Event(name));},install(bridge){stop=installCloudSync(bridge,{notify:message=>notices.push(message),installNotices:()=>()=>{}});},async tick(){t.mock.timers.tick(120);await new Promise(setImmediate);}};
}

test('background checks and successful saves stay quiet; reconnect checks again',async t=>{
 const ui=surface(t);let calls=0;ui.install({async syncCheck(){calls++;}});
 await ui.tick();assert.equal(calls,1);assert.deepEqual(ui.notices,[]);
 ui.network.onLine=false;ui.emit('offline');ui.emit('focus');await ui.tick();assert.equal(calls,1);
 ui.emit('ddli-sync-dirty');ui.emit('ddli-sync-saved');assert.deepEqual(ui.notices,[]);
 ui.network.onLine=true;ui.emit('online');await ui.tick();assert.equal(calls,2);assert.deepEqual(ui.notices,[]);
});

test('an offline save failure is not reported as success',async t=>{
 const ui=surface(t);ui.install({async syncCheck(){}});await ui.tick();
 ui.network.onLine=false;ui.emit('ddli-sync-error',Error('IndexedDB transaction aborted'));
 assert.equal(ui.notices.length,1);assert.doesNotMatch(ui.notices[0],/IndexedDB/);assert.match(ui.notices[0],/保留页面/);assert.match(ui.notices[0],/重试/);
 ui.emit('ddli-sync-saved');assert.equal(ui.notices.length,1);
});

test('background errors give recovery guidance without exposing transport errors',async t=>{
 const ui=surface(t);ui.install({async syncCheck(){throw TypeError('Failed to fetch')}});
 await ui.tick();assert.equal(ui.notices.length,1);assert.doesNotMatch(ui.notices[0],/Failed to fetch/);assert.match(ui.notices[0],/重试/);
 ui.emit('focus');await ui.tick();assert.equal(ui.notices.length,1);
});

test('guests do not receive background sync notices',async t=>{
 const ui=surface(t,{loggedIn:false});let calls=0;ui.install({async syncCheck(){calls++;}});
 ui.network.onLine=false;ui.emit('offline');ui.emit('ddli-sync-dirty');await ui.tick();
 assert.equal(calls,0);assert.deepEqual(ui.notices,[]);
});
