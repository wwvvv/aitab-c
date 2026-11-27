import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {adaptItabBackupModule} from '../src/itab-2331-account.mjs';

const source=await readFile(new URL('../src/browser/history-ui.mjs',import.meta.url),'utf8');
function fixture(){
 const calls=[];
 const context=vm.createContext({
  Error,
  nativeBridge:{logout:async options=>{calls.push({method:'logout',options});}},
 });
 vm.runInContext(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export async function','async function'),context);
 return {context,calls};
}
test('history page adapter keeps the original list structure and removes upstream requests',async()=>{
 const bytes=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/backup-BCGNMKgB.js',import.meta.url));
 const result=adaptItabBackupModule(bytes).toString();
 assert.ok(result.includes('class:"history-list"'));assert.ok(result.includes('width:"640px"'));
 assert.ok(!result.includes('/aitab/userConfigHistory/'));assert.ok(!result.includes('S.get("configHistory")'));
});
test('every history and recovery entry reports unavailable without a request',async()=>{
 const {context}=fixture();
 for(const method of ['listHistory','createHistoryPoint','restoreHistoryPoint','listLocalHistory','restoreLocalHistory','deleteLocalHistory']){
  await assert.rejects(context[method](),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 }
});
test('logout is identity-only: no preflight, no old sync, no cache assertion',async()=>{
 const {context,calls}=fixture();
 await context.logoutWithPendingSaves();
 assert.equal(calls.length,1);assert.equal(calls[0].method,'logout');assert.equal(calls[0].options,undefined);
});
test('account deletion requires the current password and stays identity-bound',async()=>{
 const {context,calls}=fixture();
 await assert.rejects(context.deleteAccountWithPendingSaves('a',''),/请输入当前密码/);
 assert.equal(calls.length,0);
 await context.deleteAccountWithPendingSaves('a','secret');
 assert.equal(calls.length,1);assert.equal(calls[0].method,'logout');
 assert.equal(calls[0].options.deletion.identity,'a');assert.equal(calls[0].options.deletion.currentPassword,'secret');
});
test('history source contains no retired sync, recovery or local-snapshot calls',async()=>{
 assert.ok(!source.includes('/aitab/'));
 assert.ok(!source.includes('/dtab/'));
 assert.ok(!source.includes('captureNativeChoice'));
 assert.ok(!source.includes('recordLocalSnapshot'));
});
