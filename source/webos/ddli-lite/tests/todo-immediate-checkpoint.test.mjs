import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {adaptItabTodoStore,createItabTodoCheckpoint,mergeItabTodoCheckpoint} from '../src/itab-2331-todo.mjs';
const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/store-s8m-GpnK.js',import.meta.url));
const source=adaptItabTodoStore(original).toString();
const plain=value=>JSON.parse(JSON.stringify(value));
const task=(id,content,done=false)=>({id,content,done,ct:1,ut:1});
function fixture(){
 const values=new Map([['ddli2331-cache-owner','A']]);
 const storage={get length(){return values.size;},key:i=>[...values.keys()][i]??null,getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
 const disk=new Map([['todo',[task('old','original')]],['todoFolder',[{id:'in-plan',name:'Tasks'}]]]);
 let fail=false,sequence=0;
 const db={get:async key=>plain(disk.get(key)??null),set:async(key,value)=>{if(fail)throw Error('disk unavailable');disk.set(key,plain(value));}};
 function tab(){
  const watchers=[],timers=[];
  const context={localStorage:storage,console,j:()=>({value:[]}),e:fn=>fn(),s:value=>({value}),u:value=>({value}),o:value=>Array.isArray(value)?value:[],M:()=>[{id:'in-plan',name:'Tasks'}],A:plain,p:value=>value,f:value=>value,h:value=>value,r:()=>String(++sequence),g:['in-today','in-all','in-week'],x:()=> '2026-11-17',D:'check',a:{on(){}},n:{get:()=>[],set(){}},t:async()=>({default:db,SAVE_CONFIG(){}}),__vite__mapDeps:()=>[],c:(ref,fn)=>watchers.push(fn),d:fn=>{const pending=()=>timers.push(fn);pending.cancel=()=>{};pending.flush=()=>{};return pending;}};
  const start=source.indexOf('b=e(()=>{'),end=source.indexOf('}),O=Object.freeze',start);
  assert.ok(start>=0&&end>start);
  const store=vm.runInNewContext(source.slice(start+2,end+2),context);
  return {store,watchers,timers,init:()=>store.init()};
 }
 return {storage,values,disk,tab,fail:()=>{fail=true;}};
}

test('closing before debounce preserves new task, changed text and completed state in the next store',async()=>{
 const f=fixture(),a=f.tab();await a.init();
 Object.assign(a.store.list.value[0],{content:'offline edit 中文',done:true,ut:2});
 a.store.addTodo({content:'new while offline',expire:'2026-11-17',folderId:'in-today'});
 a.watchers[0](); // Original synchronous Vue watch callback, before its 500 ms timer.
 assert.equal(f.disk.get('todo')[0].content,'original');
 const b=f.tab();await b.init();
 const rows=plain(b.store.getPlainList());
 assert.ok(rows.some(row=>row.content==='new while offline'&&!row.done));
 assert.deepEqual(rows.find(row=>row.id==='old'),{...task('old','offline edit 中文',true),ut:2});
 assert.deepEqual(f.disk.get('todo'),rows);
 assert.equal(f.values.size,1,'only durable replay may remove the recovery copy');
});

test('failed durable replay retains the safety copy and does not report ready',async()=>{
 const f=fixture(),a=f.tab();await a.init();a.store.list.value.push(task('new','offline'));a.watchers[0]();f.fail();
 const b=f.tab();await assert.rejects(b.init(),/disk unavailable/);
 assert.equal(b.store.ready.value,false);
 assert.deepEqual(f.disk.get('todo'),[task('old','original')]);
 assert.ok(createItabTodoCheckpoint(f.storage,'inspect').read('todo').some(entry=>entry.data.rows.some(row=>row.id==='new'&&row.content==='offline')));
});

test('checkpoint replay is account scoped and compare-and-delete preserves newer edits',()=>{
 const f=fixture(),a=createItabTodoCheckpoint(f.storage,'tab');
 const old=a.save('todo',[],[task('n','first')]);a.save('todo',[],[task('n','second')]);a.remove(old);
 assert.equal(a.read('todo')[0].data.rows[0].content,'second');
 f.storage.setItem('ddli2331-cache-owner','B');assert.deepEqual(a.read('todo'),[]);
});

test('replay retains unrelated tasks, preserves concurrent edits and is idempotent',()=>{
 let id=0;const base=[task('a','original'),task('delete','remove me')];
 const local=[task('a','offline'),task('new','new')];
 const disk=[task('a','other page'),task('delete','remove me'),task('other','unrelated')];
 const merged=mergeItabTodoCheckpoint(base,local,disk,()=> 'replica-'+(++id));
 assert.deepEqual(new Set(merged.map(row=>row.content)),new Set(['other page','offline','new','unrelated']));
 assert.deepEqual(mergeItabTodoCheckpoint(base,local,merged,()=> 'replica-'+(++id)),merged);
});

test('changed upstream todo module is rejected',()=>{
 assert.throws(()=>adaptItabTodoStore(Buffer.from('changed')),/ITAB_TODO_STORE_CHANGED/);
});
