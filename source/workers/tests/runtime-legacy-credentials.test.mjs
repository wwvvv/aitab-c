// S4-b runtime boundary: the legacy desktop credential no longer authenticates.
//
// handleRequest is exercised end to end with a minimal D1-shaped stub and a
// static-assets stub. The platform API and the anonymous legacy reads must keep
// working; the old auth surface and every old protected route must not.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';

// Wrangler imports .wasm as compiled modules; Node otherwise tries to resolve
// the codec's internal WebAssembly imports as JavaScript package names.
const hook=registerHooks({load(url,context,next){
  if(!url.endsWith('.wasm'))return next(url,context);
  const bytes=readFileSync(new URL(url)).toString('base64');
  return {format:'module',shortCircuit:true,source:`export default new WebAssembly.Module(Buffer.from('${bytes}','base64'))`};
}});
let handleRequest;
try { ({handleRequest}=await import('../src/runtime.mjs')); } finally {hook.deregister();}

const ORIGIN = 'http://127.0.0.1:18287';
const SECRET = 'runtime-legacy-credential-secret-'.repeat(2);
const LEGACY_TOKEN = 't'.repeat(43);
const PLATFORM_TOKEN = 'p'.repeat(43);

// D1-shaped stub. Only the two bootstrap reads need answers: file services needs
// an asset_settings row and the public template needs site_settings. Every SQL
// statement is recorded so a test can prove no session lookup happened.
function stubDatabase(log) {
  const first = (sql) => {
    if (/FROM asset_settings/.test(sql)) {
      return {singleton: 1, enabled: 0, max_file_bytes: 1024, revision: 0};
    }
    if (/FROM site_settings/.test(sql)) return {default_desktop: null};
    return null;
  };
  return {
    prepare(sql) {
      log.push(sql);
      const statement = {
        bind() { return statement; },
        async first() { return first(sql); },
        async all() { return {results: []}; },
        async run() { return {meta: {changes: 0}, results: []}; },
      };
      return statement;
    },
    async batch(statements) {
      return statements.map(() => ({results: [], meta: {changes: 0}}));
    },
  };
}

function environment() {
  const log = [];
  const env = {
    APP_ORIGIN: ORIGIN,
    CSRF_SECRET: SECRET,
    DB: stubDatabase(log),
    PRIVATE_FILES: {},
    ASSETS: {
      async fetch(request) {
        return new Response('<html>ok</html>', {
          status: 200,
          headers: {'Content-Type': 'text/html; charset=utf-8'},
        });
      },
    },
  };
  return {env, log};
}

function request(path, {method = 'GET', cookie, body, headers = {}} = {}) {
  const merged = new Headers(headers);
  merged.set('Origin', ORIGIN);
  if (cookie) merged.set('Cookie', cookie);
  if (method !== 'GET') merged.set('X-Dtab-Client', 'newtab-v1');
  if (body !== undefined) merged.set('Content-Type', 'application/json');
  return new Request(ORIGIN + path, {
    method,
    headers: merged,
    ...(body !== undefined ? {body: JSON.stringify(body)} : {}),
  });
}

const legacyCookie = `ddli_web_token=${LEGACY_TOKEN}`;

test('the legacy auth surface is closed', async () => {
  const {env, log} = environment();
  const routes = [
    request('/dtab/auth/registration'),
    request('/dtab/auth/session', {cookie: legacyCookie}),
    request('/dtab/auth/login', {method: 'POST', cookie: legacyCookie, body: {username: 'u', password: 'password-1'}}),
    request('/dtab/auth/register', {method: 'POST', body: {username: 'u', password: 'password-1'}}),
    request('/dtab/auth/password', {method: 'POST', cookie: legacyCookie, body: {currentPassword: 'a', newPassword: 'b'}}),
    request('/dtab/auth/profile', {method: 'POST', cookie: legacyCookie, body: {nickname: 'x'}}),
    request('/dtab/auth/delete-account', {method: 'POST', cookie: legacyCookie, body: {currentPassword: 'a'}}),
    request('/dtab/auth/logout', {method: 'POST', cookie: legacyCookie}),
  ];
  for (const entry of routes) {
    const response = await handleRequest(entry, env, {});
    assert.equal(response.status, 410, entry.url);
    assert.equal(response.headers.get('Set-Cookie'), null);
    assert.equal((await response.json()).code, 410);
  }
  assert.deepEqual(log, []);
});

test('a protected legacy route does not read the old cookie', async () => {
  const {env, log} = environment();
  const notes = await handleRequest(request('/dtab/notes/sync', {
    method: 'POST', cookie: legacyCookie, body: {},
    headers: {'X-Dtab-CSRF': 'x'.repeat(43)},
  }), env, {});
  assert.equal(notes.status, 401);
  assert.equal((await notes.json()).code, 401);

  const admin = await handleRequest(request('/dtab/admin/feedback', {
    cookie: legacyCookie, headers: {'X-Dtab-Client': 'newtab-v1'},
  }), env, {});
  assert.equal(admin.status, 401);
  assert.equal(log.some((sql) => /FROM sessions/i.test(sql)), false);
});

test('anonymous public reads are preserved', async () => {
  const {env} = environment();
  const template = await handleRequest(request('/catalog/desktop-template'), env, {});
  assert.equal(template.status, 200);
  const body = await template.json();
  assert.equal(body.code, 200);
  assert.equal(typeof body.templateVersion, 'string');
  assert.equal(template.headers.get('Set-Cookie'), null);
});

test('`/` and `/dtab` expire the old cookie instead of using it', async () => {
  const {env} = environment();
  for (const path of ['/', '/dtab']) {
    const response = await handleRequest(request(path, {cookie: legacyCookie}), env, {});
    assert.equal(response.status, 200, path);
    const cookie = response.headers.get('Set-Cookie') || '';
    assert.match(cookie, /ddli_web_token=;/);
    assert.match(cookie, /Max-Age=0/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Path=\//);
  }
});

test('the platform API still resolves its own session cookie', async () => {
  const {env} = environment();
  // The retired cookie means nothing to /api/v1: the request is anonymous.
  const stale = await handleRequest(request('/api/v1/auth/session', {cookie: legacyCookie}), env, {});
  assert.equal(stale.status, 401);
  // The platform cookie is still presented to the platform identity layer, which
  // cannot reach PostgreSQL here: the answer is unavailability, not a rejection.
  const platform = await handleRequest(request('/api/v1/auth/session', {
    cookie: `aitab_session=${PLATFORM_TOKEN}`,
  }), env, {});
  assert.equal(platform.status, 503);
  assert.equal((await platform.json()).error.code, 'DB_UNAVAILABLE');
});
