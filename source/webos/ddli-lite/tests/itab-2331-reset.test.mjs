import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {adaptItabResetModule,adaptItabResetConfig,resetModulePath,resetConfigModulePath} from '../src/itab-2331-reset.mjs';
import {createDesktopReset} from '../src/browser/desktop-reset.mjs';
test('both pinned native reset modules parse and reject unknown versions',async()=>{
 for(const [path,adapt] of [[resetModulePath,adaptItabResetModule],[resetConfigModulePath,adaptItabResetConfig]]){
  const bytes=await readFile(new URL('../../../vendor/itab-2.3.31'+path,import.meta.url));const source=adapt(bytes).toString();
  const parsed=spawnSync(process.execPath,['--check','--input-type=module'],{input:source,encoding:'utf8'});assert.equal(parsed.status,0,parsed.stderr);
  assert.throws(()=>adapt(Buffer.concat([bytes,Buffer.from(' ')])),/MODULE_CHANGED/);
 }
});
test('signed-in reset reports unavailable before flushing or reading a template',async()=>{
 let flushes=0,templates=0,reloads=0;
 const reset=createDesktopReset({storage:{getItem:()=>null,setItem(){},removeItem(){}},
  fetchImpl:async path=>{
   if(path==='/api/v1/auth/session')return Response.json({data:{user:{id:'a'},csrfToken:'csrf'}});
   templates++;return Response.json({code:200,data:{version:'2',contentHash:'a'.repeat(64),baseConfig:{},navConfig:[],unionConfig:[]}});
  },flush:async()=>{flushes++;},reload:()=>reloads++,confirm:async()=>true});
 await assert.rejects(reset('icon'),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 assert.equal(flushes,0);assert.equal(templates,0);assert.equal(reloads,0);
});
