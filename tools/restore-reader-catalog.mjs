import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const catalogFile = path.join(root, 'artifacts/upgrade-public-catalog-20261104.json');
const container = 'ddlitab-reader-db';
const database = 'ddli_lite_reader_preview';
const user = 'ddli_reader_admin';

function psql(sql, stdinData) {
  const args = ['exec', '-i', container, 'psql', '-U', user, '-d', database, '-v', 'ON_ERROR_STOP=1'];
  if (sql) {
    args.push('-c', sql);
  }
  const res = spawnSync('docker', args, {
    input: stdinData,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120000,
  });
  if (res.status !== 0) {
    throw new Error(`psql execution failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

async function main() {
  console.log(`[1/4] Loading catalog archive from ${catalogFile}...`);
  const raw = await fs.readFile(catalogFile, 'utf8');
  const catalog = JSON.parse(raw);

  const { public_websites, public_wallpapers, public_widgets } = catalog.tables;
  console.log(`Found ${public_websites.length} websites, ${public_wallpapers.length} wallpapers, ${public_widgets.length} widgets.`);

  console.log('[2/4] Checking existing database counts...');
  const beforeCounts = psql(`
    SELECT
      (SELECT count(*) FROM aitab_lite.public_websites) AS websites,
      (SELECT count(*) FROM aitab_lite.public_wallpapers) AS wallpapers,
      (SELECT count(*) FROM aitab_lite.public_widgets) AS widgets,
      (SELECT count(*) FROM aitab_lite.public_widgets WHERE published=true) AS published_widgets;
  `);
  console.log('Before counts:\n' + beforeCounts);

  console.log('[3/4] Importing public tables into reader preview database...');

  // 1. Websites
  console.log('Importing public_websites...');
  const websitesSql = `
    INSERT INTO aitab_lite.public_websites
    SELECT * FROM jsonb_populate_recordset(NULL::aitab_lite.public_websites, $BATCH$${JSON.stringify(public_websites)}$BATCH$::jsonb)
    ON CONFLICT (id) DO NOTHING;
  `;
  psql(null, websitesSql);

  // 2. Wallpapers
  console.log('Importing public_wallpapers...');
  const wallpapersSql = `
    INSERT INTO aitab_lite.public_wallpapers
    SELECT * FROM jsonb_populate_recordset(NULL::aitab_lite.public_wallpapers, $BATCH$${JSON.stringify(public_wallpapers)}$BATCH$::jsonb)
    ON CONFLICT (id) DO NOTHING;
  `;
  psql(null, wallpapersSql);

  // 3. Widgets (preserving the existing reader widget)
  console.log('Importing public_widgets...');
  const widgetsSql = `
    INSERT INTO aitab_lite.public_widgets
      (id, original, name, description, icon, categories, sort_order, published, recommended, review_note, requires_login, tier)
    SELECT id, original, name, description, icon, categories, sort_order, published, recommended, review_note,
      COALESCE(requires_login, false), COALESCE(tier, 'free')
    FROM jsonb_populate_recordset(NULL::aitab_lite.public_widgets, $BATCH$${JSON.stringify(public_widgets)}$BATCH$::jsonb)
    ON CONFLICT (id) DO NOTHING;
  `;
  psql(null, widgetsSql);

  console.log('[4/4] Verifying imported data...');
  const afterCounts = psql(`
    SELECT
      (SELECT count(*) FROM aitab_lite.public_websites) AS websites,
      (SELECT count(*) FROM aitab_lite.public_wallpapers) AS wallpapers,
      (SELECT count(*) FROM aitab_lite.public_widgets) AS widgets,
      (SELECT count(*) FROM aitab_lite.public_widgets WHERE published=true) AS published_widgets;
  `);
  console.log('After counts:\n' + afterCounts);

  // Verify reader widget is still present
  const readerCheck = psql(`
    SELECT id, name, published, recommended FROM aitab_lite.public_widgets WHERE id='00000000000000000000dd11';
  `);
  console.log('Reader widget intact:\n' + readerCheck);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
