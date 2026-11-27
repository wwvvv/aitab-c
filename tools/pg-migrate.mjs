// Idempotent PostgreSQL migration runner for the platform baseline.
// Applies schema.sql plus migrations/*.sql once each, records a checksum, and
// refuses to continue when an already-applied file has changed.
//
// Zero npm dependencies: every statement goes through `docker exec psql`, so the
// runner works without a host psql client.
import {createHash} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
const container = args.container || 'aitab-v3-pg';
const database = args.db || 'aitab_v3';
const user = args.user || 'postgres';
const schemaDir = path.join(root, args['schema-dir'] || 'source/webos/ddli-lite');

function psql(sql, {single = false, quiet = true} = {}) {
  const flags = ['exec', '-i', container, 'psql', '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1'];
  if (quiet) flags.push('-q');
  // Tuples only, unaligned: query results parse without headers or padding.
  flags.push('-tA');
  if (single) flags.push('-1');
  const result = spawnSync('docker', flags, {input: sql, encoding: 'utf8'});
  if (result.status !== 0) {
    const detail = (result.stderr || '').trim().split('\n').slice(0, 4).join(' | ');
    throw new Error(`psql failed: ${detail || 'exit ' + result.status}`);
  }
  return result.stdout;
}

// Migration files wrap themselves in BEGIN/COMMIT. The runner owns the
// transaction so a file plus its ledger row commit together.
function stripTransaction(sql) {
  return sql
    .split('\n')
    .filter((line) => !/^\s*(BEGIN|COMMIT|START TRANSACTION)\s*;\s*$/i.test(line))
    .join('\n');
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

psql(`CREATE TABLE IF NOT EXISTS public.aitab_migrations(
  filename text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);`);

const applied = new Map(
  psql(`SELECT filename || ' ' || checksum FROM public.aitab_migrations ORDER BY filename;`)
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [name, sum] = line.split(' ');
      return [name, sum];
    }),
);

const files = [{name: '000-schema.sql', file: path.join(schemaDir, 'schema.sql')}];
for (const entry of (await readdir(path.join(schemaDir, 'migrations'))).sort()) {
  if (entry.endsWith('.sql')) files.push({name: entry, file: path.join(schemaDir, 'migrations', entry)});
}

const report = {applied: [], skipped: [], drift: []};
for (const {name, file} of files) {
  const sql = await readFile(file, 'utf8');
  const sum = sha256(sql);
  const previous = applied.get(name);
  if (previous) {
    if (previous === sum) report.skipped.push(name);
    else report.drift.push(name);
    continue;
  }
  const body = stripTransaction(sql);
  const ledger =
    `INSERT INTO public.aitab_migrations(filename,checksum) VALUES('${name}','${sum}');`;
  psql(`${body}\n${ledger}\n`, {single: true});
  report.applied.push(name);
}

const tables = psql(
  `SELECT count(*) FROM information_schema.tables WHERE table_schema='aitab_lite';`,
).trim();

console.log(JSON.stringify({...report, tables: Number(tables), total: files.length}, null, 2));
if (report.drift.length) {
  console.error(`Checksum drift: ${report.drift.join(', ')}`);
  process.exitCode = 1;
}
