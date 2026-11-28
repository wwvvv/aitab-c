import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sdkScript} from '../src/runtime/sdk.mjs';

const host = 'https://web.aitab.test';
const initArgs = {
  sdkVersion: 1,
  appId: 'demo',
  version: '1.0.0',
  launchOptions: {miniToolEnv: {buildVersion: '42', windowInfo: {windowWidth: 800, windowHeight: 600}}},
  frameToken: 'opaque-frame-token',
};

function createRuntime() {
  const listeners = new Map();
  const sent = [];
  const parent = {postMessage(message, targetOrigin) { sent.push({message, targetOrigin}); }};
  const window = {
    parent,
    addEventListener(type, listener) {
      const group = listeners.get(type) || [];
      group.push(listener);
      listeners.set(type, group);
    },
  };
  const context = vm.createContext({window, parent, TextEncoder, crypto: {randomUUID: (() => { let id = 0; return () => `request-${++id}`; })()}, setTimeout, clearTimeout});
  vm.runInContext(sdkScript(host), context);
  return {
    aitab: window.aitab,
    parent,
    sent,
    dispatch(type, event) { for (const listener of listeners.get(type) || []) listener(event); },
  };
}

function reply(runtime, request, data = {}) {
  runtime.dispatch('message', {source: runtime.parent, origin: host, data: {aitab: 1, id: request.id, ok: true, data}});
}

test('classic SDK handshakes only with the exact host and parent window', async () => {
  const runtime = createRuntime();
  assert.equal(runtime.sent[0].message.method, 'aitab.hello');
  assert.equal(runtime.sent[0].targetOrigin, host);
  let ready = false;
  runtime.aitab.ready.then(() => { ready = true; });

  runtime.dispatch('message',{source:{},origin:host,data:{aitab:1,method:'aitab.init',args:initArgs}});
  runtime.dispatch('message',{source:runtime.parent,origin:'https://web.aitab.test.evil',data:{aitab:1,method:'aitab.init',args:initArgs}});
  for(const args of [{...initArgs,sdkVersion:2},{...initArgs,frameToken:''}]){
    runtime.dispatch('message',{source:runtime.parent,origin:host,data:{aitab:1,method:'aitab.init',args}});
  }
  await Promise.resolve();
  assert.equal(ready, false);
  assert.equal(runtime.aitab.launchOptions, undefined);

  runtime.dispatch('message', {source: runtime.parent, origin: host, data: {aitab: 1, method: 'aitab.init', args: initArgs}});
  const initialized = await runtime.aitab.ready;
  assert.equal(JSON.stringify(initialized), JSON.stringify(initArgs));
  assert.equal(JSON.stringify(runtime.aitab.launchOptions), JSON.stringify(initArgs.launchOptions));
  assert.equal(JSON.stringify(await runtime.aitab.miniTool.getLaunchOptions()), JSON.stringify({...initArgs.launchOptions, errMsg: 'getLaunchOptions:ok'}));
  assert.equal(JSON.stringify(await runtime.aitab.miniTool.getWindowInfo()), JSON.stringify({...initArgs.launchOptions.miniToolEnv.windowInfo, errMsg: 'getWindowInfo:ok'}));
});
test('a creator app cannot obtain a payment or checkout method from the SDK', async () => {
  const runtime = createRuntime();
  runtime.dispatch('message', {source:runtime.parent, origin:host, data:{aitab:1, method:'aitab.init', args:initArgs}});
  await runtime.aitab.ready;
  for (const api of [runtime.aitab, runtime.aitab.miniTool, runtime.aitab.AI]) {
    assert.deepEqual(Object.getOwnPropertyNames(api ?? {}).filter(name => /pay|checkout|order|reward|tipAuthor|donate/i.test(name)), []);
  }
  for(const name of 'rewardAuthor setCloseRetentionEnabled postNote saveImageToPhotosAlbum writeTempFile saveFile writeFile appendFile readFile readDir statFile unlink mkdir getFileStorageInfo interactionOpenApi getLocation vibrateShort vibrateLong startGyroscope stopGyroscope onGyroscopeChange offGyroscopeChange share setKeepScreenOn'.split(' ')){
    assert.notEqual(typeof runtime.aitab.miniTool[name],'function',name);
  }
});
test('methods fail not ready before handshake in Promise and callback forms', async () => {
  const runtime = createRuntime();
  await assert.rejects(runtime.aitab.miniTool.getStorage({key: 'x'}), error => error.errMsg === 'getStorage:fail not ready' && error.errCode === undefined);
  const callbackResult = await new Promise(resolve => {
    assert.equal(runtime.aitab.miniTool.getStorage({key: 'x', fail: resolve}), undefined);
  });
  assert.equal(callbackResult.errMsg, 'getStorage:fail not ready');
  assert.equal(callbackResult.errCode, undefined);
  assert.equal(runtime.sent.length, 1);
});

test('storage arguments are validated locally and invalid calls never post', async () => {
  const runtime = createRuntime();
  runtime.dispatch('message', {source: runtime.parent, origin: host, data: {aitab: 1, method: 'aitab.init', args: initArgs}});
  const before = runtime.sent.length;
  await assert.rejects(runtime.aitab.miniTool.getStorage({key: 3}), error => error.errCode === 10001 && error.errMsg === 'getStorage:fail invalid parameter');
  await assert.rejects(runtime.aitab.miniTool.setStorage({key: 'x', data: '{bad'}), error => error.errCode === 10001 && error.errMsg === 'setStorage:fail invalid parameter');
  assert.equal(runtime.sent.length, before);
});

