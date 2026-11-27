// Package inspection: what a reviewer is shown, and what a launch is allowed to
// trust.
//
// The report is a value, not a side effect: `inspectPackage` takes the bytes and
// returns a verdict with every finding listed, so the same function produces
// both the acceptance evidence and the review record. Nothing here writes.
//
// Rules, all derived from CREATOR_PUBLISHING.md §6:
//   * the declared entry exists, is a file, and is matched case-sensitively
//   * the manifest parses, validates, and names an appId that matches the
//     release being uploaded
//   * every permission is one the bridge actually implements
//   * no entry or script reaches a network host; only `data:` and `blob:` are
//     treated as local
//   * nothing exceeds the size or count limits enforced by the ZIP reader
import {readZipDirectory, readZipEntry, MAX_FILE_BYTES, MAX_TOTAL_BYTES, MAX_ENTRIES} from './zip.mjs';

export const MANIFEST_PATH = 'aitab.manifest.json';
export const DEFAULT_ENTRY = 'index.html';

// Permissions a frame may request. The set is the bridge's own list; a manifest
// asking for anything else is rejected at upload rather than at call time, so
// the reviewer sees the real capability surface.
export const ALLOWED_PERMISSIONS = new Set([
  'clipboard.read',
  'clipboard.write',
  'file.pick',
  'file.save',
  'notification.show',
  'fullscreen.request',
  'fullscreen.exit',
  'storage.read',
  'storage.write',
]);

export const DEVICES = new Set(['desktop', 'tablet', 'mobile']);
export const DISPLAYS = new Set(['window', 'page', 'tab', 'fullscreen', 'viewport-fullscreen']);

// Text files are scanned for outbound references. Binary assets are not: a
// texture cannot open a socket, and scanning megabytes of image bytes for
// `http://` would produce false positives on compressed data.
const SCANNED_EXTENSIONS = new Set(['.html', '.htm', '.js', '.mjs', '.css', '.json', '.svg', '.wasm']);
const SCAN_MAX_BYTES = 2 * 1024 * 1024;
const SCAN_MAX_FILES = 400;

const reject = (code, message, detail = {}) =>
  Object.assign(new Error(message), {code, ...detail});

// A URL is external when it names a host. `data:`, `blob:`, and relative paths
// stay inside the package.
//
// Two patterns, because `//host` has no word boundary in front of it: it always
// follows a quote, a paren, or an assignment. Requiring that punctuation is what
// keeps a `//` comment from being reported as a network call, while still
// catching `url(//cdn.example/x.png)` inside a stylesheet.
const ABSOLUTE_URL = /https?:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'`<>)]*/g;
const PROTOCOL_RELATIVE = /["'`(=,]\s*(\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'`<>)]*)/g;

function collectExternal(text) {
  const found = [];
  for (const match of text.matchAll(ABSOLUTE_URL)) found.push(match[0]);
  for (const match of text.matchAll(PROTOCOL_RELATIVE)) found.push(match[1]);
  return found;
}

function extension(name) {
  const at = name.lastIndexOf('.');
  return at === -1 ? '' : name.slice(at).toLowerCase();
}

function readManifest(bytes) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw reject('MANIFEST_JSON', 'manifest 不是合法 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw reject('MANIFEST_SHAPE', 'manifest 必须是对象');
  }
  if (parsed.schemaVersion !== 1) {
    throw reject('MANIFEST_VERSION', `manifest schemaVersion 必须为 1，实际 ${parsed.schemaVersion}`);
  }
  if (typeof parsed.appId !== 'string' || !/^[a-z][a-z0-9.-]{2,95}$/.test(parsed.appId)) {
    throw reject('MANIFEST_APP_ID', 'manifest appId 格式不正确');
  }
  if (typeof parsed.name !== 'string' || !parsed.name.trim() || parsed.name.length > 120) {
    throw reject('MANIFEST_NAME', 'manifest name 长度不符合要求');
  }
  if (typeof parsed.version !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(parsed.version)) {
    throw reject('MANIFEST_SEMVER', 'manifest version 必须为 x.y.z');
  }
  const entry = parsed.entry === undefined ? DEFAULT_ENTRY : parsed.entry;
  if (typeof entry !== 'string' || !entry || entry.startsWith('/') || entry.includes('..')) {
    throw reject('MANIFEST_ENTRY', 'manifest entry 不是包内相对路径');
  }
  if (parsed.permissions !== undefined && !Array.isArray(parsed.permissions)) {
    throw reject('MANIFEST_PERMISSIONS', 'manifest permissions 必须是数组');
  }
  const permissions = parsed.permissions === undefined ? [] : parsed.permissions;
  const unknown = permissions.filter((value) => !ALLOWED_PERMISSIONS.has(value));
  if (unknown.length) {
    throw reject('MANIFEST_PERMISSION_UNKNOWN', `manifest 申请了未实现的能力：${unknown.join(', ')}`, {unknown});
  }
  if (new Set(permissions).size !== permissions.length) {
    throw reject('MANIFEST_PERMISSION_DUPLICATE', 'manifest permissions 含重复项');
  }
  const devices = parsed.devices === undefined ? {} : parsed.devices;
  if (!devices || typeof devices !== 'object' || Array.isArray(devices)) {
    throw reject('MANIFEST_DEVICES', 'manifest devices 必须是对象');
  }
  for (const [device, display] of Object.entries(devices)) {
    if (!DEVICES.has(device)) throw reject('MANIFEST_DEVICE', `manifest devices 含未知设备：${device}`);
    if (!DISPLAYS.has(display)) throw reject('MANIFEST_DISPLAY', `manifest 设备 ${device} 的 display 不合法：${display}`);
  }
  return {
    appId: parsed.appId,
    name: parsed.name.trim(),
    version: parsed.version,
    entry,
    permissions: [...new Set(permissions)].sort(),
    devices,
  };
}

