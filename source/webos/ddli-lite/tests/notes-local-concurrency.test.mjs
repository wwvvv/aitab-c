import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {adaptItabNotesStore,mergeItabNotesCaches} from '../src/itab-2331-notes.mjs';
const source=adaptItabNotesStore(await readFile(new URL('../../../vendor/itab-2.3.31/chunks/store-CuC1e9UV.js',import.meta.url))).toString();
const plain=value=>JSON.parse(JSON.stringify(value));
function seam(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
function database(){
 let rows=[],tail=Promise.resolve(),sequence=0;
 const table={toArray:async()=>plain(rows),clear:async()=>{rows=[];},bulkPut:async values=>{rows.push(...plain(values));},put:async value=>{rows.push(plain(value));},db:{transaction(mode,target,fn){
  assert.equal(mode,'rw');assert.equal(target,table);
  const next=tail.then(async()=>{const before=plain(rows);try{return await fn();}catch(error){rows=before;throw error;}});tail=next.catch(()=>{});return next;
 }}};
 return {table,newId:()=>`replica-${++sequence}`,read:()=>plain(rows),replace:values=>{rows=plain(values);}};
}
function tab(db){
 const context=vm.createContext({y:{value:[]},P:{value:16},m:'sync-meta',v:'change-stamp',Q:0,W:0,G:false,J:0,L:{value:true},A:()=>0,k:async()=>db.table,
  o:{set(){}},i:value=>Array.isArray(value)?value:[],x:()=>true,u:db.newId,U(){},X(){},Z(){},queueMicrotask,Date,et:Object.assign(()=>{},{cancel(){}})});
 context.$=values=>{context.y.value=plain(values);};
 vm.runInContext(seam('function h(','function w(')+seam('function p(','const y=')+seam('function E(','function A(')+seam('let z=Promise.resolve();','const et='),context);
 return {context,persist:()=>vm.runInContext('H()',context),reload:()=>vm.runInContext('tt()',context),rows:()=>plain(context.y.value)};
}
const baseline=()=>({id:'n',title:'test',content:'base',fixed:false,ct:1,ut:2,lut:2,version:2,clientSeq:3,is_dirty:false,deleted:false,conflictOf:null});
function edit(t,content){Object.assign(t.context.y.value[0],{content,lut:3,is_dirty:true,clientSeq:4});}
test('actual persistence callbacks in two tabs preserve simultaneous edits as main plus replica',async()=>{
 const db=database(),a=tab(db),b=tab(db);
 a.context.y.value=[baseline()];await a.persist();b.context.y.value=[baseline()];await b.persist();
 edit(a,'A');edit(b,'B');await Promise.all([a.persist(),b.persist()]);
 const saved=db.read().filter(row=>row.id!=='sync-meta');
 assert.ok(saved.some(row=>row.content==='A'),'page A edit must survive');assert.ok(saved.some(row=>row.content==='B'),'page B edit must survive');
 assert.equal(saved.filter(row=>row.conflictOf==='n').length,1,'one conflict replica, not duplicate original IDs');
});
test('actual storage refresh preserves a dirty edit instead of replacing it with another tab snapshot',async()=>{
 const db=database(),a=tab(db);a.context.y.value=[baseline()];await a.persist();edit(a,'B');
 const incoming={...baseline(),content:'A',is_dirty:true,clientSeq:4,lut:3};
 db.replace([incoming,{id:'sync-meta',_meta:'sync',since:16}]);a.context.W=Date.now()+100;
 await a.reload();const saved=db.read().filter(row=>row.id!=='sync-meta');
 assert.ok(saved.some(row=>row.content==='A'));assert.ok(saved.some(row=>row.content==='B'),'cross-tab refresh must not cancel the only pending copy of B');
});
test('actual persistence keeps remote additions and does not resurrect a removed clean note',async()=>{
 const db=database(),a=tab(db);a.context.y.value=[baseline()];await a.persist();
 const other={...baseline(),id:'other',content:'from another tab'};
 db.replace([baseline(),other,{id:'sync-meta',_meta:'sync',since:17}]);edit(a,'local');await a.persist();
 assert.ok(db.read().some(row=>row.id==='other'),'whole-table clear must not erase another tab addition');
 a.context.y.value=a.rows().filter(row=>row.id!=='n');await a.persist();
 assert.ok(!db.read().some(row=>row.id==='n'),'explicit local/server removal is not a missing-cache addition');
});
function merge(base,local,disk){let id=0;return mergeItabNotesCaches(base,local,disk,()=>`copy-${++id}`);}
test('sequential edits of the same branch do not manufacture conflict replicas',()=>{
 const first={...baseline(),content:'first',is_dirty:true,clientSeq:4};
 const second={...first,content:'second',clientSeq:5};
 assert.deepEqual(merge([first],[second],[first]),[second]);
});
test('late acknowledgement advances a newer dirty edit in either tab without losing its payload',()=>{
 const sent={...baseline(),content:'sent',is_dirty:true,clientSeq:4};
 const newer={...sent,content:'newer',clientSeq:5};
 const ack={...sent,is_dirty:false,version:3};
 assert.deepEqual(merge([sent],[newer],[ack]),[{...newer,version:3}]);
 assert.deepEqual(merge([sent],[ack],[newer]),[{...newer,version:3}]);
});
test('different concurrent edit counts still preserve both branches and repeated merge is idempotent',()=>{
 const base=baseline(),a={...base,content:'A',is_dirty:true,clientSeq:8},b={...base,content:'B',is_dirty:true,clientSeq:4};
 const once=merge([base],[a],[b]);
 assert.equal(once.length,2);assert.ok(once.some(row=>row.content==='A'));assert.ok(once.some(row=>row.content==='B'));
 const twice=merge([base],[a],once);assert.deepEqual(twice,once);
});
test('already acknowledged identical payload remains clean rather than reusing its old sequence',()=>{
 const dirty={...baseline(),is_dirty:true,clientSeq:4},ack={...dirty,is_dirty:false,version:3};
 assert.deepEqual(merge([baseline()],[dirty],[ack]),[ack]);
 assert.deepEqual(merge([baseline()],[ack],[dirty]),[ack]);
});
test('a newer clean server version wins main ID while an independent dirty edit survives in a replica',()=>{
 const base=baseline(),local={...base,content:'unsent',is_dirty:true,clientSeq:4},server={...base,content:'server',version:3,clientSeq:6};
 const rows=merge([base],[local],[server]);assert.deepEqual(rows.find(row=>row.id==='n'),server);
 const replica=rows.find(row=>row.conflictOf==='n');assert.equal(replica.content,'unsent');assert.equal(replica.version,0);assert.equal(replica.clientSeq,1);assert.equal(replica.is_dirty,true);
});
test('remote deletion cannot resurrect main ID, but an independent dirty text is preserved',()=>{
 const base=baseline(),local={...base,content:'unsent',is_dirty:true,clientSeq:4};
 const rows=merge([base],[local],[]);assert.ok(!rows.some(row=>row.id==='n'));
 assert.equal(rows[0].conflictOf,'n');assert.equal(rows[0].content,'unsent');
 assert.deepEqual(merge([base],[base],[]),[],'unchanged clean row is simply removed');
});
test('a stale delete cannot erase a concurrent live edit; tombstone plus newer dirty text keeps a copy',()=>{
 const base=baseline(),deleted={...base,deleted:true,is_dirty:true,clientSeq:4},other={...base,content:'live',is_dirty:true,clientSeq:4};
 assert.deepEqual(merge([base],[deleted],[other]),[other]);
 const tombstone={...base,deleted:true,is_dirty:false,version:3,clientSeq:5};
 const rows=merge([base],[tombstone],[other]);assert.equal(rows.find(row=>row.id==='n').deleted,true);
 assert.equal(rows.find(row=>row.conflictOf==='n').content,'live');
});
