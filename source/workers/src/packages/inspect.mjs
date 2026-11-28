// Package inspection shared by upload and the local checker. Findings are kept
// in the report so the CLI can present all actionable errors and warnings.
import {readZipDirectory, readZipEntry, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_ENTRIES} from './zip.mjs';

export const MANIFEST_PATH = 'aitab.manifest.json';
export const DEFAULT_ENTRY = 'index.html';
export const ALLOWED_PERMISSIONS = new Set();
export const DEVICES = new Set(['desktop', 'tablet', 'mobile']);
export const DISPLAYS = new Set(['window', 'fullscreen', 'viewport-fullscreen']);

const MAX_PACKAGE_BYTES = 210 * 1024 * 1024;
export function assertPackageSize(bytes) {
  if (bytes > MAX_PACKAGE_BYTES) throw Object.assign(new Error('包体积超出上限'), {status:413, code:'PACKAGE_TOO_LARGE'});
}
const ALLOWED_EXTENSIONS = new Set(['.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.woff', '.woff2', '.json']);
const SCANNED_EXTENSIONS = new Set(['.html', '.js', '.css', '.json', '.svg']);
const SCAN_MAX_BYTES = 2 * 1024 * 1024;
const SCAN_MAX_FILES = 400;
const WARN_PATTERNS = [
  ['NETWORK_API', /\bfetch\s*\(|\bXMLHttpRequest\b/i], ['WEBSOCKET', /\bWebSocket\b/i],
  ['EVENT_SOURCE', /\bEventSource\b/i], ['EVAL', /\beval\s*\(|\bnew\s+Function\b/i],
  ['WASM', /\bWebAssembly\b/i], ['WINDOW_OPEN', /\bwindow\s*\.\s*open\b/i],
  ['BROWSER_STORAGE', /\b(?:localStorage|sessionStorage|indexedDB|document\s*\.\s*cookie)\b/i],
  ['XHS_API', /\bwindow\s*\.\s*xhs\b/i],
];
const reject = (code, message, detail = {}) => Object.assign(new Error(message), {code, ...detail});
const extension = (name) => {
  const at = name.lastIndexOf('.');
  return at === -1 ? '' : name.slice(at).toLowerCase();
};
const externalPattern = /(?:\b(?:https?|wss?):\/\/|["'`(=,]\s*\/\/)[^\s"'`<>)]*/gi;

function readManifest(bytes) {
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); }
  catch { throw reject('MANIFEST_JSON', 'manifest 不是合法 JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw reject('MANIFEST_SHAPE', 'manifest 必须是对象');
  if (parsed.schemaVersion !== 1) throw reject('MANIFEST_VERSION', 'manifest schemaVersion 必须为 1');
  if (typeof parsed.appId !== 'string' || !/^[a-z][a-z0-9.-]{2,95}$/.test(parsed.appId) || parsed.appId === 'preview' || parsed.appId === '__aitab') throw reject('MANIFEST_APP_ID', 'manifest appId 格式不正确或使用平台保留名称');
  if (typeof parsed.name !== 'string' || !parsed.name.trim() || parsed.name.length > 120) throw reject('MANIFEST_NAME', 'manifest name 长度不符合要求');
  if (typeof parsed.version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(parsed.version)) throw reject('MANIFEST_SEMVER', 'manifest version 必须为 x.y.z');
  if (!['app', 'game'].includes(parsed.kind)) throw reject('MANIFEST_KIND', 'manifest kind 必须是 app 或 game');
  const entry = parsed.entry === undefined ? DEFAULT_ENTRY : parsed.entry;
  if (typeof entry !== 'string' || !entry || entry.startsWith('/') || entry.includes('..') || /[\\\x00-\x1f]/.test(entry) || extension(entry) !== '.html') throw reject('MANIFEST_ENTRY', 'manifest entry 必须是合法的包内 HTML 相对路径');
  if (parsed.permissions !== undefined && !Array.isArray(parsed.permissions)) throw reject('MANIFEST_PERMISSIONS', 'manifest permissions 必须是数组');
  const permissions = parsed.permissions ?? [];
  if (permissions.length) throw reject('PERMISSIONS_NOT_USED', 'manifest 不支持非空 permissions');
  const devices = parsed.devices === undefined ? {} : parsed.devices;
  if (!devices || typeof devices !== 'object' || Array.isArray(devices)) throw reject('MANIFEST_DEVICES', 'manifest devices 必须是对象');
  for (const [device, display] of Object.entries(devices)) {
    if (!DEVICES.has(device)) throw reject('MANIFEST_DEVICE', `manifest devices 含未知设备：${device}`);
    if (!DISPLAYS.has(display)) throw reject('MANIFEST_DISPLAY', `manifest 设备 ${device} 的 display 不合法：${display}`);
  }
  return {appId: parsed.appId, kind: parsed.kind, name: parsed.name.trim(), version: parsed.version, entry, permissions: [], devices};
}

function scanText(files, readEntry) {
  const errors = [];
  const warnings = [];
  let scanned = 0;
  let bounded = false;
  let hasSubmitScore = false;
  for (const entry of files) {
    if (!SCANNED_EXTENSIONS.has(extension(entry.name))) continue;
    if (scanned >= SCAN_MAX_FILES) { bounded = true; break; }
    if (entry.size > SCAN_MAX_BYTES) { bounded = true; continue; }
    let text;
    try { text = readEntry(entry).toString('utf8'); }
    catch { errors.push({code: 'SCAN_UNAVAILABLE', path: entry.name, message: '无法读取文件以完成安全扫描'}); continue; }
    scanned++;
    if (!hasSubmitScore && /\bsubmitScore\b/.test(text)) hasSubmitScore = true;
    // Ignore the standard SVG namespace only when it is declared as xmlns.
    const scrubbed = extension(entry.name) === '.svg'
      ? text.replace(/(<[a-z][\w:.-]*(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s+xmlns(?::[\w.-]+)?\s*=\s*(["'])http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink)\2/gi, '$1')
      : text;
    for (const match of scrubbed.matchAll(externalPattern)) {
      const raw = match[0].trim().replace(/^["'`(=,]\s*/, '');
      errors.push({code: 'PACKAGE_EXTERNAL_LINKS', path: entry.name, message: `包内存在外部网络引用：${raw.slice(0, 200)}`});
    }
    if (/<script\b(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script\s*>/i.test(text)) errors.push({code: 'INLINE_SCRIPT', path: entry.name, message: '不允许内联 script'});
    if (/<script\b[^>]*\bsrc\s*=\s*["']?\s*(?:data|blob):/i.test(text)) errors.push({code:'SCRIPT_SOURCE',path:entry.name,message:'脚本必须来自包内文件'});
    if (/\bon[a-z]+\s*=/i.test(text)) errors.push({code: 'INLINE_EVENT', path: entry.name, message: '不允许 HTML 行内事件处理器'});
    if (/\bjavascript\s*:/i.test(text)) errors.push({code: 'JAVASCRIPT_URL', path: entry.name, message: '不允许 javascript: URL'});
    for (const [code, pattern] of WARN_PATTERNS) if (pattern.test(text)) warnings.push({code, path: entry.name, message: `检测到可能受限制的 API：${code}`});
  }
  return {errors, warnings, scanned, bounded, hasSubmitScore};
}

export function inspectPackage(buffer, {expected = {}} = {}) {
  assertPackageSize(buffer.length);
  const directory = readZipDirectory(buffer);
  const byName = new Map(directory.files.map((entry) => [entry.name, entry]));
  const readEntry = (entry) => readZipEntry(buffer, entry, {maxBytes: MAX_FILE_BYTES});
  const manifestEntry = byName.get(MANIFEST_PATH);
  if (!manifestEntry) throw reject('MANIFEST_MISSING', '包内缺少 aitab.manifest.json');
  const manifest = readManifest(readEntry(manifestEntry));
  if (expected.appId && manifest.appId !== expected.appId) throw reject('MANIFEST_APP_MISMATCH', 'manifest appId 与上传目标不一致');
  if (expected.version && manifest.version !== expected.version) throw reject('MANIFEST_VERSION_MISMATCH', 'manifest version 与目标版本不一致');
  const htmlFiles = directory.files.filter((item) => extension(item.name) === '.html');
  if (htmlFiles.length !== 1) throw reject('HTML_COUNT', '包内必须恰好包含一个 .html 文件');
  const entryFile = byName.get(manifest.entry);
  if (!entryFile) throw reject('ENTRY_MISSING', `包内缺少入口文件：${manifest.entry}`, {entry: manifest.entry});
  const typeErrors = directory.files.filter((item) => item.name !== MANIFEST_PATH && !ALLOWED_EXTENSIONS.has(extension(item.name)))
    .map((item) => ({code: 'FILE_TYPE_NOT_ALLOWED', path: item.name, message: '文件扩展名不在允许列表中'}));
  const scan = scanText(directory.files, readEntry);
  const errors = [...typeErrors, ...scan.errors];
  const warnings = scan.warnings;
  if (scan.bounded) {
    errors.push({code: 'SCAN_LIMIT_EXCEEDED', message: '扫描范围达到上限，无法证明包内没有外部地址'});
    warnings.push({code: 'SCAN_BOUNDED', message: '扫描范围达到上限，部分文件未扫描'});
  }
  return {
    ok: errors.length === 0, manifest,
    entry: {name: manifest.entry, size: entryFile.size},
    entries: directory.files.map(({name, size, method}) => ({name, size, method})),
    counts: {entries: directory.entries.length, files: directory.files.length, totalBytes: directory.totalBytes, scanned: scan.scanned, hasWasm: false},
    hasSubmitScore: scan.hasSubmitScore,
    limits: {maxEntries: MAX_ENTRIES, maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: MAX_TOTAL_BYTES},
    external: errors.filter((item) => item.code === 'PACKAGE_EXTERNAL_LINKS').map((item) => ({file: item.path, host: '', url: item.message})),
    devices: manifest.devices, permissions: manifest.permissions, errors, warnings,
  };
}

export function assertInspectable(report) {
  if (report.errors?.length) {
    const first = report.errors[0];
    throw reject(first.code, first.message, {errors: report.errors, path: first.path});
  }
  return report;
}
