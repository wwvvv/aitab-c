import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';

function fixture(overrides={}){
 const calls=[];
 const client={
  login:async(username,password)=>{calls.push(['login',username,password]);return {userId:'u1',username,nickname:''};},
  register:async(username,password)=>{calls.push(['register',username,password]);return {userId:'u2',username,nickname:'注册昵称'};},
  refresh:async()=>({userId:'u1',username:'alice',nickname:''}),
  logout:async()=>{calls.push(['logout']);},
  deleteAccount:async password=>{calls.push(['delete',password]);},
  ...overrides.client,
 };
 const bridge=createNativeBridge({client,clearCache:async()=>calls.push(['clear']),rememberUser:user=>calls.push(['remember',user.userId]),...overrides});
 return {bridge,calls};
}

test('login adopts the platform user, clears the old cache and remembers the new owner',async()=>{
 const {bridge,calls}=fixture();
 const value=await bridge.request('/user/login',{username:'alice',password:'secret'});
 assert.equal(value.token,'aitab-session');assert.equal(value.data._id,'u1');assert.equal(value.data.userId,'u1');
 assert.equal(value.data.nickname,'alice','nickname falls back to username');
 assert.deepEqual(value.data.aitabAsyncTime,{});assert.equal(Object.hasOwn(value.data,'itabAsyncTime'),false);
 assert.deepEqual(calls,[['login','alice','secret'],['clear'],['remember','u1']]);
});
test('registration opens the platform session without a second login',async()=>{
 const {bridge,calls}=fixture();
 const value=await bridge.request('/user/register',{username:'bob',password:'password'});
 assert.equal(value.data._id,'u2');assert.equal(value.data.nickname,'注册昵称');
 assert.deepEqual(calls,[['register','bob','password'],['clear'],['remember','u2']]);
});
test('a failed cache clear revokes the new session instead of reporting success',async()=>{
 let revoked=false;
 const bridge=createNativeBridge({client:{login:async()=>({userId:'u1'}),logout:async()=>{revoked=true;},refresh:async()=>null},
  clearCache:async()=>{throw Error('quota')}});
 await assert.rejects(bridge.request('/user/login',{username:'a',password:'b'}),/quota/);
 assert.equal(revoked,true);
});
test('user info reads the platform session; personal documents are unavailable',async()=>{
 const {bridge}=fixture();
 const info=await bridge.request('/user/info');
 assert.equal(info.data._id,'u1');
 assert.deepEqual((await bridge.request('/user/update',{'aitabAsyncTime.baseConfig':10})).data,{});
 for(const path of ['/aitab/config','/aitab/update','/aitab/notes/sync','/aitab/notes/push']){
  await assert.rejects(bridge.request(path,{}),error=>error.code==='DDLI_FEATURE_UNAVAILABLE'&&error.status===501);
 }
 for(const method of ['component','previewDesktop','resetDesktop','history','refreshAfterHistory','restoreLocal']){
  await assert.rejects(bridge[method](),error=>error.code==='DDLI_FEATURE_UNAVAILABLE');
 }
 await assert.rejects(bridge.request('/user/phone-login',{}),/尚未开放/);
});
test('logout does not run a legacy preflight and clears only after revocation',async()=>{
 const order=[];
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'u1'}),logout:async()=>order.push('revoke')},clearCache:async()=>order.push('clear')});
 await bridge.logout();
 assert.deepEqual(order,['revoke','clear']);
 const failing=createNativeBridge({client:{refresh:async()=>({userId:'u1'}),logout:async()=>{throw Error('offline')}},clearCache:async()=>order.push('bad-clear')});
 await assert.rejects(failing.logout(),/offline/);assert.ok(!order.includes('bad-clear'));
});
test('account deletion is bound to the current identity',async()=>{
 const calls=[];
 const bridge=createNativeBridge({client:{refresh:async()=>({userId:'a'}),deleteAccount:async password=>calls.push(password)}});
 await assert.rejects(bridge.logout({deletion:{identity:'b',currentPassword:'x'}}),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 assert.deepEqual(calls,[]);
 await bridge.logout({deletion:{identity:'a',currentPassword:'x'}});assert.deepEqual(calls,['x']);
});
test('an old tab cannot revoke a different account session',async()=>{
 let revoked=0;const bridge=createNativeBridge({guard:{identity:'a',bind(){},check(){}},client:{refresh:async()=>({userId:'b'}),logout:async()=>revoked++}});
 await assert.rejects(bridge.logout(),error=>error.code==='DDLI_ACCOUNT_TRANSITION');assert.equal(revoked,0);
});
test('queued old-account work is rejected during login, and a failed login releases the queue',async()=>{
 let current={userId:'a'},release;const gate=new Promise(resolve=>{release=resolve});const users=[];
 const client={login:async name=>{users.push(name);if(name==='b')await gate;if(name==='fail')throw Error('bad password');current={userId:name};return current;},
  refresh:async()=>current};
 const bridge=createNativeBridge({client});
 await bridge.request('/user/login',{username:'a'});
 const switching=bridge.request('/user/login',{username:'b'});
 const old=assert.rejects(bridge.request('/user/info'),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 release();await switching;await old;
 await assert.rejects(bridge.request('/user/login',{username:'fail'}),/bad password/);
 const after=await bridge.request('/user/info');assert.equal(after.data._id,'b');
});
test('identity changes block user info without touching the new session',async()=>{
 let user={userId:'alice'},reloads=0;
 const {createIdentityGuard}=await import('../src/browser/identity-guard.mjs');
 const guard=createIdentityGuard({onMismatch:()=>reloads++});guard.bind(user);
 const bridge=createNativeBridge({guard,client:{refresh:async()=>user,logout:async()=>assert.fail('must not revoke')}});
 assert.equal((await bridge.request('/user/info')).data._id,'alice');
 user={userId:'bob'};
 await assert.rejects(bridge.request('/user/info'),error=>error.code==='DDLI_IDENTITY_CHANGED');
 await assert.rejects(bridge.logout(),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 assert.equal(reloads,1);
});
