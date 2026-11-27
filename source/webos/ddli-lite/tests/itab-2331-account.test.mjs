import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptItabAccountModule,adaptItabBackupModule} from '../src/itab-2331-account.mjs';
import {readFile} from 'node:fs/promises';
import {adaptItabLoginModule} from '../src/itab-2331-login.mjs';
test('account and backup adapters reject unrecognized vendor modules',()=>{
 for(const adapt of [adaptItabAccountModule,adaptItabBackupModule])assert.throws(()=>adapt(Buffer.from('modified')),/MODULE_CHANGED/);
});
test('adapted login and backup use the migrated timestamp field',async()=>{
 for(const [file,adapt] of [['create_login-dQijezXJ.js',adaptItabLoginModule],['backup-BCGNMKgB.js',adaptItabBackupModule]]){
  const original=await readFile(new URL('../../../vendor/itab-2.3.31/chunks/'+file,import.meta.url));
  const source=adapt(original).toString();
  assert.match(source,/\.aitabAsyncTime/);
  assert.doesNotMatch(source,/\.itabAsyncTime/);
 }
});

