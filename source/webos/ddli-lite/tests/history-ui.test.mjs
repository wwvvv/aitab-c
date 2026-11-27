import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFile} from 'node:fs/promises';
import {adaptItabBackupModule} from '../src/itab-2331-account.mjs';
import {createLogoutController} from '../src/browser/history-controller.mjs';
const source=await readFile(new URL('../src/browser/history-ui.mjs',import.meta.url),'utf8');
function fixture({v2=false,failSync=false,changedDuringSave=false,failCreate=false,failAlert=false,legacyPending=false}={}){
 const calls=[];let options;
 const notes={init:async()=>{},getPlainList:()=>[{id:1,title:'note'}],persistNow:async()=>calls.push('notes-flush'),collectPushItems:()=>legacyPending?[{}]:[],persistLocalOnly:async()=>calls.push('notes-persist')};
 const todos={init:async()=>{},getPlainList:()=>[{id:2,folderId:'folder'}],getPlainFolders:()=>[{id:'folder'}],persistNow:async()=>calls.push('todo-persist')};
 const context=vm.createContext({JSON,Set,Error,location:{reload:()=>calls.push('reload')},
  useNotesStore:()=>notes,useTodoStore:()=>todos,useBase:()=>({value:{theme:'current'}}),useNav:()=>({value:[]}),
  FLUSH_CONFIG:async()=>calls.push('queue-flush'),flushNotesForHistory:async()=>{calls.push('v2-flush');if(failSync)throw Error('unsent notes');},
  appStoreNotes:{toArray:async()=>notes.getPlainList()},hasPendingNotesCheckpoints:()=>false,localStorage:{},createLogoutController,
  nativeBridge:{request:async(path,data)=>{calls.push({path,data});return {data:{empty:!v2}};},refreshAfterHistory:async()=>({notesV2:v2}),logout:async({beforeRevoke})=>{await beforeRevoke();calls.push('logout');}},
  createHistoryController:value=>{options=value;return {create:async()=>{calls.push('create');if(failCreate)throw Error('create failed');return {snapshotId:'point',changedDuringSave};}};},
  messageBox:{alert:async(message,title)=>{calls.push({message,title});if(failAlert)throw Error('closed');}},
  loading:{service:()=>({close:()=>calls.push('mask-close')})},node:()=>{}});
 vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export async function','async function'),context);
 return {options,calls,create:()=>context.createHistoryPoint(),logout:()=>context.logoutWithPendingSaves()};
}
test('history page adapter preserves original list structure, removes upstream history requests and local cache loading',async()=>{
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/backup-BCGNMKgB.js',import.meta.url));
 const result=adaptItabBackupModule(bytes).toString();
 assert.ok(result.includes('class:"history-list"'));assert.ok(result.includes('width:"640px"'));
 assert.ok(result.includes('ddliRestoreHistory(id)'));assert.ok(result.includes('ddliCreateHistory()'));
 assert.ok(!result.includes('/aitab/userConfigHistory/'));assert.ok(!result.includes('S.get("configHistory")'));
});
test('native history actions stay unavailable until list completion and through create refresh',async()=>{
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/backup-BCGNMKgB.js',import.meta.url));
 const adapted=adaptItabBackupModule(bytes).toString();
 const begin=adapted.indexOf('const i=k([])',adapted.indexOf('__name:"hisBackup"'));
 const end=adapted.indexOf('return p(),b(),(e,l)=>',begin);
 assert.ok(begin>=0&&end>begin);
 const deferred=()=>{let resolve;return {promise:new Promise(done=>resolve=done),resolve:value=>resolve(value)};};
 const initial=deferred(),refreshed=deferred(),create=deferred(),restore=deferred(),refreshStarted=deferred();
 const calls=[],errors=[];let lists=0;
 const context=vm.createContext({k:value=>({value}),U:{get:()=>true},
  ddliListHistory:()=>{calls.push('list');if(++lists===1)return initial.promise;refreshStarted.resolve();return refreshed.promise;},
  ddliCreateHistory:()=>{calls.push('create');return create.promise;},
  ddliRestoreHistory:()=>{calls.push('restore');return restore.promise;},
  ddliHistoryError:async error=>errors.push(error),
 });
 vm.runInContext(adapted.slice(begin,end)+';globalThis.actions={p,L,ddliCreate,u,i};',context);
 const {actions}=context;
 const listing=actions.p();assert.equal(actions.u.value,true);
 await actions.ddliCreate();await actions.L('existing');await actions.p();
 assert.deepEqual(calls,['list']);assert.equal(errors.length,0);
 initial.resolve({snapshots:[{snapshotId:'existing',createdAt:'2026-11-04T00:00:00Z'}]});await listing;
 assert.equal(actions.u.value,false);assert.equal(actions.i.value.length,1);
 const saving=actions.ddliCreate();assert.equal(actions.u.value,true);
 await actions.ddliCreate();await actions.L('existing');
 assert.deepEqual(calls,['list','create']);
 create.resolve({snapshotId:'created'});await refreshStarted.promise;
 assert.equal(actions.u.value,true);
 await actions.ddliCreate();await actions.L('created');
 assert.deepEqual(calls,['list','create','list']);
 refreshed.resolve({snapshots:[{snapshotId:'created',createdAt:'2026-11-04T00:01:00Z'}]});await saving;
 assert.equal(actions.u.value,false);assert.equal(actions.i.value[0]._id,'created');
 const restoring=actions.L('created');assert.equal(actions.u.value,true);
 await actions.ddliCreate();await actions.p();
 assert.deepEqual(calls,['list','create','list','restore']);
 restore.resolve({cancelled:true});await restoring;
 assert.equal(actions.u.value,false);assert.equal(errors.length,0);
});
test('UI flush saves legacy notes without forcing migration, and V2 excludes obsolete whole-note data',async()=>{
 for(const v2 of [false,true]){
  const f=fixture({v2});await f.options.flush();
  const update=f.calls.find(c=>c.path==='/aitab/update');assert.ok(update);
  assert.equal(Object.hasOwn(update.data,'notes'),!v2);assert.equal(f.calls.includes('v2-flush'),v2);
  assert.equal(update.data.todo[0].id,'2');assert.equal(update.data.baseConfig.theme,'current');
 }
 const failed=fixture({v2:true,failSync:true});await assert.rejects(failed.options.flush(),/unsent notes/);
 assert.ok(!failed.calls.some(c=>c.path==='/aitab/update'));
});
test('UI refresh checks local changes before hydration and persists before reload',async()=>{
 const f=fixture({v2:true});const before=await f.options.capture();
 await assert.rejects(f.options.refresh({result:{userId:'a'},before:'changed'}),/页面又有编辑/);
 await f.options.refresh({result:{userId:'a'},before});
 assert.deepEqual(f.calls.slice(-4),['v2-flush','notes-persist','todo-persist','reload']);
});


