import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {
  CLIENT_IP_HEADER_NAME,
  ENV_ORIGIN_HOST,
  ENV_ORIGIN_SECRET,
  FORWARD_EXACT,
  FORWARD_PREFIXES,
  MAKERS_MAX_FILE_BYTES,
  MAKERS_MAX_FILES,
  NO_STORE_CACHE_CONTROL,
  NO_STORE_VARY,
  ORIGIN_SECRET_HEADER,
  STATIC_ENTRY_PATHS,
  applyNoStoreHeaders,
  buildForwardRequestHeaders,
  extractRunWorkerFirst,
  handleOriginProxy,
  headerNameIsStripped,
  inspectMakersLimits,
  isUsableOriginHost,
  isUsableOriginSecret,
  loadPolicyFromText,
  plannedFunctionFiles,
  shouldForwardPath,
  stubSource,
  validateMakersPublicDir,
} from './test-imports.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const policy = loadPolicyFromText(readFileSync(path.join(repoRoot, 'tools/deploy-path-policy.json'), 'utf8'));
const wranglerText = readFileSync(path.join(repoRoot, 'source/workers/wrangler.jsonc'), 'utf8');
const runWorkerFirst = extractRunWorkerFirst(wranglerText);

const SAMPLE_SECRET = 'A'.repeat(32);
const SAMPLE_HOST = 'origin.example.invalid';

function coverageFromPolicy() {
  const prefixes = [];
  const exact = [];
  for (const pattern of policy.runWorkerFirst.dynamic) {
    if (pattern.endsWith('/*')) prefixes.push(pattern.slice(0, -2));
    else exact.push(pattern);
  }
  exact.push('/admin', '/admin/', '/ddli.cn/analytics/collect');
  return {prefixes: [...new Set(prefixes)].sort(), exact: [...new Set(exact)].sort()};
}

test('转发名单覆盖策略动态路径、admin 入口和 analytics collect，且不扩大到静态入口或整段 /ddli.cn/*', () => {
  const expected = coverageFromPolicy();
  assert.deepEqual([...FORWARD_PREFIXES].sort(), expected.prefixes);
  assert.deepEqual([...FORWARD_EXACT].sort(), expected.exact);
  assert.deepEqual(STATIC_ENTRY_PATHS, ['/', '/lightread', '/lightread/', '/memora', '/memora/']);

  for (const pattern of runWorkerFirst) {
    if (pattern === '/') continue;
    if (pattern === '/lightread' || pattern === '/lightread/' || pattern === '/memora' || pattern === '/memora/') continue;
    if (pattern === '/ddli.cn/*') {
      assert.equal(shouldForwardPath('/ddli.cn/analytics/collect'), true);
      assert.equal(shouldForwardPath('/ddli.cn/logo.svg'), false);
      continue;
    }
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -2);
      assert.equal(shouldForwardPath(prefix), true, pattern);
      assert.equal(shouldForwardPath(`${prefix}/x`), true, pattern);
    } else {
      assert.equal(shouldForwardPath(pattern), true, pattern);
    }
  }
  assert.equal(shouldForwardPath('/'), false);
  assert.equal(shouldForwardPath('/lightread'), false);
  assert.equal(shouldForwardPath('/memora/'), false);
  assert.equal(shouldForwardPath('/admin/settings'), false);
  assert.equal(shouldForwardPath('/unknown-api'), false);
});

