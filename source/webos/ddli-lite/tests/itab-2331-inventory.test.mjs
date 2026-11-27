import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyItab2331Inventory,ITAB_2331_FILE_COUNT} from '../src/itab-2331-inventory.mjs';
const inventory = JSON.parse(await readFile(new URL('../../../../artifacts/itab-2.3.31/original-inventory.json',import.meta.url),'utf8'));

test('reviewed 2.3.31 inventory is pinned independently of the mutable inventory file', () => {
  assert.equal(ITAB_2331_FILE_COUNT,593);
  assert.deepEqual(verifyItab2331Inventory(inventory),inventory);
  for (const mutate of [
    x=>x.files[0].sha256='0'.repeat(64),
    x=>x.files[0].bytes++,
    x=>x.files[0].path='substituted.js',
    x=>x.files.pop(),
    x=>x.files.push(x.files[0]),
    x=>x.files[1]=x.files[0],
    x=>x.version='2.3.13',
    x=>x.entry='index.html',
  ]) {
    const changed=structuredClone(inventory);mutate(changed);
    assert.throws(()=>verifyItab2331Inventory(changed),/ITAB_2331_INPUT_REJECTED/);
  }
});

test('canonical verification accepts JSON field order but returns a detached verified snapshot', () => {
  const reordered={files:inventory.files.map(({path,bytes,sha256})=>({sha256,bytes,path})),entry:inventory.entry,version:inventory.version};
  const verified=verifyItab2331Inventory(reordered);
  assert.deepEqual(verified,inventory);
  reordered.files[0].sha256='f'.repeat(64);
  assert.deepEqual(verified,inventory);
});
