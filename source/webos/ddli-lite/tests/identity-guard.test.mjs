import test from 'node:test';import assert from 'node:assert/strict';
import {createIdentityGuard,watchIdentity} from '../src/browser/identity-guard.mjs';
import {createNativeBridge} from '../src/browser/native-bridge.mjs';
test('old tab rejects a changed account before exposing user info or revoking the new session',async()=>{
 let user={userId:'alice'},revokes=0,clears=0,reloads=0;
 const guard=createIdentityGuard({onMismatch:()=>reloads++});guard.bind(user);
 const bridge=createNativeBridge({client:{refresh:async()=>user,logout:async()=>{revokes++;}},guard,clearCache:async()=>clears++});
 assert.equal((await bridge.request('/user/info')).data._id,'alice');
 user={userId:'bob'};
 await assert.rejects(bridge.request('/user/info'),error=>error.code==='DDLI_IDENTITY_CHANGED');
 await assert.rejects(bridge.logout(),error=>error.code==='DDLI_ACCOUNT_TRANSITION');
 assert.equal(revokes,0);assert.equal(clears,0);assert.equal(reloads,1);
});
function events(){const map=new Map();return {map,addEventListener:(k,f)=>map.set(k,f),removeEventListener:(k,f)=>{if(map.get(k)===f)map.delete(k)}};}
test('storage ownership change blocks old tab without deleting current account cache',()=>{
 const target=events(),doc={...events(),visibilityState:'visible'},storage={},guard=createIdentityGuard();guard.bind({userId:'alice'});let stopped=false;
 const cleanup=watchIdentity({target,doc,storage,guard,fetchImpl:async()=>{throw Error('not called')},setTimer:()=>1,clearTimer:()=>{}});
 target.map.get('storage')({storageArea:storage,key:'ddli2331-cache-owner',newValue:'bob',stopImmediatePropagation:()=>{stopped=true}});assert.equal(guard.blocked,true);assert.equal(stopped,true);cleanup();assert.equal(target.map.size,0);
});
test('focus detects revoked session; offline checks do not erase or invalidate identity',async()=>{
 const target=events(),doc={...events(),visibilityState:'visible'},guard=createIdentityGuard();guard.bind({userId:'alice'});let offline=true;
 const cleanup=watchIdentity({target,doc,storage:{},guard,setTimer:()=>1,clearTimer:()=>{},fetchImpl:async()=>{if(offline)throw Error('offline');return Response.json({error:{code:'REQUEST_REJECTED',message:'未登录',retryable:false}},{status:401});}});
 await target.map.get('focus')();assert.equal(guard.blocked,false);offline=false;await target.map.get('focus')();assert.equal(guard.blocked,true);cleanup();
});