test('边缘函数文件规划覆盖全部应转发前缀和精确路径', () => {
  const files = new Set(plannedFunctionFiles());
  for (const prefix of FORWARD_PREFIXES) {
    const base = prefix.slice(1);
    assert.ok(files.has(`${base}.js`), prefix);
    assert.ok(files.has(`${base}/index.js`), prefix);
    assert.ok(files.has(`${base}/[[default]].js`), prefix);
  }
  assert.ok(files.has('healthz.js'));
  assert.ok(files.has('privacy.js'));
  assert.ok(files.has('todayShici.js'));
  assert.ok(files.has('admin.js'));
  assert.ok(files.has('admin/index.js'));
  assert.ok(files.has('ddli.cn/analytics/collect.js'));
  assert.equal(files.has('index.js'), false);
  assert.equal(files.has('ddli.cn/[[default]].js'), false);
  assert.equal(files.has('lightread.js'), false);
  assert.match(stubSource('api/[[default]].js'), /from '\.\.\/_lib\/origin-proxy\.js'/);
  assert.match(stubSource('healthz.js'), /from '\.\/_lib\/origin-proxy\.js'/);
});

test('删除客户端自带的回源密钥头和可伪造转发头，再注入环境变量中的密钥', () => {
  const headers = new Headers({
    Cookie: 'sid=abc',
    'X-Aitab-Origin-Secret': 'forged-secret-value-should-not-pass',
    'X-Forwarded-For': '1.2.3.4',
    'X-Real-IP': '5.6.7.8',
    'CF-Connecting-IP': '9.9.9.9',
    'EO-Connecting-IP': '8.8.8.8',
    Forwarded: 'for=1.2.3.4',
    Origin: 'https://aitab.ddli.cn',
    'Content-Type': 'application/json',
  });
  const forwarded = buildForwardRequestHeaders(headers, SAMPLE_SECRET);
  assert.equal(forwarded[ORIGIN_SECRET_HEADER], SAMPLE_SECRET);
  assert.equal(forwarded.cookie, 'sid=abc');
  assert.equal(forwarded.origin, 'https://aitab.ddli.cn');
  assert.equal(forwarded['content-type'], 'application/json');
  assert.equal(forwarded['X-Aitab-Origin-Secret'] || forwarded['x-aitab-origin-secret'], SAMPLE_SECRET);
  assert.equal(forwarded['X-Forwarded-For'], undefined);
  assert.equal(forwarded['x-forwarded-for'], undefined);
  assert.equal(forwarded['CF-Connecting-IP'], undefined);
  assert.equal(forwarded['EO-Connecting-IP'], undefined);
  assert.equal(forwarded.Forwarded, undefined);
  assert.equal(headerNameIsStripped('X-Forwarded-Host'), true);
  assert.equal(CLIENT_IP_HEADER_NAME, 'unknown');
});

test('API、验证码和用户文件响应会被改成 private, no-store，并保留 Set-Cookie', async () => {
  const headers = new Headers({
    'Set-Cookie': 'sid=abc; Path=/; HttpOnly',
    'Cache-Control': 'public, max-age=60',
    'Content-Type': 'application/json',
  });
  applyNoStoreHeaders(headers);
  assert.equal(headers.get('Cache-Control'), NO_STORE_CACHE_CONTROL);
  assert.equal(headers.get('Vary'), NO_STORE_VARY);
  assert.equal(headers.get('Set-Cookie'), 'sid=abc; Path=/; HttpOnly');

  const calls = [];
  const response = await handleOriginProxy({
    request: new Request('https://aitab.ddli.cn/api/session', {
      method: 'POST',
      headers: {
        Cookie: 'sid=abc',
        'X-Aitab-Origin-Secret': 'forged',
        'X-Forwarded-For': '1.2.3.4',
      },
      body: '{"ok":true}',
    }),
    env: {[ENV_ORIGIN_HOST]: SAMPLE_HOST, [ENV_ORIGIN_SECRET]: SAMPLE_SECRET},
  }, async (url, init) => {
    calls.push({url, init});
    return new Response('{"ok":true}', {
      status: 200,
      headers: {
        'Set-Cookie': 'sid=xyz; Path=/; HttpOnly',
        'Cache-Control': 'public, max-age=120',
        'Content-Type': 'application/json',
      },
    });
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://${SAMPLE_HOST}/api/session`);
  assert.equal(calls[0].init.headers[ORIGIN_SECRET_HEADER], SAMPLE_SECRET);
  assert.equal(calls[0].init.headers['X-Forwarded-For'], undefined);
  assert.equal(calls[0].init.headers.cookie, 'sid=abc');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), NO_STORE_CACHE_CONTROL);
  assert.match(response.headers.get('Vary'), /Cookie/);
  assert.match(response.headers.get('Vary'), /Origin/);
  assert.equal(response.headers.get('Set-Cookie'), 'sid=xyz; Path=/; HttpOnly');
  assert.equal(await response.text(), '{"ok":true}');
});

