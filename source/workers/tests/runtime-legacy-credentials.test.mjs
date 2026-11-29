// S4-e runtime boundary: legacy desktop and D1-backed APIs are retired.
// The old API prefixes hard-fail; PostgreSQL APIs and public reads remain.
// Tests exercise the runtime with a static-assets stub and prove there is no
// D1 access for the retired endpoints.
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

// Retired routes must not touch a database; this stub fails if they do.
function stubDatabase() {
  return {prepare() { throw Error('unexpected database access'); }};
}

function environment() {
  const env = {
    APP_ORIGIN: ORIGIN,
    CSRF_SECRET: SECRET,
    DB: stubDatabase(),
    PRIVATE_FILES: {},
    ASSETS: {
      async fetch() {
        return new Response('<html>ok</html>', {
          status: 200,
          headers: {'Content-Type': 'text/html; charset=utf-8'},
        });
      },
    },
  };
  return {env};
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
test('old API routes hard 404 for all methods and never query D1', async () => {
  const {env} = environment();
  for (const prefix of ['/dtab', '/ddli-ai/v1']) {
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      const response = await handleRequest(request(`${prefix}/anything`, {method, cookie: legacyCookie}), env, {});
      assert.equal(response.status, 404, `${method} ${prefix}`);
    }
  }
});
test('obsolete admin prefix redirects its bare alias and serves canonical index only', async () => {
  const {env} = environment();
  for (const prefix of ['/admin']) {
    const bare = await handleRequest(request(prefix), env, {});
    assert.equal(bare.status, 308, prefix);
    assert.match(bare.headers.get('Location'), new RegExp(`${prefix}/$`));
    const canonical = await handleRequest(request(`${prefix}/`), env, {});
    assert.equal(canonical.status, 200, prefix);
    const index = await handleRequest(request(`${prefix}/index.html`), env, {});
    assert.equal(index.status, 200, prefix);
    for (const path of [`${prefix}/assets/app.js`, `${prefix}/nested/index.html`]) {
      const response = await handleRequest(request(path), env, {});
      assert.equal(response.status, 404, path);
    }
  }
});

test('embedded apps revalidate documents against the network and stream exact static paths', async () => {
  const {env} = environment();
  const types = new Map([
    ['/lightread/assets/reader.js','text/javascript'], ['/lightread/assets/reader.css','text/css'],
    ['/lightread/assets/reader.wasm','application/wasm'], ['/lightread/assets/ui.woff2','font/woff2'],
    ['/lightread/manifest.webmanifest','application/manifest+json'], ['/memora/_nuxt/gallery.js','text/javascript'],
    ['/memora/favicon.svg','image/svg+xml'],
  ]);
  env.ASSETS.fetch = async req => {
    const file = new URL(req.url).pathname;
    if (file.endsWith('/index.html')) {
      assert.equal(req.headers.has('If-None-Match'), false);
      assert.equal(req.headers.has('If-Modified-Since'), false);
      return new Response('document', {headers:{ETag:'old','Last-Modified':'yesterday'}});
    }
    return types.has(file) ? new Response('asset',{headers:{'Content-Type':types.get(file)}}) : new Response(null,{status:404});
  };
  for (const prefix of ['/lightread','/memora']) {
    const redirect = await handleRequest(request(prefix+'?desktop=1'),env,{});
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.get('location'),ORIGIN+prefix+'/?desktop=1');
    for (const name of ['/','/index.html']) {
      const response = await handleRequest(request(prefix+name,{headers:{'If-None-Match':'old','If-Modified-Since':'yesterday'}}),env,{});
      assert.equal(response.status,200);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      assert.equal(response.headers.has('etag'),false);
      assert.equal(response.headers.has('last-modified'),false);
    }
  }
  for (const [path, type] of types) {
    const response = await handleRequest(request(path),env,{});
    assert.equal(response.headers.get('content-type'),type);
  }
  for (const path of ['/lightread/assets/missing.js','/memora/_nuxt/missing.css','/memora/dashboard/index.html']) {
    const response = await handleRequest(request(path),env,{});
    assert.equal(response.status,404);
  }
  for (const path of ['/api/v1/auth/session','/api/v1/files','/api/v1/files/missing/content']) {
    const response = await handleRequest(request(path),env,{});
    assert.equal(response.status,401);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
  }
});
test('worker snapshot JSON is available only through internal asset bindings',async()=>{
 const {env}=environment();
 for(const path of ['/public-catalog.json','/default-desktop.json','/large-assets.json','/icon-map.json','/__worker/public-catalog.json','/%5F%5Fworker/public-catalog.json']){
  const response=await handleRequest(request(path),env,{});
  assert.equal(response.status,404,path);
 }
});

test('creator routes serve private HTML and only complete fingerprints are immutable', async () => {
  const {env} = environment();
  for (const route of ['index.html','preview/ticket','apps/example.counter/upload','apps/example.counter/releases/rel-example.counter-1.0.3-stable','home','agreement']) {
    env.ASSETS.fetch = async req => {
      assert.equal(new URL(req.url).pathname, '/creator/index.html');
      return new Response('Creator', {headers:{ETag:'old'}});
    };
    const response = await handleRequest(request('/creator/' + route), env, {});
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('etag'), null);
  }
  env.ASSETS.fetch = async () => new Response('asset');
  for (const [file, expected] of [
    [`sha256-${'a'.repeat(64)}.js`, 'public, max-age=31536000, immutable'],
    ['vben~bootstrap-Ab0123_x.js', 'no-cache'], ['plain.css', 'no-cache'],
    [`sha256-${'a'.repeat(63)}.css`, 'no-cache'],
  ]) {
    const response = await handleRequest(request('/creator/assets/' + file), env, {});
    assert.equal(response.headers.get('cache-control'), expected, file);
  }
});


