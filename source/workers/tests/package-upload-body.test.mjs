import test from 'node:test';
import assert from 'node:assert/strict';
import {ReadableStream} from 'node:stream/web';
import {spawnSync} from 'node:child_process';
import {mkdtemp, writeFile, appendFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectPackage, assertInspectable} from '../src/packages/inspect.mjs';
import {MAX_PACKAGE_BYTES} from '../src/packages/size.mjs';
import {readPackageBody} from '../src/packages/upload-body.mjs';
import {buildZip,manifest} from '../../../tools/p8-package.mjs';

test('upload and local checker agree on an exact-limit ZIP and one byte over', async t => {
  const archive = padding => buildZip([
    {name:'aitab.manifest.json', data:manifest()},
    {name:'index.html', data:'<title>Fixture</title>'},
    {name:'assets/padding.png', data:padding},
  ]);
  const bytes = archive(Buffer.alloc(MAX_PACKAGE_BYTES - archive(Buffer.alloc(0)).length));
  assert.equal(bytes.length, MAX_PACKAGE_BYTES);
  const request = new Request('http://localhost/upload', {method:'PUT', body:bytes,
    headers:{'Content-Length':String(bytes.length)}});
  const accepted = await readPackageBody(request);
  assert.ok(accepted.equals(bytes));
  assertInspectable(inspectPackage(accepted));

  const dir = await mkdtemp(path.join(tmpdir(), 'aitab-package-'));
  t.after(() => rm(dir, {force:true, recursive:true}));
  const file = path.join(dir, 'candidate.zip');
  const checker = fileURLToPath(new URL('../../../tools/aitab-check.mjs', import.meta.url));
  const check = status => {
    const run = spawnSync(process.execPath, [checker, file], {encoding:'utf8'});
    assert.equal(run.status, status, run.stderr || run.stdout);
    return JSON.parse(run.stdout);
  };
  await writeFile(file, bytes);
  assert.equal(check(0).ok, true);
  await appendFile(file, Buffer.from([0]));
  assert.equal(check(1).errors[0].code, 'PACKAGE_TOO_LARGE');
});

test('upload body rejects one byte over the limit and cancels the stream', async () => {
  let cancelled = false;
  const request = new Request('http://localhost/upload', {
    method:'POST',
    body:new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.alloc(MAX_PACKAGE_BYTES));
        controller.enqueue(Buffer.from([0]));
      },
      cancel() { cancelled = true; },
    }),
    duplex:'half',
  });
  await assert.rejects(readPackageBody(request), {status:413, code:'PACKAGE_TOO_LARGE'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
});

test('declared oversize is rejected before accessing the body', async () => {
  const request = {
    headers:new Headers({'Content-Length':String(MAX_PACKAGE_BYTES + 1)}),
    get body() { assert.fail('oversize declaration must not touch the body'); },
  };
  await assert.rejects(readPackageBody(request), {status:413, code:'PACKAGE_TOO_LARGE'});
});
