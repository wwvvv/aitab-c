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
function fixture(mode){
 let user={userId:'a'},revision=3;const calls=[],data=new Map();
 const storage={getItem:key=>data.get(key)??null};
 const reset=createDesktopReset({storage,fetchImpl:async path=>Response.json({code:200,data:path==='/dtab/auth/session'?{authenticated:true,user}:
  {version:'2',contentHash:'a'.repeat(64),baseConfig:{},navConfig:[],unionConfig:[]}}),
  bridge:{previewDesktop:async()=>({userId:'a',revision,desktop:{}}),resetDesktop:async(selection,expected)=>{calls.push({selection,expected});return {code:200}}},
  flush:async()=>calls.push('flush'),reload:()=>assert.fail('signed reset must not reload'),
  confirm:async()=>{if(mode==='edit')data.set('baseConfig','edited');if(mode==='account')user={userId:'b'};return mode!=='cancel'}});
 return {reset,calls};
}
test('signed reset waits for saves, confirms selected version and passes captured identity/revision',async()=>{
 const f=fixture();assert.equal((await f.reset('icon')).cancelled,false);
 assert.equal(f.calls.filter(c=>c==='flush').length,2);const commit=f.calls.at(-1);
 assert.equal(commit.selection.kind,'icon');assert.equal(commit.selection.templateVersion,'2');assert.equal(commit.expected.userId,'a');assert.equal(commit.expected.revision,3);
});
for(const mode of ['cancel','edit','account'])test('signed reset does not commit after '+mode,async()=>{
 const f=fixture(mode);if(mode==='cancel')assert.equal((await f.reset('base')).cancelled,true);else await assert.rejects(f.reset('base'),/已变化/);
 assert.ok(f.calls.every(call=>call==='flush'));
});
