import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuestDesktopReset,writeDesktopCache} from '../src/browser/desktop-reset.mjs';
const template={version:'2',contentHash:'a'.repeat(64),baseConfig:{theme:'new'},navConfig:[{id:'new'}],unionConfig:[{id:'mapping'}]};
function fixture(options={}){
 const data=new Map([['baseConfig','{"theme":"old"}'],['navConfig','[{"id":"old"}]'],['unionConfig','[]'],['notes','protected'],['todo','protected']]);
 let fail=false,reads=0;const calls=[];
 const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>{if(fail&&key==='unionConfig'){fail=false;throw Error('quota')}data.set(key,value)},removeItem:key=>data.delete(key)};
 const reset=createGuestDesktopReset({storage,fetchImpl:async(url,opts)=>{calls.push({url,opts});return Response.json({code:200,data:template})},readIdentity:async()=>{reads++;return null},confirm:async()=>true,...options});
 return {reset,data,storage,calls,get reads(){return reads},fail(){fail=true}};
}
for(const kind of ['base','icon'])test('guest '+kind+' reset changes only selected desktop keys and issues no writes to server',async()=>{
 const f=fixture(),before=new Map(f.data);const result=await f.reset(kind);
 assert.equal(result.cancelled,false);assert.equal(f.reads,2);
 assert.equal(f.data.get('notes'),'protected');assert.equal(f.data.get('todo'),'protected');
 if(kind==='base'){assert.equal(f.data.get('navConfig'),before.get('navConfig'));assert.equal(f.data.get('unionConfig'),'[]')}
 else{assert.equal(f.data.get('baseConfig'),before.get('baseConfig'));assert.deepEqual(JSON.parse(f.data.get('unionConfig')),template.unionConfig)}
 assert.deepEqual(JSON.parse(f.data.get('ddli2331-guest-template'))[kind],{version:'2',contentHash:template.contentHash});
 assert.equal(f.calls.length,2);assert.ok(f.calls[1].url.endsWith('templateVersion=2'));
 assert.ok(f.calls.every(call=>!call.opts.method&&call.opts.credentials==='same-origin'));
});
test('cancel leaves all guest data unchanged',async()=>{
 const f=fixture({confirm:async()=>false}),before=new Map(f.data);
 assert.deepEqual(await f.reset('icon'),{cancelled:true});assert.deepEqual(f.data,before);assert.equal(f.calls.length,1);
});
test('editing during confirmation rejects without overwriting new edit',async()=>{
 let f;f=fixture({confirm:async()=>{f.storage.setItem('baseConfig','new user edit');return true}});
 await assert.rejects(f.reset('base'),/已变化/);assert.equal(f.data.get('baseConfig'),'new user edit');
 assert.equal(f.data.has('ddli2331-guest-template'),false);
});
test('changed template or new signed-in identity cannot commit guest reset',async()=>{
 for(const mode of ['template','identity']){
  let count=0;const f=fixture(mode==='identity'?{readIdentity:async()=>++count===1?null:{userId:'other'}}:
   {fetchImpl:async()=>Response.json({code:200,data:++count===1?template:{...template,baseConfig:{theme:'changed'}}})});
  const before=new Map(f.data);await assert.rejects(f.reset('icon'),/已变化/);assert.deepEqual(f.data,before);
 }
});
test('cache failure rolls back prior fields; protected keys cannot be supplied',async()=>{
 const f=fixture(),before=new Map(f.data);f.fail();
 await assert.rejects(f.reset('icon'),/quota/);assert.deepEqual(f.data,before);
 assert.throws(()=>writeDesktopCache(f.storage,{notes:'erase'}),/不可重置/);
 assert.deepEqual(f.data,before);
});
test('failed save checkpoint prevents even a template request',async()=>{
 const f=fixture({flush:async()=>{throw Error('save failed')}}),before=new Map(f.data);
 await assert.rejects(f.reset('base'),/save failed/);assert.equal(f.calls.length,0);assert.deepEqual(f.data,before);
});

test('overlapping reset is rejected and cancellation releases the operation lock',async()=>{
 let release;const gate=new Promise(resolve=>{release=resolve});
 const f=fixture({confirm:()=>gate});const first=f.reset('base');
 await assert.rejects(f.reset('icon'),/已有重置/);release(false);
 assert.deepEqual(await first,{cancelled:true});assert.deepEqual(await f.reset('base'),{cancelled:true});
});
test('rollback failure is explicit rather than claiming the original cache was restored',()=>{
 const storage={getItem:()=>null,setItem:()=>{throw Error('unavailable')},removeItem:()=>{throw Error('unavailable')}};
 assert.throws(()=>writeDesktopCache(storage,{baseConfig:'{}'}),error=>error instanceof AggregateError&&/恢复未完成/.test(error.message));
});
