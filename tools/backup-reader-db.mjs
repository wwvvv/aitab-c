import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const backupDir = path.join(root, 'runtime/reader-preview/backups');
const container = 'ddlitab-reader-db';
const database = 'ddli_lite_reader_preview';
const user = 'ddli_reader_admin';

async function main() {
  await fs.mkdir(backupDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `reader-preview-${timestamp}.dump`;
  const target = path.join(backupDir, filename);

  console.log(`Starting pg_dump from container ${container} (${database})...`);
  const res = spawnSync('docker', [
    'exec', container,
    'pg_dump',
    '-U', user,
    '-d', database,
    '-Fc',
    '--no-owner',
    '--no-acl'
  ], {
    encoding: 'buffer',
    maxBuffer: 128 * 1024 * 1024,
    timeout: 60000
  });

  if (res.status !== 0) {
    throw new Error(`pg_dump failed (exit code ${res.status}): ${res.stderr ? res.stderr.toString() : ''}`);
  }

  const dumpBytes = res.stdout;
  if (!dumpBytes || dumpBytes.length === 0) {
    throw new Error('pg_dump returned empty output');
  }

  await fs.writeFile(target, dumpBytes);
  const sha256 = createHash('sha256').update(dumpBytes).digest('hex');

  console.log(JSON.stringify({
    passed: true,
    target: path.relative(root, target),
    bytes: dumpBytes.length,
    sha256
  }, null, 2));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