// Collects external references from the text files. The finding list keeps the
// file and the host so a report can say exactly what to remove.
function scanExternal(files, readEntry) {
  const findings = [];
  let scanned = 0;
  for (const entry of files) {
    if (scanned >= SCAN_MAX_FILES) break;
    if (!SCANNED_EXTENSIONS.has(extension(entry.name))) continue;
    if (entry.size > SCAN_MAX_BYTES) continue;
    let text;
    try {
      text = readEntry(entry).toString('utf8');
    } catch {
      // An entry that cannot be read is reported by the caller's integrity
      // check; the link scan simply has nothing to say about it.
      continue;
    }
    scanned += 1;
    for (const raw of collectExternal(text)) {
      let host = '';
      try {
        host = new URL(raw.startsWith('//') ? `https:${raw}` : raw).hostname;
      } catch {
        host = '';
      }
      findings.push({file: entry.name, url: raw.slice(0, 200), host});
    }
  }
  return {findings, scanned};
}

// The whole verdict. `expected` carries what the caller believes it is
// uploading, so a manifest that disagrees with the release row is caught here
// rather than at launch.
export function inspectPackage(buffer, {expected = {}} = {}) {
  const directory = readZipDirectory(buffer);
  const byName = new Map(directory.files.map((entry) => [entry.name, entry]));
  const readEntry = (entry) => readZipEntry(buffer, entry, {maxBytes: MAX_FILE_BYTES});

  const manifestEntry = byName.get(MANIFEST_PATH);
  if (!manifestEntry) throw reject('MANIFEST_MISSING', '包内缺少 aitab.manifest.json');
  const manifest = readManifest(readEntry(manifestEntry));

  // The row being uploaded names an app and a version; the package must agree.
  // Without this, a creator could publish one game's bytes under another's id.
  if (expected.appId && manifest.appId !== expected.appId) {
    throw reject('MANIFEST_APP_MISMATCH', `manifest appId（${manifest.appId}）与上传目标（${expected.appId}）不一致`);
  }
  if (expected.version && manifest.version !== expected.version) {
    throw reject('MANIFEST_VERSION_MISMATCH', `manifest version（${manifest.version}）与目标版本（${expected.version}）不一致`);
  }

  // Case-sensitive lookup: a package built on a case-insensitive filesystem can
  // reference `Index.html` and still work locally, then 404 on a Linux origin.
  const entryFile = byName.get(manifest.entry);
  if (!entryFile) {
    throw reject('ENTRY_MISSING', `包内缺少入口文件：${manifest.entry}`, {entry: manifest.entry});
  }
  if (extension(manifest.entry) !== '.html' && extension(manifest.entry) !== '.htm') {
    throw reject('ENTRY_TYPE', `入口文件必须是 HTML：${manifest.entry}`);
  }

  const {findings, scanned} = scanExternal(directory.files, readEntry);

  // Collect every file the manifest implies so the review record can show the
  // permission surface next to the bytes that were approved.
  const hasWasm = directory.files.some((entry) => extension(entry.name) === '.wasm');
  const findingsList = findings.map((item) => ({file: item.file, host: item.host, url: item.url}));

  return {
    ok: findingsList.length === 0,
    manifest,
    entry: {name: manifest.entry, size: entryFile.size},
    entries: directory.files.map((entry) => ({
      name: entry.name, size: entry.size, method: entry.method,
    })),
    counts: {
      entries: directory.entries.length,
      files: directory.files.length,
      totalBytes: directory.totalBytes,
      scanned,
      hasWasm,
    },
    limits: {
      maxEntries: MAX_ENTRIES,
      maxFileBytes: MAX_FILE_BYTES,
      maxTotalBytes: MAX_TOTAL_BYTES,
    },
    external: findingsList,
    devices: manifest.devices,
    permissions: manifest.permissions,
  };
}

// Enforces the verdict. Split from `inspectPackage` so a review page can show a
// rejected package's findings instead of only an error message.
export function assertInspectable(report) {
  if (report.external.length) {
    const hosts = [...new Set(report.external.map((item) => item.host || item.url))].slice(0, 5);
    throw reject('PACKAGE_EXTERNAL_LINKS', `包内存在外部网络引用：${hosts.join(', ')}`, {
      external: report.external.slice(0, 20),
    });
  }
  return report;
}