test('unchanged confirmation flush does not increment document revisions after preview',async()=>{
 const f=fixture();await f.options.flush();await f.options.flush();
 assert.equal(f.calls.filter(c=>c.path==='/aitab/update').length,1);
 assert.equal(f.calls.filter(c=>c==='queue-flush').length,4);
});


test('manual history creation warns about edits after save without retrying the committed request',async()=>{
 for(const failAlert of [false,true]){
  const f=fixture({changedDuringSave:true,failAlert});const result=await f.create();
  assert.equal(result.snapshotId,'point');assert.equal(f.calls.filter(c=>c==='create').length,1);
  assert.deepEqual(f.calls.slice(0,2),['create','mask-close']);
  assert.match(f.calls[2].message,/新编辑不一定包含/);assert.equal(f.calls[2].title,'恢复点已保存');
 }
});
test('unchanged save has no warning and failed save closes loading without success message',async()=>{
 const success=fixture();await success.create();assert.deepEqual(success.calls,['create','mask-close']);
 const failure=fixture({failCreate:true});await assert.rejects(failure.create(),/create failed/);
 assert.deepEqual(failure.calls,['create','mask-close']);
});

test('actual history UI logout wiring flushes pending work and closes the mask on success or failure',async()=>{
 const success=fixture({v2:true});await success.logout();
 assert.ok(success.calls.indexOf('notes-flush')<success.calls.indexOf('logout'));
 assert.ok(success.calls.indexOf('todo-persist')<success.calls.indexOf('logout'));
 assert.ok(success.calls.indexOf('v2-flush')<success.calls.indexOf('logout'));
 assert.equal(success.calls.filter(c=>c==='queue-flush').length,2);
 assert.ok(!success.calls.some(c=>c.path==='/aitab/update'),'clean logout must not rewrite entire app documents');
 assert.deepEqual(success.calls.slice(-2),['logout','mask-close']);
 const failed=fixture({v2:true,failSync:true});await assert.rejects(failed.logout(),e=>e.code==='DDLI_LOGOUT_SAVE_PENDING');
 assert.ok(!failed.calls.includes('logout'));assert.equal(failed.calls.at(-1),'mask-close');
});
test('actual UI logout preserves pending unmigrated notes without enabling V2',async()=>{
 const f=fixture({legacyPending:true});await f.logout();
 const update=f.calls.find(c=>c.path==='/aitab/update');assert.ok(update);
 assert.equal(update.data.notes[0].id,'1');assert.ok(!f.calls.includes('v2-flush'));
 const clean=fixture();await clean.logout();assert.ok(!clean.calls.some(c=>c.path==='/aitab/update'));
});
