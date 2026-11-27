import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';

test('login clears the local cache and never reads or uploads old sync documents',async()=>{
 const calls=[];const user={userId:'a',username:'a'};
 const client={login:async()=>{calls.push('login');return user;},refresh:async()=>user,
  sync:async()=>assert.fail('old sync must not run'),notes:async()=>assert.fail('old notes must not run'),
  logout:async()=>calls.push('logout')};
 const bridge=createNativeBridge({client,clearCache:async()=>calls.push('clear'),rememberUser:()=>calls.push('remember')});
 await bridge.request('/user/login',{username:'a',password:'synthetic'});
 assert.deepEqual(calls,['login','clear','remember']);
});

test('a failed cache clear does not leave the new session or report success',async()=>{
 let revoked=false,remembered=false;
 const bridge=createNativeBridge({client:{login:async()=>({userId:'a'}),logout:async()=>{revoked=true;},refresh:async()=>null},
  clearCache:async()=>{throw Error('quota')},rememberUser:()=>{remembered=true;}});
 await assert.rejects(bridge.request('/user/login',{username:'a',password:'b'}),/quota/);
 assert.equal(revoked,true);assert.equal(remembered,false);
});

test('switching accounts clears each time and queued old work cannot pass',async()=>{
 let current={userId:'a'},release;const gate=new Promise(resolve=>{release=resolve}),clears=[],order=[];
 const client={login:async name=>{order.push(name);if(name==='b')await gate;current={userId:name};return current;},refresh:async()=>current,logout:async()=>{}};
 const bridge=createNativeBridge({client,clearCache:async()=>clears.push(current.userId),rememberUser:()=>{}});
 await bridge.request('/user/login',{username:'a',password:'x'});
 const switching=bridge.request('/user/login',{username:'b',password:'x'});
 await assert.rejects(bridge.request('/user/info'),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 release();await switching;
 assert.deepEqual(clears,['a','b']);
});
