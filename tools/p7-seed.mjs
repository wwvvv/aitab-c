// P7 fixtures: published product prices for the two catalogue apps, plus one
// published AI price.
//
// Prices are versioned rows. The seed publishes version 1 and leaves it alone on
// every re-run, so a test that posts an order always prices against the same
// version.
//
// Usage: node tools/p7-seed.mjs [--container aitab-v3-pg] [--db aitab_v3]
import {spawnSync} from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

const sql = `
INSERT INTO aitab_lite.commerce_prices
  (price_id, app_id, sku, currency, amount_minor, entitlement_kind,
   entitlement_feature, entitlement_quantity, period_days, version, published)
VALUES
  ('price-reader-pro',   'fixture.reader', 'reader.pro',  'CNY',  990, 'lifetime', 'reader.pro',        1,       0, 1, true),
  ('price-reader-aipack','fixture.reader', 'ai.pack',     'CNY', 1000, 'quota',    'ai.budget',   5000000,       0, 1, true),
  ('price-puzzle-hint',  'fixture.puzzle', 'puzzle.hint', 'CNY',  300, 'quota',    'puzzle.hint',      50,       0, 1, true)
ON CONFLICT (app_id, sku, version) DO NOTHING;

INSERT INTO aitab_lite.ai_prices
  (price_id, model, version, currency, input_micro_per_mtok, output_micro_per_mtok, published)
VALUES
  ('aip-test-small-1', 'test-model-small', 1, 'CNY', 2000000, 6000000, true)
ON CONFLICT (model, version) DO NOTHING;
`;

const result = spawnSync(
  'docker',
  ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-q'],
  {input: sql, encoding: 'utf8'},
);

if (result.status !== 0) {
  console.error((result.stderr || '').trim());
  process.exit(1);
}

const check = spawnSync(
  'docker',
  ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc',
    `SELECT (SELECT count(*) FROM aitab_lite.commerce_prices WHERE published)
          || '/' || (SELECT count(*) FROM aitab_lite.ai_prices WHERE published)`],
  {encoding: 'utf8'},
);

console.log(JSON.stringify({seeded: true, published: (check.stdout || '').trim()}, null, 2));
