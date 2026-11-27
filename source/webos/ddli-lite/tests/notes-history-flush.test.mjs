import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
import {adaptItabNotesSync} from '../src/itab-2331-notes-sync.mjs';
const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/sync-c56rjk-T.js',import.meta.url));
const adapted=adaptItabNotesSync(original).toString();
function fixture({sync=async()=>{},pending=()=>[],persist=async()=>{},needed=false,enabled=true,active=null}={}){
 const context=vm.createContext({ddliSyncFailures:0,S:()=>enabled,T:{cancel(){}},u:active,w:{needed,upgrading:false,synced:true},s:()=>({getLastSyncSince:()=>5,collectPushItems:pending,persistLocalOnly:persist})});
 context.I=()=>sync(context);
 vm.runInContext(adapted.slice(adapted.indexOf('export async function flushNotesForHistory')).replace('export ',''),context);
 return ()=>vm.runInContext('flushNotesForHistory()',context);
}
test('notes strict adapter pins original and changes only catch tracking plus added export',()=>{
 assert.throws(()=>adaptItabNotesSync(Buffer.from('changed')),/CHANGED/);
 const main=adapted.slice('let ddliSyncFailures=0;\n'.length,adapted.indexOf('\nexport async function flushNotesForHistory'));
 assert.equal(main.replace('catch{ddliSyncFailures++}finally{','catch{}finally{'),original.toString());
});
test('strict flush observes swallowed network errors, pending uploads and migration state',async()=>{
 await assert.rejects(fixture({sync:async c=>{c.ddliSyncFailures++;}})(),/尚未完成/);
 await assert.rejects(fixture({pending:()=>[{}]})(),/未上传/);
 await assert.rejects(fixture({needed:true})(),/升级/);
 await assert.rejects(fixture({enabled:false})(),/登录/);
});
test('strict flush awaits persistence and catches concurrent edits or persistence errors',async()=>{
 let persisted=false;await fixture({persist:async()=>{persisted=true;}})();assert.equal(persisted,true);
 let edited=false;await assert.rejects(fixture({pending:()=>edited?[{}]:[],persist:async()=>{edited=true;}})(),/刚刚改变/);
 await assert.rejects(fixture({persist:async()=>{throw Error('disk full');}})(),/disk full/);
});
