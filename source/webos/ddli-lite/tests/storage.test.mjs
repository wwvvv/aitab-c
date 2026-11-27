import test from 'node:test';
import assert from 'node:assert/strict';
import {createStorageHandler} from '../src/storage-handler.mjs';
import {transportMethods} from '../src/cloud-routes.mjs';
const origin='https://storage.test',token='a'.repeat(43);
test('storage route checks method, origin, query and cookie before service access',async()=>{
 let calls=0;
 const handle=createStorageHandler({origin,storage:{usage:async()=>{calls++;return {};}}});
 const request=(url,method='GET',cookie='')=>handle(new Request(url,{method,headers:{cookie}}));
 assert.deepEqual(transportMethods('/dtab/storage'),['GET']);
 assert.equal((await request(origin+'/dtab/storage','POST')).status,405);
 assert.equal((await request(origin+'/dtab/storage?owner=other','GET','ddli_web_token='+token)).status,403);
 assert.equal((await request('https://other.test/dtab/storage','GET','ddli_web_token='+token)).status,403);
 assert.equal((await request(origin+'/dtab/storage')).status,401);
 assert.equal(calls,0);
});
test('storage masks database errors and uses no-store even on failure',async()=>{
 let error=Error('private connection details');
 const handle=createStorageHandler({origin,storage:{usage:async()=>{throw error;}}});
 const request=()=>handle(new Request(origin+'/dtab/storage',{headers:{cookie:'ddli_web_token='+token}}));
 let response=await request();assert.equal(response.status,502);assert.equal(response.headers.get('cache-control'),'no-store');assert.ok(!(await response.text()).includes('private'));
 error=Object.assign(Error('missing relation'),{code:'42P01'});response=await request();assert.equal(response.status,503);
 error=Object.assign(Error('internal auth detail'),{status:401});response=await request();assert.equal(response.status,401);assert.ok(!(await response.text()).includes('internal'));
});
