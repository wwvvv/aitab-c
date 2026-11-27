import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
const signedIn=(id='a')=>Response.json({data:{user:{id},csrfToken:'csrf-'+id}});

test('native components are explicitly unavailable after platform login and issue no request',async()=>{
 const calls=[];
 const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,...options});return signedIn('a');}});
 await assert.rejects(client.component('/status'),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 assert.equal(calls.length,0,'component must not touch the network before login');
 await client.login('a','test');
 const before=calls.length;
 await assert.rejects(client.component('/pdf/splitPdf',{method:'POST',body:new FormData()}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 for(const path of ['/status','/subscriptions','/pay','https://api.itab.link/status']){
  await assert.rejects(client.component(path),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 }
 assert.equal(calls.length,before);
});

test('native bridge component call is a hard stop',async()=>{
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'a'}),component:async()=>assert.fail('must not call')}});
 await assert.rejects(bridge.component('/status'),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
});
