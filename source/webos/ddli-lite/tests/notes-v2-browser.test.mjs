import test from 'node:test';import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
const signedIn=()=>Response.json({data:{user:{id:'fixture'},csrfToken:'csrf'}});
test('V2 notes are unavailable and never issue an old request',async()=>{
 const calls=[];
 const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,options});return signedIn();}});
 await client.login('a','test');
 const before=calls.length;
 for(const operation of ['sync','push'])await assert.rejects(client.notes(operation,{since:0}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 assert.equal(calls.length,before);
 assert.ok(!calls.some(call=>call.path.startsWith('/dtab/')));
});
test('bridge notes routes are unavailable and do not switch local notes mode',async()=>{
 let switched=0;
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'a'})},setNotesMode:async()=>{switched++;}});
 for(const path of ['/aitab/notes/sync','/aitab/notes/push']){
  await assert.rejects(bridge.request(path,{}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 }
 assert.equal(switched,0);
});
