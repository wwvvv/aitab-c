import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGalleryApi } from './app/utils/aitab-gallery.mjs';

const response = (data, status = 200) => Response.json({ data }, { status });
const session = id => response({ user: { id }, csrfToken: `csrf-${id}` });
const projectId = '9b88ba9e-db7f-4dd8-8a87-68e1883e06d7';
const anotherProject = '16d21f8b-a537-4ca6-8eca-5e00d225394a';
const item = (fileId, options = {}) => ({ fileId, ownerId: 'owner-a', appId: 'memora', projectId,
  status: 'ready', liveReferences: 1, size: 12, contentType: 'image/jpeg', createdAt: '2026-11-29T11:20:00Z', ...options });
const reference = (purpose, options = {}) => ({ appId: 'memora', projectId, purpose, removedAt: null, ...options });

test('gallery uses scoped references to distinguish JPEG files and skips incomplete or unrelated pairs', async () => {
  const calls = [];
  const api = createGalleryApi(() => assert.fail('unexpected identity change'), { fetchImpl: async (url, options) => {
    calls.push(url);
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers['X-CSRF-Token'], undefined);
    if (url.endsWith('/auth/session')) return session('owner-a');
    if (url === '/api/v1/files?appId=memora') return response({ items: [item('thumb'), item('original'),
      item('unpaired', { projectId: anotherProject }), item('wrong-owner', { ownerId: 'owner-b', projectId: anotherProject }),
      item('wrong-app', { appId: 'other' }), item('without-reference', { liveReferences: 0 })] });
    if (url.endsWith('/thumb/references')) return response({ items: [reference('cover'), reference('asset', { removedAt: '2026-11-29' })] });
    if (url.endsWith('/original/references')) return response({ items: [reference('asset'), reference('cover', { projectId: anotherProject })] });
    assert.fail(`unexpected API route ${url}`);
  } });
  assert.deepEqual(await api.photos(), [{ id: projectId, title: '照片', originalUrl: '/api/v1/files/original/content',
    thumbnailUrl: '/api/v1/files/thumb/content', fileSize: 12, lastModified: '2026-11-29T11:20:00Z' }]);
  assert.equal(calls.filter(path => path.endsWith('/auth/session')).length, 2);
});

test('gallery limits candidates to 200 files and ignores a pair split by the limit', async () => {
  const api = createGalleryApi(() => {}, { fetchImpl: async url => {
    if (url.endsWith('/auth/session')) return session('owner-a');
    assert.equal(url, '/api/v1/files?appId=memora');
    return response({ items: [item('original'), ...Array.from({ length: 199 }, () => item('outside', { appId: 'other' })), item('late-thumb')] });
  } });
  assert.deepEqual(await api.photos(), []);
});

test('gallery registers two files in one project and links original and cover with CSRF', async () => {
  const uploads = [], writes = [];
  const api = createGalleryApi(() => assert.fail('unexpected identity change'), {
    uploadPlatformFile: async options => { uploads.push(options); return { fileId: uploads.length === 1 ? 'original' : 'thumb' }; },
    fetchImpl: async (url, options) => {
      if (url.endsWith('/auth/session')) return session('owner-a');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers['X-CSRF-Token'], 'csrf-owner-a');
      writes.push([url, JSON.parse(options.body)]);
      return response({ referenceId: 'reference' }, 201);
    },
  });
  const file = new File(['original'], 'photo.png', { type: 'image/png' });
  const thumb = new Blob(['thumbnail'], { type: 'image/jpeg' });
  await api.upload(file, thumb);
  assert.ok(uploads[0].projectId);
  assert.equal(uploads[0].projectId, uploads[1].projectId);
  assert.equal(uploads[0].file, file);
  assert.equal(uploads[1].file, thumb);
  assert.deepEqual(writes, [
    ['/api/v1/files/original/references', { appId: 'memora', projectId: uploads[0].projectId, purpose: 'asset' }],
    ['/api/v1/files/thumb/references', { appId: 'memora', projectId: uploads[0].projectId, purpose: 'cover' }],
  ]);
});

test('gallery removes the original reference if thumbnail linking fails', async () => {
  const writes = [];
  let files = 0;
  const api = createGalleryApi(() => {}, {
    uploadPlatformFile: async () => ({ fileId: ++files === 1 ? 'original' : 'thumb' }),
    fetchImpl: async (url, options) => {
      if (url.endsWith('/auth/session')) return session('owner-a');
      writes.push([options.method, url]);
      if (url.endsWith('/thumb/references')) return Response.json({ error: { message: 'reference failed' } }, { status: 503 });
      return response({ referenceId: 'original-ref' });
    },
  });
  const photo = new Blob(['image'], { type: 'image/jpeg' });
  await assert.rejects(api.upload(photo, photo), /reference failed/);
  assert.deepEqual(writes.at(-1), ['DELETE', '/api/v1/files/references/original-ref']);
});

test('account switch after a list response discards results and aborts the adapter', async () => {
  let sessions = 0, invalidations = 0, signal;
  const api = createGalleryApi(() => invalidations++, { fetchImpl: async (url, options) => {
    signal = options.signal;
    if (url.endsWith('/auth/session')) return session(++sessions === 1 ? 'owner-a' : 'owner-b');
    return response({ items: [] });
  } });
  await assert.rejects(api.photos(), { code: 'GALLERY_IDENTITY_CHANGED' });
  await assert.rejects(api.session(), { code: 'GALLERY_IDENTITY_CHANGED' });
  assert.equal(signal.aborted, true);
  assert.equal(invalidations, 1);
});

test('logout clears an established gallery identity', async () => {
  let sessions = 0, invalidations = 0;
  const api = createGalleryApi(() => invalidations++, { fetchImpl: async () => ++sessions === 1 ? session('owner-a') : response(null, 401) });
  await api.session();
  await assert.rejects(api.session(), { code: 'GALLERY_IDENTITY_CHANGED' });
  assert.equal(invalidations, 1);
});

test('disposing discards a late file response even if fetch ignores abort', async () => {
  let signal, started, resolveList;
  const listing = new Promise(resolve => { started = resolve; });
  const api = createGalleryApi(() => assert.fail('dispose is not an identity change'), { fetchImpl: async (url, options) => {
    if (url.endsWith('/auth/session')) return session('owner-a');
    signal = options.signal;
    return new Promise(resolve => { resolveList = resolve; started(); });
  } });
  const photos = api.photos();
  await listing;
  api.dispose();
  resolveList(response({ items: [] }));
  await assert.rejects(photos, { code: 'GALLERY_IDENTITY_CHANGED' });
  assert.equal(signal.aborted, true);
});
