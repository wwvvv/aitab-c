import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionClient } from '../src/browser/session-client.mjs';
const platform=(data,status=200)=>Response.json({data},{status});
const signedIn=(id='u1')=>platform({user:{id,username:id},csrfToken:'csrf'});
test('platform login returns the UI user without sending a session CSRF token', async () => {
  const calls=[];
  const client=createSessionClient({fetchImpl:async(path,options)=>{
    calls.push({path,...options});
    if(path==='/api/v1/auth/login')return signedIn('u1');
    if(path==='/api/v1/auth/logout')return platform({ok:true});
    throw Error('unexpected data request');
  }});
  const user=await client.login('alice','secret');
  assert.deepEqual(user,{userId:'u1',username:'u1',nickname:'',avatar:'',email:'',roles:[]});
  assert.equal(calls[0].path,'/api/v1/auth/login'); assert.equal(calls[0].method,'POST');
  assert.equal(JSON.parse(calls[0].body).password,'secret'); assert.equal(calls[0].credentials,'same-origin');
  assert.equal(calls[0].headers['X-CSRF-Token'],undefined,'login has no session token yet');
  await client.logout();
  const logout=calls.at(-1);
  assert.equal(logout.path,'/api/v1/auth/logout');assert.equal(logout.headers['X-CSRF-Token'],'csrf');
  assert.equal(client.user,null);
});
test('expired session clears identity and pending document access', async()=>{
  let expired=false;
  const client=createSessionClient({fetchImpl:async(path)=>path==='/api/v1/auth/session'
    ?(expired?Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401}):signedIn('u'))
    :platform({})});
  await client.refresh(); assert.equal(client.user.userId,'u');
  expired=true; assert.equal(await client.refresh(),null); assert.equal(client.user,null);
});
test('logout without an in-memory session still asks the server to revoke the cookie',async()=>{
  const calls=[];
  const client=createSessionClient({fetchImpl:async(path,options)=>{
    calls.push({path,...options});
    return Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401});
  }});
  await client.logout();
  assert.equal(calls[0].path,'/api/v1/auth/logout');assert.equal(calls[0].headers['X-CSRF-Token'],undefined);
  assert.equal(client.user,null);
});
test('delete account uses the platform path and keeps actionable status codes',async()=>{
  for(const [status,code] of [[400,'DDLI_DELETE_PASSWORD'],[401,'DDLI_DELETE_PASSWORD'],[403,'DDLI_DELETE_FORBIDDEN'],[409,'DDLI_DELETE_FILES']]){
    const calls=[];
    const client=createSessionClient({fetchImpl:async(path,options)=>{
      calls.push({path,...options});
      if(path==='/api/v1/auth/session')return signedIn('member-1');
      return Response.json({error:{code:'REQUEST_REJECTED',message:'sensitive backend detail',retryable:false}},{status});
    }});
    await client.refresh();
    await assert.rejects(client.deleteAccount('password'),error=>error.code===code&&error.status===status);
    const deletion=calls.at(-1);
    assert.equal(deletion.path,'/api/v1/me/account');assert.equal(deletion.method,'DELETE');
    assert.equal(deletion.headers['X-CSRF-Token'],'csrf');assert.deepEqual(JSON.parse(deletion.body),{currentPassword:'password'});
    assert.equal(client.user.userId,'member-1','a rejected deletion keeps the session');
  }
  let deleted=false;
  const client=createSessionClient({fetchImpl:async(path,options)=>{
    if(path==='/api/v1/auth/session')return signedIn('member-1');
    deleted=true;assert.equal(options.method,'DELETE');return platform({ok:true});
  }});
  await client.refresh();await client.deleteAccount('password');
  assert.equal(deleted,true);assert.equal(client.user,null);
});
