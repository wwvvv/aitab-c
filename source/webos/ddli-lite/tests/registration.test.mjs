import test from 'node:test';import assert from 'node:assert/strict';
import {registrationStatus} from '../src/browser/registration.mjs';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
test('registration availability fails closed',async()=>{
 assert.equal(await registrationStatus(async()=>({ok:true,json:async()=>({data:{registrationOpen:true}})})),true);
 for(const payload of [{data:{registrationOpen:false}},{data:{registrationOpen:'true'}},{error:{code:'DB_UNAVAILABLE',message:'服务暂不可用',retryable:true}}])assert.equal(await registrationStatus(async()=>({ok:true,json:async()=>payload})),false);
 assert.equal(await registrationStatus(async()=>({ok:false,status:503,json:async()=>({error:{code:'DB_UNAVAILABLE',message:'服务暂不可用',retryable:true}})})),false);
 assert.equal(await registrationStatus(async()=>{throw Error('offline')}),false);
});
test('registration posts credentials only in body and adopts the platform session',async()=>{
 const calls=[];const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,options});return Response.json({data:{user:{id:'user-1',username:'test_user',nickname:'test_user'},csrfToken:'csrf'}})}});
 const user=await client.register('test_user','test_password');
 assert.equal(calls[0].path,'/api/v1/auth/register');assert.equal(calls[0].options.method,'POST');
 assert.equal(calls[0].options.headers['X-CSRF-Token'],undefined);assert.deepEqual(JSON.parse(calls[0].options.body),{username:'test_user',password:'test_password'});
 assert.equal(user.userId,'user-1');assert.equal(client.user.userId,'user-1');
});
test('bridge registration adopts the platform session without a second login',async()=>{
 const order=[];const user={userId:'new-user',username:'new_user'};
 const client={register:async()=>{order.push('register');return user;},login:async()=>assert.fail('register must not log in again'),refresh:async()=>user,
  sync:async()=>assert.fail('old sync must not run'),logout:async()=>order.push('logout')};
 const bridge=createNativeBridge({client,clearCache:async()=>order.push('clear'),rememberUser:()=>order.push('remember')});
 const result=await bridge.request('/user/register',{username:'new_user',password:'password'});assert.equal(result.data._id,'new-user');assert.deepEqual(order,['register','clear','remember']);
 client.register=async()=>{throw Object.assign(Error('closed'),{status:403})};await assert.rejects(bridge.request('/user/register',{}),e=>e.status===403);assert.deepEqual(order,['register','clear','remember']);
});
