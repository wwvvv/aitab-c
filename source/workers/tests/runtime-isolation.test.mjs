import test from 'node:test';
import assert from 'node:assert/strict';
import {
  framePolicy,
  hostOrigin,
  needsIframeOnlyRedirect,
  originOf,
  runtimeCsp,
  runtimeHeaders,
  runtimeOrigin,
  topLevelRedirect,
  RUNTIME_SANDBOX,
  WEB_ENTRY_URL,
} from '../src/runtime/domain.mjs';

const host = 'https://web.aitab.de';
const production = {APP_ORIGIN: host, APP_RUNTIME_DOMAIN: 'https://app.aitab.de'};
const local = {
  APP_ORIGIN: 'http://127.0.0.1:18287',
  APP_RUNTIME_DOMAIN: 'http://127.0.0.1:18288',
};

test('a missing runtime domain fails closed instead of reusing the host origin', () => {
  assert.throws(() => runtimeOrigin({APP_ORIGIN: host}), (error) => (
    error.status === 500 && error.code === 'RUNTIME_ORIGIN_MISSING'
  ));
  assert.throws(() => framePolicy({APP_ORIGIN: host}), (error) => (
    error.code === 'RUNTIME_ORIGIN_MISSING'
  ));
});

test('a runtime domain equal to the host origin fails closed', () => {
  assert.throws(() => runtimeOrigin({APP_ORIGIN: host, APP_RUNTIME_DOMAIN: host}), (error) => (
    error.status === 500 && error.code === 'RUNTIME_ORIGIN_SAME_ORIGIN'
  ));
  assert.throws(() => framePolicy({APP_ORIGIN: host, APP_RUNTIME_DOMAIN: host}), (error) => (
    error.code === 'RUNTIME_ORIGIN_SAME_ORIGIN'
  ));
});

test('the runtime domain must be a bare HTTPS origin; loopback HTTP is the local exception', () => {
  assert.equal(runtimeOrigin(production), 'https://app.aitab.de');
  assert.equal(runtimeOrigin(local), 'http://127.0.0.1:18288');
  for (const value of [
    'http://app.aitab.de',
    'https://app.aitab.de/path',
    'https://app.aitab.de?x=1',
    'https://user:pass@app.aitab.de',
    'not a url',
  ]) {
    assert.throws(() => runtimeOrigin({APP_ORIGIN: host, APP_RUNTIME_DOMAIN: value}), (error) => (
      error.code === 'RUNTIME_ORIGIN_INVALID'
    ), value);
  }
});

test('a missing host origin fails closed', () => {
  assert.throws(() => hostOrigin({}), (error) => error.code === 'HOST_ORIGIN_MISSING');
  assert.throws(() => framePolicy({APP_RUNTIME_DOMAIN: 'https://app.aitab.de'}), (error) => (
    error.code === 'HOST_ORIGIN_MISSING'
  ));
});

test('the iframe policy is exactly allow-scripts with one ancestor', () => {
  assert.equal(RUNTIME_SANDBOX, 'allow-scripts');
  assert.deepEqual(framePolicy(production), {
    frameAncestors: [host],
    sandbox: 'allow-scripts',
  });
  const localPolicy = framePolicy(local);
  assert.deepEqual(localPolicy.frameAncestors, ['http://127.0.0.1:18287']);
  assert.equal(localPolicy.sandbox, 'allow-scripts');
});

test('the §8.1 CSP carries every directive and neither eval nor wasm', () => {
  const csp = runtimeCsp(production);
  for (const directive of [
    'sandbox allow-scripts',
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'self'",
    `frame-ancestors ${host}`,
  ]) {
    assert.ok(csp.split('; ').includes(directive), directive);
  }
  assert.ok(!csp.includes("'unsafe-eval'"));
  assert.ok(!csp.includes('wasm-unsafe-eval'));
  assert.ok(!csp.includes('https://app.aitab.de'));
});

test('every response shares the headers; only static files opt into ACAO *', () => {
  const normal = runtimeHeaders(production);
  assert.equal(normal['Access-Control-Allow-Origin'], undefined);
  assert.equal(normal['Referrer-Policy'], 'no-referrer');
  assert.equal(normal['Cross-Origin-Resource-Policy'], 'cross-origin');
  assert.equal(normal['X-Content-Type-Options'], 'nosniff');
  assert.equal(normal['Vary'], 'Sec-Fetch-Dest');
  assert.ok(normal['Permissions-Policy'].includes('camera=()'));
  assert.ok(normal['Permissions-Policy'].includes('fullscreen=()'));

  const staticFile = runtimeHeaders(production, {staticFile: true});
  assert.equal(staticFile['Access-Control-Allow-Origin'], '*');
  assert.equal(staticFile['Content-Security-Policy'], normal['Content-Security-Policy']);
});

test('only top-level and non-iframe embedding destinations are redirected', () => {
  const request = (destination) => new Request('https://app.aitab.de/example.app/1.0.0/', {
    headers: destination === undefined ? {} : {'Sec-Fetch-Dest': destination},
  });
  assert.equal(needsIframeOnlyRedirect(request()), true);
  for (const destination of ['document', 'frame', 'embed', 'object']) {
    assert.equal(needsIframeOnlyRedirect(request(destination)), true, destination);
  }
  for (const destination of ['iframe', 'script', 'style', 'image', 'font', 'audio', 'video', 'worker', 'empty']) {
    assert.equal(needsIframeOnlyRedirect(request(destination)), false, destination);
  }
});

test('the top-level redirect is a fixed 302 to the main site', async () => {
  assert.equal(WEB_ENTRY_URL, 'https://web.aitab.de/');
  const response = topLevelRedirect(production);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://web.aitab.de/');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('vary'), 'Sec-Fetch-Dest');
  assert.equal(response.headers.get('set-cookie'), null);
});

test('originOf keeps request values from throwing', () => {
  assert.equal(originOf('https://app.aitab.de/x'), 'https://app.aitab.de');
  assert.equal(originOf(''), '');
  assert.equal(originOf('not a url'), '');
  assert.equal(originOf(undefined), '');
});