test('storage calls use handshake token; host replies resolve Promise and callbacks', async () => {
  const runtime = createRuntime();
  runtime.dispatch('message', {source: runtime.parent, origin: host, data: {aitab: 1, method: 'aitab.init', args: initArgs}});
  const promise = runtime.aitab.miniTool.getStorage({key: 'saved'});
  await Promise.resolve();
  const request = runtime.sent.at(-1).message;
  assert.equal(request.method, 'getStorage');
  assert.equal(request.frameToken, initArgs.frameToken);
  reply(runtime, request, {data: '"value"'});
  assert.equal(JSON.stringify(await promise), JSON.stringify({data: '"value"', errMsg: 'getStorage:ok'}));

  const callbackResult = new Promise(resolve => {
    assert.equal(runtime.aitab.miniTool.setStorage({key: 'saved', data: '"value"', success: resolve}), undefined);
  });
  await Promise.resolve();
  const callbackRequest = runtime.sent.at(-1).message;
  reply(runtime, callbackRequest);
  assert.equal((await callbackResult).errMsg, 'setStorage:ok');
  assert.equal(runtime.aitab.miniTool.privateApi, undefined);
  assert.equal(runtime.aitab.AI.generate, undefined);
});

test('online APIs require the host offer; rejected batches never reach the host',async()=>{
 const r=createRuntime();assert.equal(r.aitab.miniTool.addCloudStorage,undefined);
 r.dispatch('message',{source:r.parent,origin:host,data:{aitab:1,method:'aitab.init',args:{...initArgs,services:true}}});
 await r.aitab.ready;const m=r.aitab.miniTool;
 await assert.rejects(m.addCloudStorage({collection:'save',items:[{content:'{}'}]}),e=>e.errCode===10001);
 await assert.rejects(m.addCloudStorage({collection:'save',items:[{content:{name:'桌'.repeat(23000)}}]}),e=>e.errCode===1003);
 const id='a'.repeat(24);await assert.rejects(m.removeCloudStorage({collection:'save',ids:[id,id]}),e=>e.errCode===10001);
 await assert.rejects(m.getRankList({period:'hour'}),e=>e.errCode===10001);
 assert.equal(r.sent.length,1);assert.equal(r.aitab.AI.createModel,undefined);
 const result=m.submitScore({score:2.5});await Promise.resolve();const req=r.sent.at(-1).message;
 assert.equal(req.method,'submitScore');assert.equal(req.args.score,2.5);assert.equal(req.args.runtimeServiceProof,undefined);
 reply(r,req,{score:8});assert.equal((await result).score,8);
});
test('cloud update/remove validate duplicate ids locally and send supported calls', async () => {
  const r=createRuntime();
  r.dispatch('message',{source:r.parent,origin:host,data:{aitab:1,method:'aitab.init',args:{...initArgs,services:true}}});
  await r.aitab.ready;
  const m=r.aitab.miniTool;
  await assert.rejects(m.updateCloudStorage({collection:'save',items:[{id:'a'.repeat(24),content:{v:1}},{id:'a'.repeat(24),content:{v:2}}]}),e=>e.errCode===10001);
  await assert.rejects(m.removeCloudStorage({collection:'save',ids:['a'.repeat(24),'a'.repeat(24)]}),e=>e.errCode===10001);
  assert.equal(r.sent.length,1);
  const result=m.removeCloudStorage({collection:'save',ids:['a'.repeat(24)]});await Promise.resolve();
  const req=r.sent.at(-1).message;assert.equal(req.method,'removeCloudStorage');
  reply(r,req,{removed:1});assert.equal((await result).removed,1);
});

test('callback APIs resolve success and complete; errors invoke fail and complete and return undefined', async () => {
  const r=createRuntime();let failed,success;
  const notReady=await new Promise(resolve=>{
    assert.equal(r.aitab.miniTool.getStorage({key:'score',fail:e=>{failed=e;},complete:resolve}),undefined);
  });
  assert.equal(notReady,failed);assert.equal(failed.errMsg,'getStorage:fail not ready');assert.equal(failed.errCode,undefined);
  r.dispatch('message',{source:r.parent,origin:host,data:{aitab:1,method:'aitab.init',args:initArgs}});
  await r.aitab.ready;
  const ready=await new Promise(resolve=>{
    assert.equal(r.aitab.miniTool.getWindowInfo({success:v=>{success=v;},complete:resolve}),undefined);
  });
  assert.equal(ready,success);assert.equal(success.errMsg,'getWindowInfo:ok');
});

test('window info exposes the documented fields and null menu buttons; future APIs stay absent', async () => {
  const r=createRuntime();
  const windowInfo={windowWidth:800,windowHeight:600,screenWidth:800,screenHeight:600,pixelRatio:2,statusBarHeight:24,safeArea:{left:0,right:800,top:24,bottom:580,width:800,height:556},menuButtons:{back:null,me:null,share:null,capsule:null}};
  r.dispatch('message',{source:r.parent,origin:host,data:{aitab:1,method:'aitab.init',args:{...initArgs,launchOptions:{miniToolEnv:{windowInfo}}}}});
  await r.aitab.ready;
  assert.deepEqual(JSON.parse(JSON.stringify(await r.aitab.miniTool.getWindowInfo())),{...windowInfo,errMsg:'getWindowInfo:ok'});
  for(const name of ['getSystemInfo','getSystemInfoSync','getDeviceInfo','getAppAuthorizeSetting'])assert.notEqual(typeof r.aitab.miniTool[name],'function');
});
