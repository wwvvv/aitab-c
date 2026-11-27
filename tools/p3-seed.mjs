// P3 fixtures: two catalogue entries (one app, one game) with releases and a
// mix of verified/unverified device targets, plus one invitation-only app.
//
// Idempotent: every INSERT is ON CONFLICT DO NOTHING, so re-running never
// duplicates a row or resets a quota.
//
// Usage: node tools/p3-seed.mjs [--container aitab-v3-pg] [--db aitab_v3]
import {spawnSync} from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

const OWNER_APP = 'fixture.reader';
const OWNER_GAME = 'fixture.puzzle';
const PRIVATE_APP = 'fixture.beta';

// These are catalogue fixtures, not accounts. `members` requires a password_hash
// whenever a username is set, so each row carries a well-formed argon2 string
// whose preimage no one holds: the rows exist for ownership and library checks
// and can never be logged into.
const UNUSABLE_HASH = "'$argon2id$v=19$m=19456,t=2,p=1$Zml4dHVyZXNhbHQwMDAw$" +
  'Zml4dHVyZWRpZ2VzdDAwMDAwMDAwMDAwMDAwMDAwMDAwMDA' + "'";

const sql = `
INSERT INTO aitab_lite.members (id, username, nickname, email, password_hash)
VALUES
  ('11111111-1111-4111-8111-111111111111','fixture_creator','Fixture Creator','fixture@aitab.test',${UNUSABLE_HASH}),
  ('22222222-2222-4222-8222-222222222222','fixture_player','Fixture Player','player@aitab.test',${UNUSABLE_HASH})
ON CONFLICT (id) DO NOTHING;

INSERT INTO aitab_lite.catalog_apps
  (app_id, kind, name, summary, description, icon_url, cover_url, tags, visibility, developer_id, status, sort_order)
VALUES
  ('${OWNER_APP}','app','Fixture Reader','本地优先的阅读器','分页、书签与离线阅读。','/ddli.cn/app-icons/reader.webp','/ddli.cn/app-covers/reader.webp',ARRAY['reader','productivity'],'public','11111111-1111-4111-8111-111111111111','published',10),
  ('${OWNER_GAME}','game','Fixture Puzzle','方块拼图小游戏','关卡制拼图，支持触屏。','/ddli.cn/app-icons/games.webp','/ddli.cn/app-covers/games.webp',ARRAY['game','puzzle'],'public','11111111-1111-4111-8111-111111111111','published',20),
  ('${PRIVATE_APP}','game','Fixture Beta','受邀测试版本','仅通过邀请访问。','/ddli.cn/app-icons/games.webp','','{"game","beta"}','invitation','11111111-1111-4111-8111-111111111111','published',30)
ON CONFLICT (app_id) DO NOTHING;

INSERT INTO aitab_lite.catalog_releases (release_id, app_id, version, channel, status, artifact_hash, published_at)
VALUES
  ('rel-reader-1','${OWNER_APP}','1.0.0','stable','published',repeat('a',64), now()),
  ('rel-puzzle-1','${OWNER_GAME}','1.0.0','stable','published',repeat('b',64), now()),
  ('rel-beta-1','${PRIVATE_APP}','0.9.0','beta','published',repeat('c',64), now())
ON CONFLICT (release_id) DO NOTHING;

-- The reader declares all three devices and all three are verified.
-- The puzzle declares mobile but has NOT verified it: its mobile icon must not
-- render, which is exactly what P3-03 checks.
INSERT INTO aitab_lite.catalog_targets (release_id, device, display, verified, evidence)
VALUES
  ('rel-reader-1','desktop','window',true,'P1 baseline screenshot'),
  ('rel-reader-1','tablet','page',true,'tablet viewport 1024x768'),
  ('rel-reader-1','mobile','viewport-fullscreen',true,'P1 mobile 390x844'),
  ('rel-puzzle-1','desktop','fullscreen',true,'desktop canvas fullscreen'),
  ('rel-puzzle-1','mobile','viewport-fullscreen',false,'pending device run')
ON CONFLICT (release_id, device) DO NOTHING;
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
    `SELECT count(*) FROM aitab_lite.catalog_apps`],
  {encoding: 'utf8'},
);

console.log(JSON.stringify({seeded: true, apps: Number((check.stdout || '0').trim())}, null, 2));
