import test from 'node:test';import assert from 'node:assert/strict';
import {registrationStatus} from '../src/browser/registration.mjs';
import {createSessionClient} from '../src/browser/session-client.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
import {syncReadResult} from '../src/sync-protocol.mjs';
test('registration availability fails closed',async()=>{
 assert.equal(await registrationStatus(async()=>({ok:true,json:async()=>({code:200,data:{registrationOpen:true}})})),true);
 for(const payload of [{code:200,data:{registrationOpen:false}},{code:200,data:{registrationOpen:'true'}},{code:500}])assert.equal(await registrationStatus(async()=>({ok:true,json:async()=>payload})),false);
 assert.equal(await registrationStatus(async()=>{throw Error('offline')}),false);
});
test('registration posts credentials only in body without CSRF from another session',async()=>{
 const calls=[];const client=createSessionClient({fetchImpl:async(path,options)=>{calls.push({path,options});return {ok:true,status:200,json:async()=>({code:200,data:{created:true}})}}});
 await client.register('test_user','test_password');assert.equal(calls[0].path,'/dtab/auth/register');assert.equal(calls[0].options.method,'POST');assert.equal(calls[0].options.headers['X-Dtab-CSRF'],undefined);assert.deepEqual(JSON.parse(calls[0].options.body),{username:'test_user',password:'test_password'});
});
test('bridge registers then logs in and fully hydrates before reporting success',async()=>{
 const order=[];const user={userId:'new-user',username:'new_user'};
 const client={register:async()=>order.push('register'),login:async()=>{order.push('login');return user},refresh:async()=>user,sync:async()=>syncReadResult({desktop:{schemaVersion:1,navConfig:[],baseConfig:{}},apps:{schemaVersion:1,notes:[],todo:[],todoFolder:[]},notes:[],expected:{desktopRevision:1,appsRevision:1,notesCursor:0,notesEnabled:false},timestamp:1})};
 const bridge=createNativeBridge({client,clearCache:async()=>order.push('clear'),hydrate:async()=>order.push('hydrate'),rememberUser:()=>order.push('remember')});
 const result=await bridge.request('/user/register',{username:'new_user',password:'password'});assert.equal(result.data._id,'new-user');assert.deepEqual(order,['register','login','clear','hydrate','remember']);
 client.register=async()=>{throw Object.assign(Error('closed'),{status:403})};await assert.rejects(bridge.request('/user/register',{}),e=>e.status===403);assert.equal(order.length,5);
});
