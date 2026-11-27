import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {adaptItabNotesStore,createItabNotesCheckpoint} from '../src/itab-2331-notes.mjs';
const source=adaptItabNotesStore(await readFile(new URL('../../../vendor/itab-2.3.31/chunks/store-CuC1e9UV.js',import.meta.url))).toString();
const plain=value=>JSON.parse(JSON.stringify(value)),prefix='ddli2331-notes-checkpoint-v1:';
function seam(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
const note=()=>({id:'n',title:'test',content:'baseline',fixed:false,ct:1,ut:2,lut:2,version:2,clientSeq:3,is_dirty:false,deleted:false,conflictOf:null});
function fixture(){
 const values=new Map([['ddli2331-cache-owner','account-A']]);let rows=[note(),{id:'sync-meta',_meta:'sync',since:16}],fail=false,sequence=0;
 const storage={get length(){return values.size;},key:index=>[...values.keys()][index]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
 const table={toArray:async()=>plain(rows),clear:async()=>{rows=[];},bulkPut:async values=>{rows.push(...plain(values));},put:async value=>{rows.push(plain(value));},db:{async transaction(mode,target,fn){
  assert.equal(mode,'rw');assert.equal(target,table);
  const before=plain(rows);try{await fn();if(fail){fail=false;throw Error('simulated disk failure');}}catch(error){rows=before;throw error;}
 }}};
 function tab(){
  const context=vm.createContext({y:{value:[]},P:{value:0},m:'sync-meta',v:'change-stamp',Q:0,W:0,G:false,J:0,L:{value:false},F:null,C:false,
   A:()=>0,k:async()=>table,o:{get:key=>{const raw=storage.getItem(key);return raw?JSON.parse(raw):null;},set(){}},localStorage:storage,
   i:value=>Array.isArray(value)?value:[],x:()=>true,u:()=>`generated-${++sequence}`,U(){},X(){},Z(){},M(){},queueMicrotask,Date,
   et:Object.assign(()=>{},{cancel(){}})});
  context.$=data=>{context.y.value=plain(data);return false;};
  context.q=(rows,target)=>rows.findIndex(row=>row===target||String(row.id)===String(target?.id));
  vm.runInContext(seam('function h(','function w(')+seam('function p(','const y=')+seam('function E(','function A(')+seam('let z=Promise.resolve();','const et=')+seam('async function ot()','function rt('),context);
  return {context,init:()=>vm.runInContext('ot()',context),persist:()=>vm.runInContext('H()',context)};
 }
 return {storage,values,tab,rows:()=>plain(rows),hold(tab){tab.context.k=()=>new Promise(()=>{});},failNext(){fail=true;},replace(data){rows=plain(data);}};
}
function edit(tab){Object.assign(tab.context.y.value[0],{content:'latest offline input',is_dirty:true,clientSeq:4,lut:3});}
function checkpoints(f){return [...f.values.entries()].filter(([key])=>key.startsWith(prefix));}
test('actual H writes a recoverable checkpoint synchronously before its first asynchronous database step',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.hold(a);void a.persist();
 assert.equal(checkpoints(f).length,1,'immediate close cannot rely on an uncommitted asynchronous transaction');
 const saved=JSON.parse(checkpoints(f)[0][1]);assert.equal(saved.owner,'account-A');assert.equal(saved.notes[0].content,'latest offline input');
 assert.equal(f.rows()[0].content,'baseline','held database has not committed anything');
});
test('a fresh store replays the checkpoint before sync and only removes it after successful durable commit',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.hold(a);void a.persist();
 const b=f.tab();await b.init();
 assert.equal(b.context.y.value.find(row=>row.id==='n').content,'latest offline input');
 assert.equal(f.rows().find(row=>row.id==='n').content,'latest offline input');assert.equal(checkpoints(f).length,0);
});
test('failed checkpoint replay keeps the recovery copy and the old committed database intact',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.hold(a);void a.persist();f.failNext();
 const b=f.tab();await assert.rejects(b.init(),/simulated disk failure/);
 assert.equal(checkpoints(f).length>=1,true);assert.equal(f.rows().find(row=>row.id==='n').content,'baseline');
});
test('a different current account never loads another account checkpoint',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.hold(a);const pending=a.persist();
 f.storage.setItem('ddli2331-cache-owner','account-B');f.replace([{...note(),id:'b',content:'B private'},{id:'sync-meta',_meta:'sync',since:5}]);
 await assert.rejects(pending,/identity changed/);
 const b=f.tab();await b.init();assert.deepEqual(plain(b.context.y.value).map(row=>row.content),['B private']);
 assert.equal(checkpoints(f).length,1,'unrelated account checkpoint is not consumed');
});
test('an old tab cannot create a new recovery checkpoint under the next account identity',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.storage.setItem('ddli2331-cache-owner','account-B');
 await assert.rejects(a.persist(),/identity changed/);assert.equal(checkpoints(f).length,0);
});
test('normal in-page login binds the matching UI identity, but an unrelated identity cannot bind',async()=>{
 const f=fixture(),a=f.tab();await a.init();f.storage.setItem('ddli2331-cache-owner','account-B');
 vm.runInContext('ddliBindNotesOwner("account-C")',a.context);await assert.rejects(a.persist(),/identity changed/);
 a.context.y.value=[{...note(),id:'b',content:'B private'}];
 vm.runInContext('ddliBindNotesOwner("account-B")',a.context);await a.persist();
 assert.ok(!checkpoints(f).length);assert.ok(source.includes('e=>{ddliBindNotesOwner(e);e&&x()'));
});
test('compare-and-delete never removes a newer same-tab checkpoint',()=>{
 const f=fixture(),journal=createItabNotesCheckpoint(f.storage,'tab');
 const first=journal.save([note()],[{...note(),content:'first',is_dirty:true}]);
 const second=journal.save([note()],[{...note(),content:'second',is_dirty:true}]);
 assert.equal(journal.remove(first),false);assert.equal(journal.read()[0].data.notes[0].content,'second');
 assert.equal(journal.remove(second),true);assert.equal(journal.read().length,0);
});
test('malformed own checkpoint is retained and rejected, never silently consumed',()=>{
 const f=fixture(),journal=createItabNotesCheckpoint(f.storage,'tab');
 const entry=journal.save([note()],[{...note(),is_dirty:true}]);f.storage.setItem(entry.key,'{"schema":99}');
 assert.throws(()=>journal.read(),/Invalid notes recovery/);assert.equal(f.storage.getItem(entry.key),'{"schema":99}');
});
test('replay after commit but before cleanup is idempotent',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);f.hold(a);void a.persist();
 f.replace([plain(a.context.y.value[0]),{id:'sync-meta',_meta:'sync',since:16}]);const b=f.tab();await b.init();
 assert.equal(b.context.y.value.length,1);assert.equal(b.context.y.value[0].id,'n');assert.equal(b.context.y.value[0].content,'latest offline input');assert.equal(checkpoints(f).length,0);
});
test('unavailable synchronous storage does not block a normal successful IndexedDB save',async()=>{
 const f=fixture(),a=f.tab();await a.init();edit(a);
 const set=f.storage.setItem;f.storage.setItem=(key,value)=>{if(key.startsWith(prefix))throw Object.assign(Error('full'),{name:'QuotaExceededError'});set(key,value);};
 await a.persist();assert.equal(f.rows().find(row=>row.id==='n').content,'latest offline input');assert.equal(checkpoints(f).length,0);
});
test('actual local mutation methods checkpoint before H or pagehide is ever called',async()=>{
 for(const [name,end] of [['markDirty',',persistNow:'],['toggleFixed',',markDirty:'],['removeNote',',purgeNote:']]){
  const f=fixture(),a=f.tab();await a.init();const row=a.context.y.value[0];if(name==='markDirty')row.content='input before any flush';
  const begin=source.indexOf(name+':function('),finish=source.indexOf(end,begin);assert.ok(begin>=0&&finish>begin);
  const mutation=vm.runInContext('('+source.slice(begin+name.length+1,finish)+')',a.context);mutation(row);
  assert.equal(checkpoints(f).length,1,`${name} must not depend on pagehide being delivered`);
  const pending=JSON.parse(checkpoints(f)[0][1]).notes[0];assert.equal(pending.clientSeq,4);
  if(name==='markDirty')assert.equal(pending.content,'input before any flush');
  if(name==='toggleFixed')assert.equal(pending.fixed,true);
  if(name==='removeNote')assert.equal(pending.deleted,true);
 }
 const f=fixture(),a=f.tab();await a.init();const add=vm.runInContext(seam('function rt(','function ut(')+';rt',a.context);
 const created=add({title:'new',content:'not yet flushed'});assert.ok(JSON.parse(checkpoints(f)[0][1]).notes.some(row=>row.id===created.id));
});
