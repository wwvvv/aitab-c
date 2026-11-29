import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {
  applyIsBlockedReason,
  buildDeployAssets,
  buildPublishPlan,
  cacheAdvice,
  extractRunWorkerFirst,
  isContentAddressed,
  loadPolicyFromText,
  scanSensitive,
  sha256Buffer,
  validateRelease,
} from '../lib/deploy-assets.mjs';

const policy = loadPolicyFromText(await readFile(new URL('../deploy-path-policy.json', import.meta.url), 'utf8'));

function sha(text) {
  return createHash('sha256').update(text).digest('hex');
}

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'aitab-deploy-'));
}

function wranglerWith(patterns) {
  return `{
  "name": "fixture",
  "run_worker_first": ${JSON.stringify(patterns, null, 2)}
}`;
}

function allPatterns() {
  return [
    ...policy.runWorkerFirst.entry,
    ...policy.runWorkerFirst.dynamic,
    ...policy.runWorkerFirst.workerServedStatic,
  ];
}

async function writeTree(root, files) {
  for (const [relative, contents] of Object.entries(files)) {
    const full = path.join(root, relative);
    await mkdir(path.dirname(full), {recursive: true});
    await writeFile(full, contents);
  }
}

async function makeRelease(files, extraManifest = {}) {
  const releaseDir = await tempDir();
  const webPublic = path.join(releaseDir, 'web-public');
  const sitePublic = path.join(releaseDir, 'site-public');
  await mkdir(webPublic, {recursive: true});
  await mkdir(sitePublic, {recursive: true});
  const manifestFiles = [];
  for (const [urlPath, contents] of Object.entries(files)) {
    const full = path.join(webPublic, urlPath.slice(1));
    await mkdir(path.dirname(full), {recursive: true});
    const bytes = Buffer.from(contents);
    await writeFile(full, bytes);
    manifestFiles.push({
      path: urlPath,
      size: bytes.length,
      mime: 'application/octet-stream',
      sha256: sha256Buffer(bytes),
      cacheControl: 'no-cache',
      cacheClass: 'mutable-public',
    });
  }
  const manifest = {
    kind: 'aitab-deploy-manifest',
    schemaVersion: 1,
    releaseId: 'fixture',
    files: manifestFiles,
    sitePublic: {placeholderUntil: 'P3', files: []},
    largeAssets: {},
    ...extraManifest,
  };
  await writeFile(path.join(releaseDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return {releaseDir, manifest};
}

test('only full SHA-256 fingerprints on cacheable static assets are immutable', () => {
  const hash = sha('hello-css');
  for (const extension of ['js', 'css', 'svg', 'png', 'woff2']) {
    const fileName = `vendor.${hash}.${extension}`;
    const advice = cacheAdvice({urlPath: `/assets/${fileName}`, fileName, sha256: hash, policy});
    assert.equal(advice.cacheClass, 'content-addressed', extension);
    assert.equal(advice.cacheControl, 'public, max-age=31536000, immutable', extension);
  }
  assert.equal(isContentAddressed(`${hash}.js`, hash), true);
  assert.equal(isContentAddressed(`app.${hash.slice(0, 16)}.js`, hash), false);
  assert.equal(isContentAddressed(`app-${hash}extra.js`, hash), false);
  for (const fileName of [`app.${hash.slice(0, 16)}.js`, 'report.json', `${hash}.wasm`]) {
    const advice = cacheAdvice({urlPath: `/assets/${fileName}`, fileName, sha256: hash, policy});
    assert.equal(advice.cacheClass, 'mutable-public', fileName);
    assert.equal(advice.cacheControl, 'no-cache', fileName);
  }
  const html = cacheAdvice({urlPath: '/newtab.html', fileName: 'newtab.html', sha256: sha('<html>'), policy});
  assert.equal(html.cacheClass, 'html');
  assert.equal(html.cacheControl, 'no-cache');
});

test('run_worker_first is extracted without needing the rest of wrangler', () => {
  const patterns = extractRunWorkerFirst(wranglerWith(['/healthz', '/dtab/*', '/ddli.cn/*']));
  assert.deepEqual(patterns, ['/healthz', '/dtab/*', '/ddli.cn/*']);
});

test('a clean public package with a complete manifest passes', async () => {
  const html = '<!doctype html><link rel="stylesheet" href="/css/app.css"><script src="/js/app.js"></script>';
  const {releaseDir} = await makeRelease({
    '/newtab.html': html,
    '/css/app.css': 'body{background:url(/img/logo.png)}',
    '/js/app.js': 'console.log("ok")',
    '/img/logo.png': 'png',
  });
  const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(result.ok, true, JSON.stringify(result.issues, null, 2));
  await rm(releaseDir, {recursive: true, force: true});
});

test('missing manifest or missing sha256 is rejected', async () => {
  const releaseDir = await tempDir();
  await mkdir(path.join(releaseDir, 'web-public'), {recursive: true});
  await mkdir(path.join(releaseDir, 'site-public'), {recursive: true});
  const missing = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(missing.ok, false);
  assert.ok(missing.issues.some((item) => item.code === 'missing-manifest'));

  const {releaseDir: hashed, manifest} = await makeRelease({'/ok.txt': 'ok'});
  delete manifest.files[0].sha256;
  await writeFile(path.join(hashed, 'manifest.json'), JSON.stringify(manifest));
  const noHash = await validateRelease({releaseDir: hashed, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(noHash.ok, false);
  assert.ok(noHash.issues.some((item) => item.code === 'missing-hash'));
  await rm(releaseDir, {recursive: true, force: true});
  await rm(hashed, {recursive: true, force: true});
});

test('files not listed in the review manifest are rejected', async () => {
  const {releaseDir} = await makeRelease({'/index.html': '<!doctype html>'});
  await writeFile(path.join(releaseDir, 'web-public', 'extra.js'), 'alert(1)');
  const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(result.ok, false);
  assert.ok(result.issues.some((item) => item.code === 'unreviewed-file' && item.path === '/extra.js'));
  await rm(releaseDir, {recursive: true, force: true});
});

test('plants a .env, wrangler config, source map and account_id pattern and all are blocked', async () => {
  const cases = [
    {'/.env': 'SECRET=1'},
    {'/wrangler.jsonc': '{"account_id":"0123456789abcdef0123456789abcdef","name":"x"}'},
    {'/js/app.js.map': '{"version":3,"file":"app.js"}'},
    {'/config.json': '{"account_id":"abcdefabcdefabcdefabcdefabcdefab"}'},
    {'/backup.sql': 'CREATE TABLE users(id int);'},
  ];
  for (const files of cases) {
    const {releaseDir} = await makeRelease(files);
    const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
    assert.equal(result.ok, false, 'should reject ' + Object.keys(files)[0]);
    assert.ok(result.issues.some((item) => item.code === 'sensitive-file'), JSON.stringify(result.issues));
    await rm(releaseDir, {recursive: true, force: true});
  }
  const envScan = scanSensitive('/.env', '.env', Buffer.from('A=B'));
  assert.equal(envScan.sensitive, true);
});

test('static files on API or run_worker_first dynamic paths are rejected', async () => {
  for (const urlPath of ['/dtab/auth/login.json', '/api/bing/index.json', '/aitab/defaultNavConfig', '/privacy', '/healthz']) {
    const {releaseDir} = await makeRelease({[urlPath]: '{}'});
    const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
    assert.equal(result.ok, false, urlPath);
    assert.ok(result.issues.some((item) => item.code === 'dynamic-overlap'), urlPath + ' ' + JSON.stringify(result.issues));
    await rm(releaseDir, {recursive: true, force: true});
  }
});

test('missing local HTML/CSS references fail; worker-served static under /ddli.cn is allowed', async () => {
  const {releaseDir: broken} = await makeRelease({
    '/index.html': '<script src="/js/missing.js"></script>',
  });
  const bad = await validateRelease({releaseDir: broken, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some((item) => item.code === 'missing-reference' && item.ref === '/js/missing.js'));
  await rm(broken, {recursive: true, force: true});

  const {releaseDir: ok} = await makeRelease({
    '/ddli.cn/bundled-default-desktop.json': '{"code":200}',
  });
  const good = await validateRelease({releaseDir: ok, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(good.ok, true, JSON.stringify(good.issues));
  await rm(ok, {recursive: true, force: true});
});

test('JavaScript static and dynamic module dependencies are included in reference checks', async () => {
  const {releaseDir} = await makeRelease({
    '/js/main.js': `import './static.js'; export {value} from './re-export.js'; const lazy = import('./lazy.js');`,
    '/js/static.js': 'export const value = 1;',
    '/js/re-export.js': 'export const value = 2;',
    '/js/lazy.js': 'export default 3;',
  });
  const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  await rm(releaseDir, {recursive: true, force: true});
});

test('build copies public assets, skips metadata, keeps large files off the package, and records gateway delivery', async () => {
  const root = await tempDir();
  const workers = path.join(root, 'artifacts/workers');
  const wasmHash = sha('huge');
  await writeTree(workers, {
    'build.json': JSON.stringify({product: 'AiTab', version: '0.0-test', builtAt: '2026-11-20T00:00:00.000Z'}),
    'public/newtab.html': '<!doctype html><title>ok</title>',
    'public/_headers': '/*\n  X-Content-Type-Options: nosniff\n',
    'large-assets.json': JSON.stringify({
      '/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm': {
        key: 'runtime/' + wasmHash + '.wasm',
        file: 'r2-static/runtime/' + wasmHash + '.wasm',
        size: 99,
        sha256: wasmHash,
        type: 'application/wasm',
      },
    }),
  });
  await writeTree(root, {
    'tools/deploy-path-policy.json': JSON.stringify(policy),
  });
  const result = await buildDeployAssets({
    root,
    workersDir: workers,
    outputRoot: path.join(root, 'artifacts/deploy'),
    releaseId: 'unit-release',
    policy,
  });
  assert.equal(result.releaseId, 'unit-release');
  const manifest = JSON.parse(await readFile(path.join(result.releaseDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.files.length, 1);
  assert.equal(manifest.files[0].path, '/newtab.html');
  assert.equal(manifest.files[0].cacheClass, 'html');
  assert.ok(manifest.skipped.some((item) => item.path === '/_headers'));
  assert.equal(manifest.largeAssets['/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm'].delivery, 'existing-dynamic-gateway');
  assert.equal(manifest.sitePublic.files.length, 0);
  await assert.rejects(() => readFile(path.join(result.releaseDir, 'web-public', '_headers')));
  await rm(root, {recursive: true, force: true});
});

test('build refuses private or sensitive files from the workers public tree', async () => {
  const root = await tempDir();
  const workers = path.join(root, 'artifacts/workers');
  await writeTree(workers, {
    'build.json': JSON.stringify({version: '0.0-test'}),
    'public/.env': 'TOKEN=should-not-publish',
    'public/ok.html': '<!doctype html>',
  });
  await assert.rejects(
    () => buildDeployAssets({root, workersDir: workers, outputRoot: path.join(root, 'artifacts/deploy'), releaseId: 'bad', policy}),
    /禁止进入公开发布包/,
  );
  await rm(root, {recursive: true, force: true});
});

test('publish plan is dry-run, uses env bucket or unknown, and does not load an Aliyun SDK', () => {
  const manifest = {
    releaseId: 'unit-release',
    files: [{path: '/newtab.html', size: 12, mime: 'text/html; charset=utf-8', sha256: 'ab'.repeat(32), cacheControl: 'no-cache'}],
    sitePublic: {placeholderUntil: 'P3', files: []},
    largeAssets: {'/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm': {delivery: 'existing-dynamic-gateway'}},
  };
  const unknown = buildPublishPlan({releaseDir: '/tmp/unit', manifest, env: {}, apply: false});
  assert.equal(unknown.mode, 'dry-run');
  assert.equal(unknown.target.bucket, 'unknown');
  assert.equal(unknown.fileCount, 1);
  assert.equal(unknown.operations[0].key, 'web-public/newtab.html');
  assert.ok(!( '/ddli.cn/restore-media-ffmpeg/ffmpeg-core.wasm' in Object.fromEntries(unknown.operations.map((item) => [item.path, item])) ));

  const named = buildPublishPlan({releaseDir: '/tmp/unit', manifest, env: {AITAB_OSS_BUCKET: 'example-bucket', AITAB_OSS_PREFIX: 'static/'}, apply: false});
  assert.equal(named.target.bucket, 'example-bucket');
  assert.equal(named.operations[0].key, 'static/newtab.html');
  assert.match(applyIsBlockedReason(), /未接线/);

  const require = createRequire(import.meta.url);
  for (const name of ['ali-oss', 'aliyun-sdk', '@alicloud/oss20190517', 'aws-sdk']) {
    assert.throws(() => require.resolve(name), /Cannot find module/, name);
  }
});

test('shared library source does not import a cloud SDK on the default path', async () => {
  const lib = await readFile(new URL('../lib/deploy-assets.mjs', import.meta.url), 'utf8');
  const publish = await readFile(new URL('../publish-static.mjs', import.meta.url), 'utf8');
  for (const text of [lib, publish]) {
    assert.doesNotMatch(text, /ali-oss|@alicloud|aliyun-sdk|aws-sdk/);
    assert.doesNotMatch(text, /from ['"]https?:/);
  }
});
test('css data URIs with encoded fragment url(%23a) are not treated as missing files', async () => {
  const css = '.x{background:url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath filter=\'url(%23a)\'/%3E%3C/svg%3E")}';
  const {releaseDir} = await makeRelease({
    '/ok.css': css,
  });
  const result = await validateRelease({releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(result.ok, true, JSON.stringify(result.issues, null, 2));
  await rm(releaseDir, {recursive: true, force: true});
});

test('a font already missing from the workers public tree is recorded as an input gap, not silently filled', async () => {
  const root = await tempDir();
  const workers = path.join(root, 'artifacts/workers');
  await writeTree(workers, {
    'build.json': JSON.stringify({version: '0.0-test'}),
    'public/webfont/index.css': '@font-face { font-family: "Oswald"; src: url("./Oswald.woff") format("woff"); }',
  });
  const result = await buildDeployAssets({
    root,
    workersDir: workers,
    outputRoot: path.join(root, 'artifacts/deploy'),
    releaseId: 'gap-release',
    policy,
  });
  const manifest = JSON.parse(await readFile(path.join(result.releaseDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.files.some((item) => item.path === '/webfont/Oswald.woff'), false);
  assert.ok(manifest.inputGaps.some((gap) => gap.ref === '/webfont/Oswald.woff'));
  const checked = await validateRelease({releaseDir: result.releaseDir, policy, wranglerText: wranglerWith(allPatterns())});
  assert.equal(checked.ok, true, JSON.stringify(checked.issues, null, 2));
  assert.ok(checked.issues.some((item) => item.level === 'warning' && item.code === 'input-gap-missing-reference'));
  await rm(root, {recursive: true, force: true});
});

