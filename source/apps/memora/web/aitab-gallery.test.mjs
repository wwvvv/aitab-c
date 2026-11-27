import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptGalleryPhotos, createGalleryApi } from './app/utils/aitab-gallery.mjs';

const response = (data, status = 200) => ({ status, ok: status === 200, json: async () => ({ code: status, data }) });

test('gallery requests verify identity before and after, and send CSRF only on writes', async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === '/dtab/auth/session') return response({ user: { userId: 'owner-a' }, csrfToken: 'csrf-a' });
    return response({ id: 'album' });
  };
  try {
    const api = createGalleryApi(() => assert.fail('unexpected identity change'));
    assert.deepEqual(await api.createAlbum('name'), { id: 'album' });
    assert.deepEqual(calls.map(c => c.url), ['/dtab/auth/session', '/dtab/gallery/albums', '/dtab/auth/session']);
    assert.equal(calls[1].options.headers['X-Dtab-CSRF'], 'csrf-a');
    assert.equal(calls[1].options.credentials, 'same-origin');
    assert.equal(calls[1].options.cache, 'no-store');
    api.dispose();
  } finally { globalThis.fetch = original; }
});

test('account switch after response discards data and permanently aborts adapter', async () => {
  const original = globalThis.fetch;
  let sessions = 0, invalidations = 0, signal;
  globalThis.fetch = async (url, options) => {
    signal = options.signal;
    if (url === '/dtab/auth/session') return response({ user: { userId: ++sessions === 1 ? 'owner-a' : 'owner-b' }, csrfToken: 'csrf' });
    return response({ items: [{ id: 'private' }] });
  };
  try {
    const api = createGalleryApi(() => invalidations++);
    await assert.rejects(api.albums(), { code: 'GALLERY_IDENTITY_CHANGED' });
    assert.equal(invalidations, 1);
    assert.equal(signal.aborted, true);
    await assert.rejects(api.session(), { code: 'GALLERY_IDENTITY_CHANGED' });
  } finally { globalThis.fetch = original; }
});

test('logout clears an established identity', async () => {
  const original = globalThis.fetch;
  let sessions = 0, invalidations = 0;
  globalThis.fetch = async () => ++sessions === 1
    ? response({ user: { userId: 'owner-a' }, csrfToken: 'csrf' })
    : response(null, 401);
  try {
    const api = createGalleryApi(() => invalidations++);
    await api.session();
    await assert.rejects(api.session(), { code: 'GALLERY_IDENTITY_CHANGED' });
    assert.equal(invalidations, 1);
  } finally { globalThis.fetch = original; }
});

test('disposing aborts an in-flight session and rejects its late response', async () => {
  const original = globalThis.fetch;
  let resolveSession, signal, galleryRequests = 0;
  globalThis.fetch = (url, options) => {
    signal = options.signal;
    if (url !== '/dtab/auth/session') galleryRequests++;
    return new Promise(resolve => { resolveSession = resolve; });
  };
  try {
    const api = createGalleryApi(() => assert.fail('dispose is not an identity change'));
    const pending = api.config();
    api.dispose();
    assert.equal(signal.aborted, true);
    resolveSession(response({ user: { userId: 'owner-a' }, csrfToken: 'csrf' }));
    await assert.rejects(pending, { code: 'GALLERY_IDENTITY_CHANGED' });
    assert.equal(galleryRequests, 0);
  } finally { globalThis.fetch = original; }
});

test('disposing rejects a late gallery response even if fetch ignores abort', async () => {
  const original = globalThis.fetch;
  let resolveGallery, signal;
  globalThis.fetch = (url, options) => {
    signal = options.signal;
    if (url === '/dtab/auth/session') return Promise.resolve(response({ user: { userId: 'owner-a' }, csrfToken: 'csrf' }));
    return new Promise(resolve => { resolveGallery = resolve; });
  };
  try {
    const api = createGalleryApi(() => assert.fail('dispose is not an identity change'));
    const pending = api.albums();
    await new Promise(resolve => setImmediate(resolve));
    api.dispose();
    assert.equal(signal.aborted, true);
    resolveGallery(response({ items: [{ id: 'private' }] }));
    await assert.rejects(pending, { code: 'GALLERY_IDENTITY_CHANGED' });
  } finally { globalThis.fetch = original; }
});

test('gallery adaptation preserves server order, dimensions and excludes broken records from viewer', () => {
  const items = [
    { id: 'b', state: 'ready', name: 'B', width: 1200, height: 800, url: '/b', size: 123, createdAt: 1700000000000 },
    { id: 'broken', state: 'error', name: 'Broken' },
    { id: 'a', state: 'ready', name: 'A', width: 0, height: 0, url: '/a' },
  ];
  const adapted = adaptGalleryPhotos(items);
  assert.deepEqual(adapted.map(photo => photo.id), ['b', 'a']);
  assert.equal(adapted[0].aspectRatio, 1.5);
  assert.equal(adapted[1].aspectRatio, undefined);
  assert.equal(adapted[0].originalUrl, '/b');
  assert.equal(adapted[0].dateTaken, undefined);
  assert.equal(adapted[0].lastModified, undefined);
  assert.equal(items.length, 3);
});
