import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {access, cp, mkdir, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const POLICY_RELATIVE = 'tools/deploy-path-policy.json';
export const DEFAULT_WORKERS_RELATIVE = 'artifacts/workers';
export const DEFAULT_DEPLOY_RELATIVE = 'artifacts/deploy';
const META_NAMES = new Set(['_headers', '.ds_store', 'thumbs.db']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const BLOCKED_EXTENSIONS = new Set([
  '.env', '.pem', '.key', '.p12', '.pfx', '.crt', '.cer',
  '.map', '.sql', '.sqlite', '.sqlite3', '.db', '.log',
  '.exe', '.bat', '.cmd', '.ps1', '.sh', '.php', '.py', '.rb', '.cgi',
]);

const SENSITIVE_NAME = [
  /^\.env(?:$|\.)/i,
  /^wrangler\.(jsonc?|toml)$/i,
  /^\.git/,
  /^id_rsa/i,
  /(?:^|[-_.])credentials(?:[-_.]|$)/i,
  /(?:^|[-_.])(secrets?|private-key)(?:[-_.]|$)/i,
];

const SENSITIVE_TEXT = [
  /-----BEGIN (?:RSA |OPENSSH |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/,
  /(?:^|[\s"'])AKIA[0-9A-Z]{16}(?:$|[\s"'])/,
  /"account_id"\s*:\s*"[0-9a-f]{32}"/i,
  /account_id\s*=\s*["']?[0-9a-f]{32}/i,
  /ESA_ORIGIN_SECRET_(?:CURRENT|PREVIOUS)\s*[:=]\s*\S+/,
  /(?:CF_API_TOKEN|CLOUDFLARE_API_TOKEN|AWS_SECRET_ACCESS_KEY)\s*[:=]\s*\S+/,
];

export function defaultRepoRoot() {
  return fileURLToPath(new URL('../../', import.meta.url));
}

export function repoRootFrom(metaUrl = import.meta.url) {
  return fileURLToPath(new URL('../../', metaUrl));
}

export function toPosixUrl(relativePath) {
  const posix = String(relativePath).split(path.sep).join('/');
  const trimmed = posix.replace(/^\/+/, '');
  return trimmed ? '/' + trimmed : '/';
}

export function loadPolicyFromText(text) {
  return JSON.parse(text);
}

export async function loadPolicy(root) {
  return loadPolicyFromText(await readFile(path.join(root, POLICY_RELATIVE), 'utf8'));
}

export function extractRunWorkerFirst(wranglerText) {
  const match = wranglerText.match(/"run_worker_first"\s*:\s*\[([\s\S]*?)\]/);
  if (!match) throw new Error('wrangler.jsonc 里找不到 run_worker_first');
  return [...match[1].matchAll(/"(\/[^"]*)"/g)].map((item) => item[1]);
}

export function matchPathPattern(urlPath, pattern) {
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -1);
    return urlPath === prefix.slice(0, -1) || urlPath.startsWith(prefix);
  }
  return urlPath === pattern;
}

export function classifyUrlPath(urlPath, policy) {
  const groups = policy.runWorkerFirst;
  for (const pattern of groups.dynamic) {
    if (matchPathPattern(urlPath, pattern)) return {kind: 'dynamic', pattern};
  }
  for (const pattern of groups.entry) {
    if (matchPathPattern(urlPath, pattern)) return {kind: 'entry', pattern};
  }
  for (const pattern of groups.workerServedStatic) {
    if (matchPathPattern(urlPath, pattern)) return {kind: 'worker-served-static', pattern};
  }
  return {kind: 'static', pattern: null};
}

export function findUnclassifiedWorkerFirst(patterns, policy) {
  const classified = new Set([
    ...policy.runWorkerFirst.dynamic,
    ...policy.runWorkerFirst.entry,
    ...policy.runWorkerFirst.workerServedStatic,
  ]);
  return patterns.filter((item) => !classified.has(item));
}

export function findPolicyMissingFromWrangler(patterns, policy) {
  const present = new Set(patterns);
  const declared = [
    ...policy.runWorkerFirst.dynamic,
    ...policy.runWorkerFirst.entry,
    ...policy.runWorkerFirst.workerServedStatic,
  ];
  return declared.filter((item) => !present.has(item));
}

export function isBlockedPublicPath(urlPath, policy) {
  if (policy.deniedExactPaths?.includes(urlPath)) return {blocked: true, reason: 'exact-dynamic-path', path: urlPath};
  if (classifyUrlPath(urlPath, policy).kind === 'dynamic') {
    return {blocked: true, reason: 'dynamic-overlap', path: urlPath};
  }
  for (const prefix of policy.deniedPublicPrefixes || []) {
    if (urlPath === prefix.slice(0, -1) || urlPath.startsWith(prefix)) {
      return {blocked: true, reason: 'denied-prefix', path: prefix};
    }
  }
  return {blocked: false};
}

export function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

const IMMUTABLE_ASSET_EXTENSIONS = new Set([
  '.js', '.mjs', '.css', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.avif', '.ico', '.woff', '.woff2', '.ttf', '.otf',
]);

export function isContentAddressed(fileName, sha256) {
  const base = path.basename(fileName, path.extname(fileName)).toLowerCase();
  const hash = String(sha256).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) return false;
  return base === hash || base.endsWith('-' + hash) || base.endsWith('.' + hash);
}

function isImmutableAsset(fileName) {
  return IMMUTABLE_ASSET_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

export function cacheAdvice({urlPath, fileName, sha256, policy}) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    return {cacheClass: 'html', cacheControl: 'no-cache', reason: 'HTML 入口使用短缓存/协商，避免入口与依赖错配'};
  }
  if (ext === '.webmanifest' || /(^|\/)(sw|service-worker)(\.[a-z0-9_-]+)?\.js$/i.test(urlPath)) {
    return {cacheClass: 'service-worker', cacheControl: 'no-cache', reason: 'Service Worker 与 webmanifest 必须可重新验证'};
  }
  if (urlPath === '/admin' || urlPath.startsWith(policy.adminNoStorePrefix || '/admin/')) {
    return {cacheClass: 'admin', cacheControl: 'no-store', reason: '沿用现有 /admin/* 的 no-store'};
  }
  if (isImmutableAsset(fileName) && isContentAddressed(fileName, sha256)) {
    return {cacheClass: 'content-addressed', cacheControl: 'public, max-age=31536000, immutable', reason: '文件名包含完整 SHA-256 内容指纹，可作为不可变对象'};
  }
  return {
    cacheClass: 'mutable-public',
    cacheControl: 'no-cache',
    reason: looksHashedFileName(fileName)
      ? '文件名虽含哈希，但未确认其完整 SHA-256 内容指纹与实际文件字节一致'
      : '未确认内容寻址的公开资源，按可协商缓存处理',
  };
}

export function looksHashedFileName(fileName) {
  const base = path.basename(fileName, path.extname(fileName));
  return /\.[A-Za-z0-9_-]{8,}$/.test(base) || /-[A-Fa-f0-9]{8,}$/.test(base);
}


export function isProbablyText(bytes) {
  const slice = bytes.subarray(0, Math.min(bytes.length, 4096));
  if (slice.includes(0)) return false;
  let odd = 0;
  for (const value of slice) {
    if (value < 9 || (value > 13 && value < 32)) odd++;
  }
  return odd / Math.max(slice.length, 1) < 0.1;
}

export function scanSensitive(urlPath, fileName, bytes) {
  const base = path.basename(fileName);
  const ext = path.extname(fileName).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) return {sensitive: true, reason: 'blocked-extension', detail: ext};
  if (SENSITIVE_NAME.some((pattern) => pattern.test(base))) {
    return {sensitive: true, reason: 'sensitive-filename', detail: base};
  }
  const lowerPath = urlPath.toLowerCase();
  if (lowerPath.includes('/.env') || lowerPath.includes('wrangler.json') || lowerPath.endsWith('.map')) {
    return {sensitive: true, reason: 'sensitive-path', detail: urlPath};
  }
  if (!isProbablyText(bytes)) return {sensitive: false};
  const text = bytes.toString('utf8');
  for (const pattern of SENSITIVE_TEXT) {
    if (pattern.test(text)) return {sensitive: true, reason: 'sensitive-content', detail: pattern.toString()};
  }
  return {sensitive: false};
}

export async function walkFiles(directory) {
  const files = [];
  async function visit(current) {
    let entries;
    try {
      entries = await readdir(current, {withFileTypes: true});
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile()) files.push(full);
    }
  }
  await visit(directory);
  files.sort((a, b) => a.localeCompare(b));
  return files;
}

