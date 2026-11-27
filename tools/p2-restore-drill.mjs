// P2-09 restore drill: dump the isolated database, restore it into a fresh
// database, and compare table-by-table row counts plus content checksums.
//
// The check is the restore result, not the dump exit code: a backup that cannot
// be read back is not a backup.
//
// Usage: node tools/p2-restore-drill.mjs [--container aitab-v3-pg] [--db aitab_v3] [--target aitab_v3_restore]
import {spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const container = arg('container', 'aitab-v3-pg');
const source = arg('db', 'aitab_v3');
const target = arg('target', 'aitab_v3_restore');

const docker = (args, opts = {}) => spawnSync('docker', args, {encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...opts});
const psql = (db, sql) => {
  const r = docker(['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql]);
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};

const tables = psql(source, `
  SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'aitab_lite' AND table_type = 'BASE TABLE'
   ORDER BY table_name
`).split('\n').filter(Boolean);

const fingerprint = (db) => {
  const out = {};
  for (const t of tables) {
    const row = psql(db, `
      SELECT count(*)::text || '|' || COALESCE(md5(string_agg(x::text, ',' ORDER BY x::text)), 'empty')
        FROM aitab_lite.${t} x
    `);
    out[t] = row;
  }
  return out;
};

const work = mkdtempSync(path.join(tmpdir(), 'p2-drill-'));
const dumpPath = path.join(work, 'aitab_v3.dump');

console.log(`演练开始 ${new Date().toISOString()}`);
const startedAt = Date.now();

// 1. dump
const dump = docker(['exec', container, 'pg_dump', '-U', 'postgres', '-Fc', '-f', '/tmp/p2.dump', source]);
if (dump.status !== 0) {
  console.error('pg_dump failed:', (dump.stderr || '').trim());
  process.exit(1);
}
const sizeFetch = docker(['exec', container, 'sh', '-c', 'wc -c < /tmp/p2.dump']);
const dumpBytes = Number((sizeFetch.stdout || '0').trim());
const copy = docker(['cp', `${container}:/tmp/p2.dump`, dumpPath]);
if (copy.status !== 0) {
  console.error('copy failed:', (copy.stderr || '').trim());
  process.exit(1);
}
const dumpedAt = Date.now();
console.log(`备份完成 ${dumpBytes} 字节，耗时 ${dumpedAt - startedAt}ms`);

// 2. fresh target database
psql('postgres', `DROP DATABASE IF EXISTS ${target}`);
psql('postgres', `CREATE DATABASE ${target}`);

// 3. restore
const restoredAt0 = Date.now();
const restore = docker(['exec', container, 'pg_restore', '-U', 'postgres', '-d', target, '--no-owner', '/tmp/p2.dump']);
if (restore.status !== 0) {
  // pg_restore reports non-zero on warnings; surface the output but continue to
  // the comparison, which is the actual pass/fail signal.
  const out = (restore.stderr || '').trim();
  if (out) console.log(`pg_restore 输出：${out.split('\n').slice(0, 6).join(' | ')}`);
}
const restoredAt = Date.now();
console.log(`还原完成，耗时 ${restoredAt - restoredAt0}ms`);

// 4. compare
const before = fingerprint(source);
const after = fingerprint(target);
const mismatches = [];
for (const t of tables) {
  if (before[t] !== after[t]) mismatches.push(`${t}: ${before[t]} -> ${after[t]}`);
}

const rowTotals = (fp) => Object.values(fp).map((v) => Number(v.split('|')[0])).reduce((a, b) => a + b, 0);
const finishedAt = Date.now();

console.log(`演练结束 ${new Date().toISOString()}`);
console.log(JSON.stringify({
  tables: tables.length,
  rows: rowTotals(before),
  dumpBytes,
  dumpMs: dumpedAt - startedAt,
  restoreMs: restoredAt - restoredAt0,
  totalMs: finishedAt - startedAt,
  mismatches,
  ok: mismatches.length === 0,
}, null, 2));

// Keep the dump as drill evidence.
console.log(`备份文件：${dumpPath}（${statSync(dumpPath).size} 字节）`);

if (mismatches.length) process.exitCode = 1;
else rmSync(dumpPath, {force: true});
