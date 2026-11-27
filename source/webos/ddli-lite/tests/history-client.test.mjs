import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
const signedIn=()=>Response.json({data:{user:{id:'fixture'},csrfToken:'fixture-csrf'}});

test('cloud history is unavailable and never issues an old request',async()=>{
 const calls=[];
 const client=createSessionClient({fetchImpl:async(path,init)=>{calls.push({path,init});return signedIn();}});
 await client.login('fixture','test');
 const before=calls.length;
 for(const action of ['list','create','preview','restore','receipt']){
  await assert.rejects(client.history(action,{requestId:'11111111-1111-4111-8111-111111111111'}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 }
 assert.equal(calls.length,before);
 assert.ok(!calls.some(call=>call.path.startsWith('/dtab/')));
});
