import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {createDesktopReset} from '../src/browser/desktop-reset.mjs';

test('signed-in desktop reset is unavailable and never reaches old sync',async()=>{
 let fetched=0;
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'a'}),sync:async()=>assert.fail('old sync must not run'),
  resetDesktop:async()=>assert.fail('old reset must not run')}});
 for(const method of ['previewDesktop','resetDesktop']){
  await assert.rejects(bridge[method](),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 }
 assert.equal(fetched,0);
});

test('a guest reset path does not consult the sync bridge',async()=>{
 const bridge=createNativeBridge({client:{refresh:async()=>null}});
 await assert.rejects(bridge.previewDesktop(),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
});
test('signed-in reset stops before flushing local data or requesting a template',async()=>{
 let flushes=0,templates=0;
 const reset=createDesktopReset({storage:{getItem:()=>null,setItem(){},removeItem(){}},
  fetchImpl:async(path)=>{if(path!='/api/v1/auth/session')templates++;return Response.json({data:{user:{id:'a'},csrfToken:'csrf'}});},
  bridge:{previewDesktop:async()=>assert.fail('old bridge must not run')},
  flush:async()=>{flushes++;},confirm:async()=>true,reload:()=>{}});
 await assert.rejects(reset('base'),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 assert.equal(flushes,0);assert.equal(templates,0,'only platform session read is allowed');
});
