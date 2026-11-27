import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const backupDir = path.join(root, 'runtime/reader-preview/backups');
const container = 'ddlitab-reader-db';
const database = 'ddli_lite_reader_preview';
const user = 'ddli_reader_admin';

async function main() {
  let file = process.argv[2];
  if (!file) {
    const entries = await fs.readdir(backupDir);
    const dumps = entries.filter(e => e.endsWith('.dump')).sort();
    if (dumps.length === 0) {
      throw new Error(`No dump files found in ${backupDir}`);
    }
    file = path.join(backupDir, dumps[dumps.length - 1]);
  } else if (!path.isAbsolute(file)) {
    file = path.resolve(root, file);
  }

  console.log(`Restoring database from ${file}...`);
  const dumpBuffer = await fs.readFile(file);

  const res = spawnSync('docker', [
    'exec', '-i', container,
    'pg_restore',
    '-U', user,
    '-d', database,
    '--clean',
    '--if-exists',
    '--no-owner',
    '--no-acl'
  ], {
    input: dumpBuffer,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    timeout: 120000
  });

  if (res.status !== 0 && res.status !== 1) { // 1 may be warnings about drop if-exists
    throw new Error(`pg_restore failed (exit code ${res.status}): ${res.stderr}`);
  }
  // Re-apply correct ownership and runtime role privileges after schema recreation
  const grantSql = `
    BEGIN;
    ALTER SCHEMA aitab_lite OWNER TO ddli_reader_owner;
    DO $$
    DECLARE
        r RECORD;
    BEGIN
        FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'aitab_lite') LOOP
            EXECUTE 'ALTER TABLE aitab_lite.' || quote_ident(r.tablename) || ' OWNER TO ddli_reader_owner';
        END LOOP;
    END $$;
    GRANT USAGE ON SCHEMA aitab_lite TO ddli_reader_runtime;
    GRANT SELECT, INSERT ON aitab_lite.members TO ddli_reader_runtime;
    GRANT UPDATE (disabled, password_hash) ON aitab_lite.members TO ddli_reader_runtime;
    GRANT SELECT, INSERT ON aitab_lite.sessions TO ddli_reader_runtime;
    GRANT UPDATE (revoked) ON aitab_lite.sessions TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON aitab_lite.login_buckets TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.documents TO ddli_reader_runtime;
    GRANT SELECT ON aitab_lite.schema_version TO ddli_reader_runtime;
    GRANT SELECT ON aitab_lite.administrators TO ddli_reader_runtime;
    GRANT SELECT, UPDATE ON aitab_lite.site_settings TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.notes_state TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.notes_v2 TO ddli_reader_runtime;
    GRANT SELECT, INSERT ON aitab_lite.notes_receipts TO ddli_reader_runtime;
    GRANT SELECT, INSERT, DELETE ON aitab_lite.history_snapshots TO ddli_reader_runtime;
    GRANT SELECT, INSERT ON aitab_lite.history_receipts TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.public_websites TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.public_wallpapers TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE ON aitab_lite.public_widgets TO ddli_reader_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON aitab_lite.reader_books TO ddli_reader_runtime;
    GRANT SELECT ON aitab_lite.schema_migrations TO ddli_reader_runtime;
    COMMIT;
  `;
  const grantRes = spawnSync('docker', ['exec', '-i', container, 'psql', '-U', user, '-d', database], {
    input: grantSql,
    encoding: 'utf8'
  });
  if (grantRes.status !== 0) {
    throw new Error(`Failed to grant runtime privileges: ${grantRes.stderr || grantRes.stdout}`);
  }

  const countsRes = spawnSync('docker', [
    'exec', container,
    'psql',
    '-U', user,
    '-d', database,
    '-c', `
      SELECT
        (SELECT count(*) FROM aitab_lite.public_websites) AS websites,
        (SELECT count(*) FROM aitab_lite.public_wallpapers) AS wallpapers,
        (SELECT count(*) FROM aitab_lite.public_widgets) AS widgets,
        (SELECT count(*) FROM aitab_lite.public_widgets WHERE published=true) AS published_widgets;
    `
  ], { encoding: 'utf8' });

  console.log('Restored table counts:\n' + countsRes.stdout.trim());
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