test('验证码和用户文件路径会转发，且回源主机或密钥未配置时 fail-closed 返回 503', async () => {
  assert.equal(shouldForwardPath('/dtab/feedback/challenge'), true);
  assert.equal(shouldForwardPath('/file/user/1'), true);
  assert.equal(isUsableOriginHost('unknown'), false);
  assert.equal(isUsableOriginHost('待确认'), false);
  assert.equal(isUsableOriginHost('https://api.aitab.de'), false);
  assert.equal(isUsableOriginHost('api.aitab.de/path'), false);
  assert.equal(isUsableOriginHost(SAMPLE_HOST), true);
  assert.equal(isUsableOriginSecret('short'), false);
  assert.equal(isUsableOriginSecret(SAMPLE_SECRET), true);

  const closed = await handleOriginProxy({
    request: new Request('https://aitab.ddli.cn/file/user/1'),
    env: {[ENV_ORIGIN_HOST]: 'unknown', [ENV_ORIGIN_SECRET]: SAMPLE_SECRET},
  }, async () => {
    throw new Error('should not fetch');
  });
  assert.equal(closed.status, 503);
  assert.equal(closed.headers.get('Cache-Control'), NO_STORE_CACHE_CONTROL);
  const body = JSON.parse(await closed.text());
  assert.equal(body.code, 503);
});

test('超限检查：超过 20000 个文件会失败，超过 25MiB 的文件列出并保持走网关', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aitab-makers-'));
  try {
    const oversizedName = 'too-big.bin';
    const big = Buffer.alloc(MAKERS_MAX_FILE_BYTES + 1, 1);
    await writeFile(path.join(root, 'ok.js'), 'ok');
    await writeFile(path.join(root, oversizedName), big);
    const result = await validateMakersPublicDir(root);
    assert.equal(result.fileCount, 2);
    assert.equal(result.includedCount, 1);
    assert.equal(result.ok, true);
    assert.equal(result.oversized.length, 1);
    assert.equal(result.oversized[0].path, '/too-big.bin');
    assert.equal(result.oversized[0].delivery, 'existing-dynamic-gateway');
    assert.equal(result.maxFiles, MAKERS_MAX_FILES);
    assert.equal(result.maxFileBytes, 25 * 1024 * 1024);

    const many = inspectMakersLimits(Array.from({length: MAKERS_MAX_FILES + 1}, (_, index) => ({
      urlPath: `/f${index}.js`,
      size: 10,
    })));
    assert.equal(many.ok, false);
    assert.match(many.issues[0], /20000/);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test('仓库里的 edge-functions 与规划名单一致，且不包含密钥值', () => {
  const functionsRoot = path.join(repoRoot, 'source/makers/edge-functions');
  const planned = new Set(plannedFunctionFiles());
  const existing = new Set();
  function walk(dir, relative = '') {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const next = relative ? `${relative}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, next);
        continue;
      }
      if (next.startsWith('_lib/')) continue;
      existing.add(next);
    }
  }
  walk(functionsRoot);
  assert.deepEqual([...existing].sort(), [...planned].sort());
  const lib = readFileSync(path.join(functionsRoot, '_lib/origin-proxy.js'), 'utf8');
  assert.doesNotMatch(lib, /A{32}|BEGIN [A-Z ]*PRIVATE KEY|eyJ[A-Za-z0-9_-]{20,}\./);
});
