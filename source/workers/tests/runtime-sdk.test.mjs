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
  const context = vm.createContext({window, parent, crypto: {randomUUID: (() => { let id = 0; return () => `request-${++id}`; })()}, setTimeout, clearTimeout});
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

  runtime.dispatch('message', {source: {}, origin: host, data: {aitab: 1, method: 'aitab.init', args: initArgs}});
  runtime.dispatch('message', {source: runtime.parent, origin: 'https://web.aitab.test.evil', data: {aitab: 1, method: 'aitab.init', args: initArgs}});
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
