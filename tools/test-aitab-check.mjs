import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, rm, symlink} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {buildZip,manifest} from './p8-package.mjs';
import {fileURLToPath} from 'node:url';
import {inspectPackage, assertInspectable} from '../source/workers/src/packages/inspect.mjs';

const cli = new URL('./aitab-check.mjs', import.meta.url);
function run(input) {
  const result = spawnSync(process.execPath, [fileURLToPath(cli), input], {encoding: 'utf8'});
  return {status: result.status, report: JSON.parse(result.stdout)};
}
test('ZIP and directory inputs produce the same verdict, including a local SVG', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aitab-check-'));
  try {
    const manifest = JSON.stringify({schemaVersion:1,appId:'fixture.puzzle',kind:'game',name:'Fixture',version:'1.0.0',entry:'index.html',devices:{desktop:'window'}});
    const html = '<img src="assets/icon.svg">';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="2" cy="2" r="1"/></svg>';
    await writeFile(path.join(dir, 'aitab.manifest.json'), manifest);
    await writeFile(path.join(dir, 'index.html'), html);
    await mkdir(path.join(dir, 'assets'));
    await writeFile(path.join(dir, 'assets/icon.svg'), svg);
    const archive = path.join(dir, '..', `${path.basename(dir)}.zip`);
    await writeFile(archive, buildZip([{name:'aitab.manifest.json',data:manifest},{name:'index.html',data:html},{name:'assets/icon.svg',data:svg}]));
    const zipped = run(archive), directory = run(dir);
    assert.equal(zipped.status, 0); assert.equal(directory.status, 0);
    assert.deepEqual(directory.report, zipped.report);
  } finally { await rm(path.join(dir, '..', `${path.basename(dir)}.zip`), {force:true}); await rm(dir, {recursive:true, force:true}); }
});
test('directory input rejects unsupported files and symlinks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aitab-check-'));
  try {
    await writeFile(path.join(dir,'aitab.manifest.json'),JSON.stringify({schemaVersion:1,appId:'sample.app',kind:'app',name:'Sample',version:'1.0.0',entry:'index.html',devices:{desktop:'window'}}));
    await writeFile(path.join(dir,'index.html'),'<!doctype html><title>Sample</title>');
    await writeFile(path.join(dir, 'bad.exe'), 'no');
    let result = run(dir); assert.equal(result.status, 1); assert.equal(result.report.errors[0].code, 'FILE_TYPE_NOT_ALLOWED');
    await rm(path.join(dir, 'bad.exe'));
    await symlink(dir, path.join(dir, 'linked-dir'), process.platform === 'win32' ? 'junction' : 'dir');
    result = run(dir); assert.equal(result.status, 1); assert.equal(result.report.errors[0].code, 'DIRECTORY_SYMLINK');
  } finally { await rm(dir, {recursive:true, force:true}); }
});

test('upload and downloadable checker agree on rejected packages and warning-only code', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aitab-verdict-'));
  try {
    for (const [name, overrides, extra, expected] of [
      ['permission', {permissions:['storage.read']}, [], 'PERMISSIONS_NOT_USED'],
      ['display', {devices:{tablet:'page'}}, [], 'MANIFEST_DISPLAY'],
      ['type', {}, [{name:'notes.txt',data:'Notes'}], 'FILE_TYPE_NOT_ALLOWED'],
      ['second-entry', {}, [{name:'about.html',data:'<title>About</title>'}], 'HTML_COUNT'],
      ['missing-entry', {entry:'missing.html'}, [], 'ENTRY_MISSING'],
      ['reserved-directory', {}, [{name:'__aitab/example.json',data:'{}'}], 'ZIP_RESERVED_PATH'],
      ['external-stylesheet', {}, [{name:'app.css',data:'@import "https://example.invalid/theme.css";'}], 'PACKAGE_EXTERNAL_LINKS'],
      ['inline-script', {}, [{name:'art.svg',data:'<svg><script>/* empty */</script></svg>'}], 'INLINE_SCRIPT'],
      ['inline-event', {}, [{name:'art.svg',data:'<svg onload=""/> '}], 'INLINE_EVENT'],
      ['javascript-url', {}, [{name:'art.svg',data:'<svg><a href="javascript:"/></svg>'}], 'JAVASCRIPT_URL'],
      ['warning', {}, [{name:'guide.js',data:'// localStorage is unavailable here'}], null],
    ]) {
      const bytes = buildZip([{name:'aitab.manifest.json',data:manifest(overrides)}, {name:'index.html',data:'<title>Example</title>'}, ...extra]);
      const input = path.join(dir, name+'.zip');
      await writeFile(input, bytes);
      const local = run(input);
      if (expected) {
        assert.throws(() => assertInspectable(inspectPackage(bytes)), {code:expected});
        assert.equal(local.status,1,name);
        assert.equal(local.report.errors[0].code,expected,name);
      } else {
        const uploaded = assertInspectable(inspectPackage(bytes));
        assert.equal(local.status,0,name);
        assert.ok(uploaded.warnings.some(w=>w.path==='guide.js'));
        assert.deepEqual(local.report.warnings,uploaded.warnings);
      }
    }
  } finally { await rm(dir, {recursive:true, force:true}); }
});
