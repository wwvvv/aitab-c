import test from 'node:test';import assert from 'node:assert/strict';
import {createNotesHandler} from '../src/notes-v2-handler.mjs';
import {csrfFor} from '../../ddli-api/src/lib/contracts.mjs';
const origin='https://notes.example.invalid',csrfSecret='v2-handler-test-secret-not-for-production',token='a'.repeat(43);
const request=(data={since:0},headers={},path='/dtab/notes/sync')=>new Request(origin+path,{method:'POST',headers:{
  origin,'x-dtab-client':'newtab-v1','x-dtab-csrf':csrfFor(token,csrfSecret),cookie:'ddli_web_token='+token,
  'content-type':'application/json',...headers},body:JSON.stringify(data)});
test('V2 handler passes only cookie identity and original body to authenticated storage',async()=>{
 const calls=[];const handle=createNotesHandler({origin,csrfSecret,notes:{sync:async(...args)=>{calls.push(args);return {updates:[],deletes:[],serverTime:1}}}});
 const response=await handle(request());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(calls,[[token,{since:0}]]);assert.equal((await response.json()).data.serverTime,1);
});
test('V2 origin CSRF client query and cookie gates run before storage',async()=>{
 const handle=createNotesHandler({origin,csrfSecret,notes:{sync:()=>assert.fail('must not call storage')}});
 for(const headers of [{origin:'https://other.invalid'},{'x-dtab-csrf':'bad'},{'x-dtab-client':'bad'},{cookie:''}])
   assert.equal((await handle(request(undefined,headers))).status,headers.cookie===''?401:403);
 assert.equal((await handle(request(undefined,{},'/dtab/notes/sync?token=not-allowed'))).status,403);
 assert.equal((await handle(new Request(origin+'/dtab/notes/sync'))).status,405);
 assert.equal((await handle(new Request(origin+'/dtab/notes/unknown'))).status,404);
});
test('V2 handler bounds body bytes and masks backend internals',async()=>{
 const handle=createNotesHandler({origin,csrfSecret,notes:{sync:async()=>{throw Error('private database details')}}});
 assert.equal((await handle(request({}, {'content-type':'text/plain'}))).status,415);
 assert.equal((await handle(request({text:'中'.repeat(1000001)}))).status,413);
 const failure=await handle(request());assert.equal(failure.status,502);assert.ok(!(await failure.text()).includes('private'));
});