export function sha256Buffer(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function shouldSkipSourceFile(name) {
  return META_NAMES.has(name.toLowerCase());
}

export async function collectHtmlCssReferences(rootDir, urlPath, bytes) {
  const ext = path.extname(urlPath).toLowerCase();
  if (!['.html', '.htm', '.css', '.js', '.mjs'].includes(ext)) return [];
  const text = bytes.toString('utf8');
  const raw = [];
  if (ext === '.css') {
    for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) raw.push(match[2]);
  } else if (ext === '.js' || ext === '.mjs') {
    for (const match of text.matchAll(/\b(?:import|export)\s*(?:[^'"]*?\s+from\s*)?\s*(['"])([^'"]+)\1|\bimport\s*\(\s*(['"])([^'"]+)\3\s*\)/g)) {
      raw.push(match[2] || match[4]);
    }
  } else {
    for (const match of text.matchAll(/\b(?:href|src|poster)\s*=\s*(['"])([^'"]+)\1/gi)) raw.push(match[2]);
    for (const match of text.matchAll(/\bsrcset\s*=\s*(['"])([^'"]+)\1/gi)) {
      for (const part of match[2].split(',')) raw.push(part.trim().split(/\s+/)[0]);
    }
    for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) raw.push(match[2]);
  }
  const skipped = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\$\{|{{)/i;
  const refs = [];
  for (const value of raw) {
    const trimmed = String(value).trim();
    if (!trimmed) continue;
    let decoded = trimmed;
    try { decoded = decodeURIComponent(trimmed); } catch {}
    if (skipped.test(trimmed) || skipped.test(decoded) || decoded.startsWith('#') || trimmed.startsWith('%23')) continue;
    const clean = decoded.split(/[?#]/)[0];
    if (!clean) continue;
    const resolved = clean.startsWith('/')
      ? clean
      : toPosixUrl(path.posix.normalize(path.posix.join(path.posix.dirname(urlPath), clean)));
    refs.push(resolved);
  }
  return refs;
}

export function referenceExists(files, urlPath) {
  if (files.has(urlPath)) return true;
  if (urlPath.endsWith('/') && files.has(urlPath + 'index.html')) return true;
  if (!path.posix.extname(urlPath) && files.has(urlPath + '.html')) return true;
  if (!path.posix.extname(urlPath) && files.has(urlPath + '/index.html')) return true;
  return false;
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function readLargeAssets(workersDir) {
  const file = path.join(workersDir, 'large-assets.json');
  if (!(await fileExists(file))) return {};
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function defaultReleaseId(root, workersBuild) {
  let git = 'unknown';
  try {
    const head = (await readFile(path.join(root, '.git/HEAD'), 'utf8')).trim();
    if (head.startsWith('ref:')) {
      const ref = head.slice(4).trim();
      const value = (await readFile(path.join(root, '.git', ref), 'utf8')).trim();
      git = value.slice(0, 7);
    } else {
      git = head.slice(0, 7);
    }
  } catch {
    git = 'unknown';
  }
  const version = workersBuild?.version || 'unknown';
  return `aitab-${version}-${git}`;
}

export function bucketFromEnv(env = process.env) {
  return env.AITAB_OSS_BUCKET || env.OSS_BUCKET || 'unknown';
}

export function prefixFromEnv(env = process.env) {
  return env.AITAB_OSS_PREFIX || 'web-public/';
}

function issue(level, code, message, extra = {}) {
  return {level, code, message, ...extra};
}

export async function inventoryPackage(directory) {
  const files = await walkFiles(directory);
  const items = [];
  for (const full of files) {
    const urlPath = toPosixUrl(path.relative(directory, full));
    const info = await stat(full);
    const sha256 = await sha256File(full);
    items.push({path: urlPath, file: full, size: info.size, sha256});
  }
  return items;
}

export async function validateRelease({releaseDir, policy, wranglerText, options = {}}) {
  const issues = [];
  const manifestPath = path.join(releaseDir, 'manifest.json');
  if (!(await fileExists(manifestPath))) {
    return {ok: false, issues: [issue('error', 'missing-manifest', '缺少 manifest.json')]};
  }
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch (error) {
    return {ok: false, issues: [issue('error', 'invalid-manifest', 'manifest.json 无法解析: ' + error.message)]};
  }

  const webPublic = path.join(releaseDir, 'web-public');
  const sitePublic = path.join(releaseDir, 'site-public');
  const diskFiles = new Map();
  for (const full of await walkFiles(webPublic)) {
    diskFiles.set(toPosixUrl(path.relative(webPublic, full)), full);
  }
  for (const full of await walkFiles(sitePublic)) {
    const urlPath = toPosixUrl(path.relative(sitePublic, full));
    issues.push(issue('error', 'site-public-not-placeholder', 'P3 前 site-public 应为空占位，却出现了文件', {path: urlPath}));
    diskFiles.set('/__site__' + urlPath, full);
  }

  const manifestFiles = Array.isArray(manifest.files) ? manifest.files : null;
  if (!manifestFiles) {
    issues.push(issue('error', 'missing-manifest-files', 'manifest 缺少 files 数组'));
    return {ok: false, issues, manifest};
  }

  const listed = new Map();
  for (const entry of manifestFiles) {
    if (!entry || typeof entry.path !== 'string' || !entry.path.startsWith('/')) {
      issues.push(issue('error', 'invalid-manifest-path', 'manifest 条目路径无效', {path: entry?.path}));
      continue;
    }
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(entry.sha256)) {
      issues.push(issue('error', 'missing-hash', 'manifest 缺少有效 sha256', {path: entry.path}));
    }
    if (listed.has(entry.path)) issues.push(issue('error', 'duplicate-path', 'manifest 路径重复', {path: entry.path}));
    listed.set(entry.path, entry);
    if (!diskFiles.has(entry.path)) {
      issues.push(issue('error', 'missing-file', 'manifest 列出的文件在 web-public 中不存在', {path: entry.path}));
    }
  }
  for (const urlPath of diskFiles.keys()) {
    if (urlPath.startsWith('/__site__')) continue;
    if (!listed.has(urlPath)) {
      issues.push(issue('error', 'unreviewed-file', '磁盘上的文件不在审核清单（manifest）内', {path: urlPath}));
    }
  }

  if (wranglerText) {
    const workerFirst = extractRunWorkerFirst(wranglerText);
    const unclassified = findUnclassifiedWorkerFirst(workerFirst, policy);
    if (unclassified.length) {
      issues.push(issue('error', 'unclassified-run-worker-first', 'wrangler 的 run_worker_first 有路径未写入发布策略', {paths: unclassified}));
    }
    const missing = findPolicyMissingFromWrangler(workerFirst, policy);
    if (missing.length) {
      issues.push(issue('error', 'policy-out-of-sync', '发布策略中的路径在当前 wrangler run_worker_first 里不存在', {paths: missing}));
    }
  }

  for (const [urlPath, full] of diskFiles) {
    if (urlPath.startsWith('/__site__')) continue;
    const overlap = isBlockedPublicPath(urlPath, policy);
    if (overlap.blocked) {
      issues.push(issue('error', 'dynamic-overlap', '静态文件与 API/动态路径重叠', {path: urlPath, detail: overlap}));
    }
    const bytes = await readFile(full);
    const sensitive = scanSensitive(urlPath, full, bytes);
    if (sensitive.sensitive) {
      issues.push(issue('error', 'sensitive-file', '包内出现敏感或禁止发布的文件', {path: urlPath, detail: sensitive}));
    }
    const entry = listed.get(urlPath);
    if (entry?.sha256) {
      const actual = sha256Buffer(bytes);
      if (actual !== entry.sha256.toLowerCase()) {
        issues.push(issue('error', 'hash-mismatch', '文件内容与 manifest sha256 不一致', {path: urlPath}));
      }
    }
    if (options.checkReferences !== false) {
      const refs = await collectHtmlCssReferences(webPublic, urlPath, bytes);
      for (const ref of refs) {
        if (!referenceExists(listed, ref) && !referenceExists(diskFiles, ref)) {
          const blocked = isBlockedPublicPath(ref, policy);
          if (blocked.blocked) continue;
          const acknowledged = (manifest.inputGaps || []).some((gap) => gap.path === urlPath && gap.ref === ref);
          issues.push(issue(
            acknowledged ? 'warning' : 'error',
            acknowledged ? 'input-gap-missing-reference' : 'missing-reference',
            acknowledged ? '引用的资源在现有 Workers 公开产物里就不存在，已记入 inputGaps，未擅自补文件' : '入口或样式引用了缺失的本地资源',
            {path: urlPath, ref},
          ));
        }
      }
    }
  }

  const large = manifest.largeAssets || {};
  for (const [publicUrl, info] of Object.entries(large)) {
    if (diskFiles.has(publicUrl) || listed.has(publicUrl)) {
      issues.push(issue('error', 'large-asset-in-public', '大文件不应打进 web-public，应继续走原动态网关', {path: publicUrl}));
    }
    if (!info?.sha256 || !info?.file) {
      issues.push(issue('error', 'large-asset-incomplete', 'large-assets 缺少原公开 URL 到文件/MIME/哈希的映射', {path: publicUrl}));
    }
    if ((info.delivery || policy.largeAssetDelivery) !== 'existing-dynamic-gateway') {
      issues.push(issue('error', 'large-asset-delivery', '第一阶段大文件必须明确记录交付通道', {path: publicUrl}));
    }
  }

  const errors = issues.filter((item) => item.level === 'error');
  return {ok: errors.length === 0, issues, manifest, fileCount: listed.size};
}

export async function buildDeployAssets({
  root,
  workersDir,
  outputRoot,
  releaseId,
  policy,
  rebuildWorkers = false,
  runWorkersBuild,
}) {
  const workers = path.resolve(workersDir || path.join(root, DEFAULT_WORKERS_RELATIVE));
  const publicDir = path.join(workers, 'public');
  const buildFile = path.join(workers, 'build.json');
  if (rebuildWorkers) {
    if (typeof runWorkersBuild !== 'function') throw new Error('未提供 workers 构建函数');
    await runWorkersBuild();
  }
  if (!(await fileExists(buildFile)) || !(await fileExists(publicDir))) {
    throw new Error('找不到现有 Workers 构建产物（artifacts/workers/build.json 与 public/）。请先运行 tools/build-workers.mjs，或使用 --rebuild-workers。');
  }
  const workersBuild = JSON.parse(await readFile(buildFile, 'utf8'));
  const id = releaseId || await defaultReleaseId(root, workersBuild);
  const releaseDir = path.join(path.resolve(outputRoot || path.join(root, DEFAULT_DEPLOY_RELATIVE)), id);
  await rm(releaseDir, {recursive: true, force: true});
  const webPublic = path.join(releaseDir, 'web-public');
  const sitePublic = path.join(releaseDir, 'site-public');
  await mkdir(webPublic, {recursive: true});
  await mkdir(sitePublic, {recursive: true});

  const sourceFiles = await walkFiles(publicDir);
  if (!sourceFiles.length) throw new Error('Workers public 目录为空，拒绝把空包或旧目录残片当成新构建');
  const copied = [];
  const skipped = [];
  const blocked = [];
  for (const full of sourceFiles) {
    const relative = path.relative(publicDir, full);
    const urlPath = toPosixUrl(relative);
    const base = path.basename(full);
    if (shouldSkipSourceFile(base)) {
      skipped.push({path: urlPath, reason: 'metadata'});
      continue;
    }
    const bytes = await readFile(full);
    const sensitive = scanSensitive(urlPath, full, bytes);
    const overlap = isBlockedPublicPath(urlPath, policy);
    if (sensitive.sensitive || overlap.blocked) {
      blocked.push({path: urlPath, sensitive, overlap});
      continue;
    }
    const target = path.join(webPublic, relative);
    await mkdir(path.dirname(target), {recursive: true});
    await writeFile(target, bytes);
    copied.push({path: urlPath, file: target, bytes});
  }
  if (blocked.length) {
    await rm(releaseDir, {recursive: true, force: true});
    const detail = blocked.map((item) => item.path + ':' + (item.sensitive?.reason || item.overlap?.reason)).join(', ');
    throw new Error('构建输入含有禁止进入公开发布包的文件: ' + detail);
  }

  const largeAssetsRaw = await readLargeAssets(workers);
  const largeAssets = {};
  for (const [publicUrl, info] of Object.entries(largeAssetsRaw)) {
    largeAssets[publicUrl] = {
      ...info,
      delivery: 'existing-dynamic-gateway',
      note: '第一阶段低风险默认：继续经原动态网关交付，不上传到 OSS 静态包',
    };
  }

  const files = [];
  for (const item of copied) {
    const sha256 = sha256Buffer(item.bytes);
    const advice = cacheAdvice({urlPath: item.path, fileName: item.file, sha256, policy});
    const info = await stat(item.file);
    files.push({
      path: item.path,
      size: info.size,
      mime: mimeFor(item.file),
      sha256,
      cacheClass: advice.cacheClass,
      cacheControl: advice.cacheControl,
      cacheReason: advice.reason,
    });
    delete item.bytes;
  }
  files.sort((a, b) => a.path.localeCompare(b.path));

  const listed = new Map(files.map((item) => [item.path, item]));
  const inputGaps = [];
  for (const item of copied) {
    const full = item.file;
    const bytes = await readFile(full);
    const refs = await collectHtmlCssReferences(webPublic, item.path, bytes);
    for (const ref of refs) {
      if (referenceExists(listed, ref) || referenceExists(new Map([[item.path, full]]), ref)) continue;
      if (isBlockedPublicPath(ref, policy).blocked) continue;
      const sourcePath = path.join(publicDir, ref.replace(/^\//, '').split('/').join(path.sep));
      const presentInSource = await fileExists(sourcePath);
      if (presentInSource) {
        throw new Error('公开入口引用了源构建中存在但未复制进 web-public 的资源: ' + item.path + ' -> ' + ref);
      }
      inputGaps.push({path: item.path, ref, source: 'workers-public-already-missing', note: '现有 Workers 公开产物里就不存在，P2 未丢文件，也未随机补字体或图标'});
    }
  }

  const manifest = {
    kind: 'aitab-deploy-manifest',
    schemaVersion: 1,
    releaseId: id,
    publicOrigin: policy.publicOrigin,
    generatedAt: new Date().toISOString(),
    source: {
      workersOutput: path.relative(root, workers).split(path.sep).join('/'),
      workersBuild,
      reusedExistingWorkersBuild: !rebuildWorkers,
      gitHeadHint: id,
    },
    files,
    sitePublic: {placeholderUntil: 'P3', files: []},
    largeAssets,
    skipped,
    inputGaps,
    counts: {
      webPublicFiles: files.length,
      webPublicBytes: files.reduce((sum, item) => sum + item.size, 0),
      sitePublicFiles: 0,
      largeAssets: Object.keys(largeAssets).length,
    },
  };
  await writeFile(path.join(releaseDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(path.join(releaseDir, 'large-assets.json'), JSON.stringify(largeAssets, null, 2) + '\n');
  await writeFile(path.join(releaseDir, 'source-record.json'), JSON.stringify({
    releaseId: id,
    workersBuild,
    reusedExistingWorkersBuild: !rebuildWorkers,
    generatedAt: manifest.generatedAt,
    policy: POLICY_RELATIVE,
  }, null, 2) + '\n');
  return {releaseId: id, releaseDir, manifest};
}

export function buildPublishPlan({releaseDir, manifest, env = process.env, apply = false}) {
  const bucket = bucketFromEnv(env);
  const prefix = prefixFromEnv(env);
  const operations = (manifest.files || []).map((entry) => ({
    action: 'upload',
    bucket,
    key: String(prefix).replace(/\/?$/, '/') + entry.path.replace(/^\//, ''),
    path: entry.path,
    size: entry.size,
    mime: entry.mime,
    sha256: entry.sha256,
    cacheControl: entry.cacheControl,
  }));
  return {
    mode: apply ? 'apply' : 'dry-run',
    apply,
    target: {
      bucket,
      prefix,
      region: env.AITAB_OSS_REGION || env.OSS_REGION || 'unknown',
    },
    releaseId: manifest.releaseId,
    releaseDir,
    fileCount: operations.length,
    totalBytes: operations.reduce((sum, item) => sum + (item.size || 0), 0),
    operations,
    notUploaded: {
      sitePublic: manifest.sitePublic || {placeholderUntil: 'P3', files: []},
      largeAssets: manifest.largeAssets || {},
      reason: 'site-public 在 P3 前为空占位；大文件第一阶段继续走原动态网关',
    },
    rollback: {
      method: 'restore-previous-release-snapshot',
      note: '回滚依据本 release 目录的完整快照与 manifest，不依赖手工记忆。本轮 dry-run 不会改动远端对象。',
    },
    constraints: {
      defaultDryRun: true,
      uploadsOnlyWithApplyAndCredentials: true,
      noAliyunSdkOnDefaultPath: true,
      willNotDeployWorkers: true,
      willNotChangeDns: true,
    },
  };
}

export function applyIsBlockedReason() {
  return '本阶段未接线任何对象存储上传适配器，--apply 被拒绝，没有发生云端写入。默认路径也不会加载阿里云 SDK。';
}

export async function writePublishPlan(releaseDir, plan) {
  const file = path.join(releaseDir, 'publish-plan.json');
  await writeFile(file, JSON.stringify(plan, null, 2) + '\n');
  return file;
}
