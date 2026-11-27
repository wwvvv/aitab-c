import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import {verifyItab2331Inventory} from '../source/webos/ddli-lite/src/itab-2331-inventory.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'source/vendor/itab-2.3.31');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
async function walk(dir, prefix = '') {
  const files = [];
  for (const item of await readdir(dir, { withFileTypes: true })) {
    assert(!item.isSymbolicLink(), 'Symbolic links are not accepted');
    const relative = prefix + item.name;
    if (item.isDirectory()) files.push(...await walk(path.join(dir, item.name), relative + '/'));
    else {
      assert(item.isFile(), 'Regular files required');
      const bytes = await readFile(path.join(dir, item.name));
      files.push({ path: relative, bytes: bytes.length, sha256: digest(bytes) });
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
}
const manifest = JSON.parse(await readFile(path.join(vendor, 'manifest.json'), 'utf8'));
assert.equal(manifest.version, '2.3.31');
assert.equal(manifest.chrome_url_overrides.newtab, 'newtab.html');
const files = await walk(vendor), names = new Set(files.map(f => f.path));
const html = await readFile(path.join(vendor, 'newtab.html'), 'utf8');
const references = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(s => !/^(?:https?:|data:|#)/.test(s));
const missingEntryAssets = [...new Set(references.map(s => s.replace(/^\//, '')).filter(s => !names.has(s)))];
const missingRendererFiles = [];
for (const relative of ['source/webos/ddli-makers/render-native-delivery.mjs', 'source/webos/itab-probe/serve.mjs', 'source/webos/itab-probe/native-reviewed-wallpaper.mjs']) {
  try { await readFile(path.join(root, relative)); } catch (error) { if (error.code !== 'ENOENT') throw error; missingRendererFiles.push(relative); }
}
const out = path.join(root, 'artifacts/itab-2.3.31');
await mkdir(out, { recursive: true });
const lock = path.join(out, 'original-inventory.json');
const inventory = { version: manifest.version, entry: manifest.chrome_url_overrides.newtab, files };
verifyItab2331Inventory(inventory);
try {
  await writeFile(lock, JSON.stringify(inventory, null, 2) + '\n', { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  assert.deepEqual(JSON.parse(await readFile(lock, 'utf8')), inventory, 'Original package changed; review required');
}
const report = { version: manifest.version, originalFiles: files.length, originalBytes: files.reduce((sum, f) => sum + f.bytes, 0), originalInventorySHA256: digest(JSON.stringify(inventory)), missingEntryAssets, missingRendererFiles, adaptationComplete: false, browserVerified: false };
await writeFile(path.join(out, 'inspection.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
