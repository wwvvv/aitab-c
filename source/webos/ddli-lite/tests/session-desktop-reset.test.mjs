import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionClient} from '../src/browser/session-client.mjs';
const signedIn=()=>Response.json({data:{user:{id:'fixture'},csrfToken:'csrf'}});

test('desktop reset documents are unavailable and never issue an old request',async()=>{
 const calls=[];
 const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,options});return signedIn();}});
 await client.login('a','synthetic');
 const before=calls.length;
 await assert.rejects(client.read('desktop'),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 await assert.rejects(client.write('desktop',{}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 await assert.rejects(client.resetDesktop({kind:'icon',templateVersion:'2',templateContentHash:'a'.repeat(64)},3),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 assert.equal(calls.length,before);
 assert.ok(!calls.some(call=>call.path.startsWith('/dtab/')));
});
