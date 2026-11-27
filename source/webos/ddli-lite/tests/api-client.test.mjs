import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiClient, getPublicApi} from '../src/browser/api-client.mjs';

test('getPublicApi reads the same-origin catalog anonymously without caching or redirects', async () => {
  const calls = [];
  const client = createApiClient({fetchImpl: async (path, options) => {
    calls.push({path, ...options});
    return Response.json({data: {items: [], total: 0, page: 2, pageSize: 24}, requestId: 'r1'});
  }});
  const data = await client.getPublicApi('/catalog/apps?page=2&pageSize=24');
  assert.deepEqual(data, {items: [], total: 0, page: 2, pageSize: 24});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/v1/catalog/apps?page=2&pageSize=24');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].credentials, 'omit');
  assert.equal(calls[0].cache, 'no-store');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].headers.Accept, 'application/json');
  assert.equal(calls[0].headers['X-Dtab-CSRF'], undefined);
  assert.equal(calls[0].body, undefined);
});

test('getPublicApi throws the platform error envelope with its status', async () => {
  const client = createApiClient({fetchImpl: async () => Response.json({
    error: {code: 'APP_SUSPENDED', message: '应用已暂停', retryable: false}, requestId: 'r2',
  }, {status: 403})});
  await assert.rejects(client.getPublicApi('/catalog/apps/app-1'), error =>
    error.status === 403 && error.message === '应用已暂停' && error.data.code === 'APP_SUSPENDED');
});

test('the module export resolves fetch per call and keeps the anonymous public contract', async () => {
  const original = globalThis.fetch;
  let call;
  try {
    globalThis.fetch = async (path, options) => {
      call = {path, options};
      return Response.json({data: {items: []}});
    };
    assert.deepEqual(await getPublicApi('catalog/apps'), {items: []});
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(call.path, '/api/v1/catalog/apps');
  assert.equal(call.options.credentials, 'omit');
  assert.equal(call.options.cache, 'no-store');
  assert.equal(call.options.redirect, 'error');
});

test('shared transport forwards method, headers and body through both generation checkpoints', async () => {
  const calls = [], order = [];
  const client = createApiClient({fetchImpl: async (path, options) => {
    calls.push({path, ...options});
    order.push('fetch');
    return Response.json({code: 200, data: {revision: 2}});
  }});
  const result = await client.request('/dtab/desktop', {
    method: 'PUT',
    headers: {Accept: 'application/json', 'X-Dtab-CSRF': 'csrf'},
    body: '{"expectedRevision":1}',
    afterFetch: () => order.push('afterFetch'),
    afterParse: () => order.push('afterParse'),
  });
  assert.equal(result.response.status, 200);
  assert.deepEqual(result.payload, {code: 200, data: {revision: 2}});
  assert.deepEqual(order, ['fetch', 'afterFetch', 'afterParse']);
  assert.equal(calls[0].path, '/dtab/desktop');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].headers['X-Dtab-CSRF'], 'csrf');
  assert.equal(calls[0].body, '{"expectedRevision":1}');
  assert.equal(calls[0].credentials, 'same-origin');
  assert.equal(calls[0].cache, 'no-store');
  assert.equal(calls[0].redirect, 'error');
});

test('a generation checkpoint aborts the transport before the payload is read', async () => {
  let parsed = 0;
  const client = createApiClient({fetchImpl: async () => ({
    ok: true,
    status: 200,
    json: async () => { parsed++; return {code: 200, data: {}}; },
  })});
  await assert.rejects(client.request('/dtab/desktop', {
    afterFetch() { throw Error('Session changed during request'); },
  }), /Session changed during request/);
  assert.equal(parsed, 0);
});
