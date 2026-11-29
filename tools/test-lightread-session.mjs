import test from 'node:test';
import assert from 'node:assert/strict';
import {createDDLIClient} from '../source/apps/lightread/src/ddli/session.ts';
function fixture(){
 let user='alice',networkError=false,offline=false,changed=0;const writes=[];
 const client=createDDLIClient({onChange:()=>changed++,offlineGuest:()=>offline,fetchImpl:async(url,init={})=>{
  if(networkError)throw Error('offline');
  assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');
  if(url==='/api/v1/auth/session')return user?Response.json({data:{user:{id:user,username:user},csrfToken:'csrf-'+user}}):Response.json({}, {status:401});
  writes.push({url,method:init.method,csrf:init.headers['X-CSRF-Token']});return Response.json({data:{items:[]}});
 }});
 return {client,writes,get changed(){return changed},set user(value){user=value},set offline(value){offline=value},set networkError(value){networkError=value}};
}
test('DDLI identity and CSRF are reused by LightRead account requests',async()=>{
 const f=fixture();assert.equal((await f.client.session()).scope,'alice');await f.client.request('/files/id/references','POST',{appId:'lightread',projectId:'books',purpose:'book'});
 assert.deepEqual(f.writes,[{csrf:'csrf-alice',url:'/api/v1/files/id/references',method:'POST'}]);
});
test('guest reading cannot upload through the account client',async()=>{
 const f=fixture();f.user=null;assert.equal((await f.client.session()).scope,'guest');await assert.rejects(f.client.request('/files','POST',{}));assert.equal(f.writes.length,0);
});
test('switching accounts cannot redirect an in-flight reader to another library',async()=>{
 for(const next of [null,'bob']){const f=fixture();await f.client.session();f.user=next;await assert.rejects(f.client.request('/files/id/content'),{code:'DDLI_IDENTITY_CHANGED'});assert.equal(f.changed,1);assert.equal(f.writes.length,0);await assert.rejects(f.client.session());}
});
test('sign-in does not merge guest books',async()=>{
 const f=fixture();f.user=null;await f.client.session();f.user='alice';await assert.rejects(f.client.request('/files','POST',{}),{code:'DDLI_IDENTITY_CHANGED'});assert.equal(f.writes.length,0);
});
test('a network failure is not treated as a guest session',async()=>{
 const f=fixture();f.networkError=true;await assert.rejects(f.client.session(),/offline/);assert.equal(f.client.scope,undefined);
});
test('offline fallback is restricted to a known guest, never an account',async()=>{
 const guest=fixture();guest.offline=true;guest.networkError=true;assert.equal((await guest.client.session()).scope,'guest');
 const account=fixture();await account.client.session();account.offline=true;account.networkError=true;await assert.rejects(account.client.session(),/offline/);assert.equal(account.client.scope,'alice');
});
