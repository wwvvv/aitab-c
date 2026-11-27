import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {defaultRepoRoot, validateCloudDrafts, pathMatchesNeverCache, DISCLAIMER} from '../lib/cloud-drafts.mjs';

test('current repo drafts pass local safety checks', () => {
  const result = validateCloudDrafts(defaultRepoRoot());
  assert.equal(result.ok, true, result.issues.join('\n'));
  assert.ok(result.stats.jsonDrafts >= 8);
});

test('never-cache matcher covers API, captcha, user files and login state', () => {
  const spec = {
    prefixes: ['/dtab/', '/file/', '/api/', '/dtab/auth/'],
    exactPaths: ['/dtab/feedback/challenge', '/healthz'],
  };
  assert.equal(pathMatchesNeverCache('/dtab/auth/session', spec), true);
  assert.equal(pathMatchesNeverCache('/dtab/feedback/challenge', spec), true);
  assert.equal(pathMatchesNeverCache('/file/abc', spec), true);
  assert.equal(pathMatchesNeverCache('/api/catalog', spec), true);
  assert.equal(pathMatchesNeverCache('/healthz', spec), true);
  assert.equal(pathMatchesNeverCache('/ddli.cn/logo.svg', spec), false);
});

function seedWorkspace() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'aitab-drafts-'));
  const real = defaultRepoRoot();
  mkdirSync(path.join(root, 'tools'), {recursive: true});
  mkdirSync(path.join(root, 'source/workers'), {recursive: true});
  mkdirSync(path.join(root, 'docs/cloud-drafts'), {recursive: true});
  cpSync(path.join(real, 'docs/cloud-drafts'), path.join(root, 'docs/cloud-drafts'), {recursive: true});
  cpSync(path.join(real, 'tools/deploy-path-policy.json'), path.join(root, 'tools/deploy-path-policy.json'));
  cpSync(path.join(real, 'source/workers/wrangler.jsonc'), path.join(root, 'source/workers/wrangler.jsonc'));
  return root;
}

test('validator rejects cacheable API paths, CORS *, trusted X-Forwarded-* and subdomain 301', () => {
  const root = seedWorkspace();
  try {
    const routePath = path.join(root, 'docs/cloud-drafts/route-policy.draft.json');
    const route = JSON.parse(readFileSync(routePath, 'utf8'));
    route.rules.find((rule) => rule.id === 'business-private').cache = 'public-immutable-long';
    writeFileSync(routePath, JSON.stringify(route));

    const esaPath = path.join(root, 'docs/cloud-drafts/esa.draft.json');
    const esa = JSON.parse(readFileSync(esaPath, 'utf8'));
    esa.trustClientForwardedHeaders = true;
    esa.cors.allowOrigin = ['*'];
    writeFileSync(esaPath, JSON.stringify(esa));

    const redirectPath = path.join(root, 'docs/cloud-drafts/legacy-redirect.draft.json');
    const redirect = JSON.parse(readFileSync(redirectPath, 'utf8'));
    redirect.match.matchSubdomains = true;
    redirect.match.excludedHosts = [];
    writeFileSync(redirectPath, JSON.stringify(redirect));

    const result = validateCloudDrafts(root);
    assert.equal(result.ok, false);
    const text = result.issues.join('\n');
    assert.match(text, /不可缓存路径|business-private/);
    assert.match(text, /CORS \*/);
    assert.match(text, /X-Forwarded/);
    assert.match(text, /子域|未排除/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('disclaimer constant stays in Chinese and marks drafts as not API requests', () => {
  assert.equal(DISCLAIMER, '草案，不是云 API 请求');
});
