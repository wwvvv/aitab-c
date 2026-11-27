import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createSaveScheduler} from '../src/browser/save-scheduler.mjs';
import {adaptItabSaveModule} from '../src/itab-2331-save.mjs';
test('different fields never cancel each other; repeated same field coalesces',async()=>{
 const timers=new Map(),calls=[];let id=0;
 const queue=createSaveScheduler({save:async(...args)=>calls.push(args),setTimer:fn=>{timers.set(++id,fn);return id},clearTimer:i=>timers.delete(i)});
 queue.schedule('navConfig',false,'first');queue.schedule('notes',false,'note');queue.schedule('navConfig',false,'last');
 assert.equal(timers.size,2);assert.equal(queue.pending,2);
 for(const fn of timers.values())fn();
 for(let i=0;i<6;i++)await Promise.resolve();
 assert.deepEqual(calls,[['notes','note'],['navConfig','last']]);assert.equal(queue.pending,0);
});
test('pending and in-flight saves warn before leaving; immediate save waits and reports rejection',async()=>{
 let finish,error;const queue=createSaveScheduler({save:()=>new Promise((r,j)=>{finish=r;error=j}),onError:e=>{assert.equal(e.message,'offline')}});
 const job=queue.schedule('baseConfig',true);await Promise.resolve();
 let prevented=0;const event={preventDefault(){prevented++},returnValue:undefined};queue.beforeUnload(event);
 assert.equal(prevented,1);assert.equal(event.returnValue,'');error(Error('offline'));await job;assert.equal(queue.pending,0);
 queue.beforeUnload(event);assert.equal(prevented,1);
});
test('scheduler adapter checks original digest and exports original API',async()=>{
 const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/save_config-C9LmUyD5.js',import.meta.url));
 const adapted=adaptItabSaveModule(original).toString();assert.match(adapted,/export const SAVE_CONFIG=/);
 assert.equal(spawnSync(process.execPath,['--check','--input-type=module'],{input:adapted,encoding:'utf8'}).status,0);
 assert.throws(()=>adaptItabSaveModule(Buffer.from('changed')),/ITAB_SAVE_MODULE_CHANGED/);
});

test('flush cancels timers, waits active saves and drains edits queued during checkpoint',async()=>{
 const timers=new Map(),calls=[];let id=0,release;
 const gate=new Promise(resolve=>{release=resolve});
 const queue=createSaveScheduler({save:async(field,mode)=>{calls.push([field,mode]);if(field==='baseConfig')await gate},
  setTimer:fn=>{timers.set(++id,fn);return id},clearTimer:id=>timers.delete(id)});
 queue.schedule('baseConfig',false,'first');
 let completed=false;const checkpoint=queue.flush().then(()=>{completed=true});
 await Promise.resolve();assert.equal(completed,false);assert.equal(timers.size,0);
 queue.schedule('navConfig',false,'during');release();await checkpoint;
 assert.deepEqual(calls,[['baseConfig','first'],['navConfig','during']]);
 assert.equal(timers.size,0);assert.equal(queue.pending,0);
});

test('flush remembers previous failed saves and only clears failure after successful retry',async()=>{
 let fail=true;const reported=[];
 const queue=createSaveScheduler({save:async()=>{if(fail)throw Error('offline')},onError:e=>reported.push(e.message)});
 await queue.schedule('baseConfig',true);
 await assert.rejects(queue.flush(),/不能继续重置/);assert.deepEqual(reported,['offline']);
 fail=false;
 await queue.schedule('navConfig',true);
 await assert.rejects(queue.flush(),/不能继续重置/);
 await queue.schedule('baseConfig',true);await queue.flush();
 assert.equal(queue.pending,0);
});
