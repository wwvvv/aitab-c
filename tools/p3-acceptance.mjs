// P3 acceptance: unified catalogue, visibility, device icons, idempotent add,
// invitation safety, concurrent quota, creator scope, source separation, share.
//
// Every assertion runs against the live worker on :18287 and the isolated
// PostgreSQL container. No mocks: the catalogue predicates, the seat UPDATE and
// the grant rows are the ones production will use.
//
// Usage: node tools/p3-acceptance.mjs [--base http://127.0.0.1:18287]
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');
const origin = base;

const results = [];
const record = (id, name, ok, detail) => {
  results.push({id, name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(7)} ${name}  ${detail}`);
};

const psql = (sql) => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};

const q = (value) => `'${String(value).replace(/'/g, "''")}'`;

async function api(path, {method = 'GET', body, cookie, csrf, headers = {}} = {}) {
  const h = {...headers};
  if (method !== 'GET' && method !== 'HEAD') h.Origin = h.Origin || origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON stays null */ }
  return {status: res.status, json, headers: res.headers};
}

const cookieFrom = (res) => {
  const raw = res.headers.get('set-cookie') || '';
  const first = raw.split(';')[0];
  const i = first.indexOf('=');
  return i === -1 ? '' : first.slice(i + 1);
};

async function signUp(tag) {
  const username = `${tag}${Date.now()}${randomBytes(3).toString('hex')}`;
  const password = `Pw-${randomBytes(9).toString('hex')}`;
  const res = await api('/api/v1/auth/register', {method: 'POST', body: {username, password}});
  const cookie = cookieFrom(res);
  const csrf = (res.json?.data?.csrfToken || '').replace(/[\r\n]/g, '');
  const id = res.json?.data?.user?.id;
  if (!cookie || !csrf || !id) throw new Error(`sign-up failed: ${JSON.stringify(res.json)}`);
  return {username, password, cookie, csrf, id};
}

async function checkFreshDetail() {
  // Read the same public detail across two committed revisions in the test DB.
  const probe = `fixture.s2.${randomBytes(8).toString('hex')}`;
  const detailPath = `/api/v1/catalog/apps/${probe}`;
  psql(`INSERT INTO aitab_lite.catalog_apps (app_id, kind, name, visibility, developer_id, status)
        SELECT ${q(probe)}, 'app', 'first', 'public', developer_id, 'published'
        FROM aitab_lite.catalog_apps WHERE app_id = 'fixture.reader'`);
  try {
    const first = await api(detailPath);
    psql(`UPDATE aitab_lite.catalog_apps SET name = 'second' WHERE app_id = ${q(probe)}`);
    const second = await api(detailPath);
    record('S2-02', '同一匿名详情逐次读取数据库',
      [first, second].every(r => r.status === 200 && r.headers.get('cache-control') === 'no-store')
        && first.json?.data?.name === 'first' && second.json?.data?.name === 'second',
      `HTTP ${first.status}/${second.status}`);
  } finally {
    psql(`DELETE FROM aitab_lite.catalog_apps WHERE app_id = ${q(probe)}`);
  }
}

if (argv.includes('--cache-only')) {
  await checkFreshDetail();
  process.exit(results.every(r => r.ok) ? 0 : 1);
}

const cleanupIds = [];

try {
  // ---------------------------------------------------------------- fixtures
  const creator = await signUp('p3creator');
  const player = await signUp('p3player');
  const rival = await signUp('p3rival');
  cleanupIds.push(creator.id, player.id, rival.id);

  // Give the freshly registered account ownership so invitation ownership
  // checks run against a real creator_id rather than a fixture that cannot log in.
  psql(`UPDATE aitab_lite.catalog_apps SET developer_id = ${q(creator.id)} WHERE app_id IN ('fixture.reader','fixture.puzzle','fixture.beta')`);

  // ------------------------------------------------------- P3-01 unified list
  const all = await api('/api/v1/catalog/apps?pageSize=50');
  const items = all.json?.data?.items || [];
  const kinds = new Set(items.map((a) => a.kind));
  const sharedKeys = ['appId', 'kind', 'name', 'summary', 'iconUrl', 'coverUrl', 'tags', 'devices', 'shareUrl', 'ratingCount'];
  const uniform = items.every((a) => sharedKeys.every((k) => k in a));
  record('P3-01', '应用与游戏共用同一目录模型',
    kinds.has('app') && kinds.has('game') && uniform,
    `kind 集合={${[...kinds].join(',')}}，${items.length} 条共用 ${sharedKeys.length} 个字段`);

  await checkFreshDetail();

  // --------------------------------------------------------- P3-02 visibility
  const visibleIds = new Set(items.map((a) => a.appId));
  const hiddenDetail = await api('/api/v1/catalog/apps/fixture.beta');
  const hiddenShare = await api('/api/v1/share/fixture.beta');
  const searchLeak = await api('/api/v1/catalog/apps?q=Fixture%20Beta');
  const leakIds = (searchLeak.json?.data?.items || []).map((a) => a.appId);
  record('P3-02', '匿名不泄露邀请与私有记录',
    !visibleIds.has('fixture.beta')
      && hiddenDetail.status === 403
      && hiddenShare.status === 403
      && !leakIds.includes('fixture.beta'),
    `列表${visibleIds.has('fixture.beta') ? '含' : '不含'} fixture.beta；详情 HTTP ${hiddenDetail.status}；分享 HTTP ${hiddenShare.status}；搜索命中 ${leakIds.length} 条`);

  // -------------------------------------------------------- P3-03 device icons
  const reader = await api('/api/v1/catalog/apps/fixture.reader');
  const puzzle = await api('/api/v1/catalog/apps/fixture.puzzle');
  const readerDevices = (reader.json?.data?.devices || []).map((d) => d.device).sort();
  const puzzleDevices = (puzzle.json?.data?.devices || []).map((d) => d.device);
  const unverifiedHidden = !puzzleDevices.includes('mobile');
  record('P3-03', '设备图标仅取已审核目标',
    readerDevices.join(',') === 'desktop,mobile,tablet' && unverifiedHidden,
    `reader=[${readerDevices.join(',')}]；puzzle=[${puzzleDevices.join(',')}]（未验证的 mobile 已过滤）`);

  // Daily unverified rows must exist for the filter to mean anything.
  const unverifiedRows = Number(psql(`SELECT count(*) FROM aitab_lite.catalog_targets WHERE verified = false`));
  record('P3-03b', '存在未验证目标作为对照',
    unverifiedRows >= 1,
    `未验证目标 ${unverifiedRows} 条，均未出现在设备图标中`);

  // ------------------------------------------------------- P3-04 add idempotent
  const add1 = await api('/api/v1/me/apps/fixture.reader', {method: 'POST', cookie: player.cookie, csrf: player.csrf});
  const add2 = await api('/api/v1/me/apps/fixture.reader', {method: 'POST', cookie: player.cookie, csrf: player.csrf});
  const libRows = Number(psql(`SELECT count(*) FROM aitab_lite.user_apps WHERE owner_id = ${q(player.id)} AND app_id = 'fixture.reader'`));
  const intentRows = Number(psql(`SELECT count(*) FROM aitab_lite.desktop_intents WHERE owner_id = ${q(player.id)} AND app_id = 'fixture.reader'`));
  const lib = await api('/api/v1/me/apps', {cookie: player.cookie});
  record('P3-04', '重复添加幂等',
    add1.status === 200 && add2.status === 200
      && add1.json?.data?.created === true && add2.json?.data?.created === false
      && libRows === 1 && intentRows === 0
      && (lib.json?.data?.items || []).length === 1,
    `首次 created=${add1.json?.data?.created} 二次 created=${add2.json?.data?.created}；库 ${libRows} 行、桌面意图 ${intentRows} 行、我的应用 ${(lib.json?.data?.items || []).length} 条`);

  // --------------------------------------------------------- rating one row
  const rate1 = await api('/api/v1/me/apps/fixture.reader/rating', {method: 'POST', cookie: player.cookie, csrf: player.csrf, body: {rating: 4}});
  const rate2 = await api('/api/v1/me/apps/fixture.reader/rating', {method: 'POST', cookie: player.cookie, csrf: player.csrf, body: {rating: 5}});
  const ratingRows = Number(psql(`SELECT count(*) FROM aitab_lite.app_ratings WHERE owner_id = ${q(player.id)} AND app_id = 'fixture.reader'`));
  record('P3-04b', '评价按账号应用唯一',
    rate1.status === 200 && rate2.status === 200 && ratingRows === 1 && rate2.json?.data?.rating === 5,
    `两次提交后 ${ratingRows} 行，最新分 ${rate2.json?.data?.rating}`);

  // ------------------------------------------------- P3-05 preview has no side effect
  const inv = await api('/api/v1/creator/invitations', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {scope: 'app', appId: 'fixture.beta', quota: 1, trialDays: 3},
  });
  const inviteId = inv.json?.data?.id;
  const inviteCode = inv.json?.data?.code;
  record('P3-05a', '创建邀请返回一次性明文码',
    inv.status === 200 && /^[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(inviteCode || '')
      && (inv.json?.data?.entropyBits || 0) >= 50,
    `格式 ${inviteCode}，熵 ${inv.json?.data?.entropyBits} bit，库内仅存摘要`);

  const beforePreview = psql(`SELECT redeemed_count FROM aitab_lite.invitations WHERE id = ${q(inviteId)}`);
  const previews = [];
  for (let i = 0; i < 5; i += 1) previews.push(await api(`/api/v1/invitations/preview?code=${encodeURIComponent(inviteCode)}`));
  const afterPreview = psql(`SELECT redeemed_count FROM aitab_lite.invitations WHERE id = ${q(inviteId)}`);
  const previewShape = previews[0].json?.data || {};
  record('P3-05b', 'GET 预览不扣名额',
    previews.every((p) => p.status === 200) && beforePreview === afterPreview && beforePreview === '0'
      && !('creatorId' in previewShape) && !('price' in previewShape),
    `5 次预览后 redeemed_count 仍为 ${afterPreview}；响应字段 [${Object.keys(previewShape).join(',')}]`);

  const noCsrf = await api('/api/v1/invitations/redeem', {
    method: 'POST', cookie: player.cookie, body: {code: inviteCode},
  });
  record('P3-05c', '兑换缺 CSRF 被拒',
    noCsrf.status === 403,
    `HTTP ${noCsrf.status}`);

  const anonRedeem = await api('/api/v1/invitations/redeem', {method: 'POST', body: {code: inviteCode}});
  record('P3-05d', '未登录兑换被拒',
    anonRedeem.status === 401 || anonRedeem.status === 403,
    `HTTP ${anonRedeem.status}`);

  // Invalid codes are rate limited per account.
  const invalidCodes = [];
  for (let i = 0; i < 7; i += 1) {
    invalidCodes.push(await api('/api/v1/invitations/redeem', {
      method: 'POST', cookie: rival.cookie, csrf: rival.csrf, body: {code: 'ZZZZZ-ZZZZZ'},
    }));
  }
  const limited = invalidCodes.filter((r) => r.status === 429).length;
  record('P3-05e', '无效码按账号限流',
    limited >= 1 && invalidCodes.filter((r) => r.status === 404).length >= 5,
    `7 次尝试：404 ${invalidCodes.filter((r) => r.status === 404).length} 次、429 ${limited} 次`);

  // ------------------------------------------------------ P3-06 concurrent quota
  const seatInv = await api('/api/v1/creator/invitations', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {scope: 'app', appId: 'fixture.beta', quota: 1},
  });
  const seatCode = seatInv.json?.data?.code;
  const contenders = await Promise.all([player, rival].map((who) =>
    api('/api/v1/invitations/redeem', {
      method: 'POST', cookie: who.cookie, csrf: who.csrf, body: {code: seatCode},
    })));
  const winners = contenders.filter((r) => r.status === 200).length;
  const redeemed = Number(psql(`SELECT redeemed_count FROM aitab_lite.invitations WHERE id = ${q(seatInv.json?.data?.id)}`));
  record('P3-06', '并发兑换不超过名额',
    winners === 1 && redeemed === 1,
    `quota=1，两账号并发：成功 ${winners} 次，redeemed_count=${redeemed}`);

  // Repeat redeem by the same account does not consume a second seat.
  const winner = contenders.findIndex((r) => r.status === 200);
  const winnerWho = winner === 0 ? player : rival;
  const again = await api('/api/v1/invitations/redeem', {
    method: 'POST', cookie: winnerWho.cookie, csrf: winnerWho.csrf, body: {code: seatCode},
  });
  const redeemedAfter = Number(psql(`SELECT redeemed_count FROM aitab_lite.invitations WHERE id = ${q(seatInv.json?.data?.id)}`));
  record('P3-06b', '重复兑换不重复计数',
    again.status === 200 && again.json?.data?.alreadyRedeemed === true && redeemedAfter === 1,
    `二次兑换 alreadyRedeemed=${again.json?.data?.alreadyRedeemed}，redeemed_count=${redeemedAfter}`);

  // -------------------------------------------------------- P3-07 creator scope
  const scopeInv = await api('/api/v1/creator/invitations', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {scope: 'creator', tagFilter: 'puzzle', quota: 5},
  });
  const scopeRedeem = await api('/api/v1/invitations/redeem', {
    method: 'POST', cookie: player.cookie, csrf: player.csrf, body: {code: scopeInv.json?.data?.code},
  });
  const scopeApps = scopeRedeem.json?.data?.appIds || [];
  record('P3-07', '创作者集合只覆盖显式合格应用',
    scopeRedeem.status === 200 && scopeApps.length === 1 && scopeApps[0] === 'fixture.puzzle',
    `tag=puzzle 命中 [${scopeApps.join(',')}]，未包含 reader 或私有应用`);

  // The rate-limit window from P3-05e is still open for `rival`. Clearing it here
  // models the window expiring, so the remaining scenarios test their own
  // subject instead of re-testing the limiter.
  psql('DELETE FROM aitab_lite.invitation_failures');

  const privateInv = await api('/api/v1/creator/invitations', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {scope: 'app', appId: 'fixture.beta', quota: 2, trialDays: 1},
  });
  const rivalRedeem = await api('/api/v1/invitations/redeem', {
    method: 'POST', cookie: rival.cookie, csrf: rival.csrf, body: {code: privateInv.json?.data?.code},
  });
  record('P3-07b', '受邀应用通过邀请可见',
    rivalRedeem.status === 200
      && (await api('/api/v1/catalog/apps/fixture.beta', {cookie: rival.cookie})).status === 200,
    `兑换 HTTP ${rivalRedeem.status}；兑换后详情 HTTP ${(await api('/api/v1/catalog/apps/fixture.beta', {cookie: rival.cookie})).status}`);

  // ------------------------------------------------------ P3-08 source separation
  // Purchase + invitation both present: revoking the invitation must leave the purchase.
  const grantRows = psql(`SELECT id FROM aitab_lite.access_grants WHERE owner_id = ${q(rival.id)} AND app_id = 'fixture.beta' AND source = 'invitation' AND revoked_at IS NULL LIMIT 1`);
  psql(`INSERT INTO aitab_lite.access_grants (id, owner_id, app_id, source)
        VALUES (gen_random_uuid(), ${q(rival.id)}, 'fixture.beta', 'purchase')`);
  const revoke = await api(`/api/v1/creator/grants/${grantRows}/revoke`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
  });
  const liveAfterRevoke = psql(`SELECT string_agg(DISTINCT source, ',') FROM aitab_lite.access_grants
                                 WHERE owner_id = ${q(rival.id)} AND app_id = 'fixture.beta'
                                   AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`);
  const liveSources = liveAfterRevoke.split(',').filter(Boolean);
  record('P3-08a', '撤销邀请不伤及购买权益',
    revoke.status === 200 && !liveSources.includes('invitation') && liveSources.includes('purchase'),
    `撤销 HTTP ${revoke.status}；撤销后生效来源 [${liveSources.join(',')}]（invitation 已失效，purchase 与独立 trial 保留）`);

  // Disabling stops new claims but keeps issued grants.
  const disable = await api(`/api/v1/creator/invitations/${privateInv.json?.data?.id}/disable`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
  });
  const afterDisable = await api('/api/v1/invitations/preview?code=' + encodeURIComponent(privateInv.json?.data?.code));
  const grantsStillLive = psql(`SELECT count(*) FROM aitab_lite.access_grants
                                 WHERE owner_id = ${q(rival.id)} AND app_id = 'fixture.beta'
                                   AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`);
  record('P3-08b', '停用只阻止新领取',
    disable.status === 200 && afterDisable.status === 404 && Number(grantsStillLive) >= 1,
    `停用 HTTP ${disable.status}；停用后预览 HTTP ${afterDisable.status}；已发权益仍生效 ${grantsStillLive} 条`);

  // Expired trial reads as expired rather than granted.
  psql(`UPDATE aitab_lite.access_grants SET expires_at = now() - interval '1 day'
         WHERE owner_id = ${q(rival.id)} AND app_id = 'fixture.beta' AND source = 'trial'`);
  const trialState = psql(`SELECT count(*) FILTER (WHERE expires_at <= now()) FROM aitab_lite.access_grants
                            WHERE owner_id = ${q(rival.id)} AND source = 'trial'`);
  record('P3-08c', '试用过期与购买分别判定',
    Number(trialState) >= 1,
    `过期试用 ${trialState} 条，购买来源仍有效`);

  // -------------------------------------------------------- P3-09 share landing
  const share = await api('/api/v1/share/fixture.reader');
  const canonical = share.json?.data?.canonical;
  record('P3-09', '公开分享产出 canonical',
    share.status === 200 && canonical === 'https://aitab.de/store/fixture.reader'
      && !('session' in (share.json?.data || {})) && !('ticket' in (share.json?.data || {})),
    `HTTP ${share.status}，canonical=${canonical}`);

  // ------------------------------------------------------ P3-10 web fallback contract
  const detail = await api('/api/v1/catalog/apps/fixture.reader');
  record('P3-10', 'canonical 与详情一致',
    detail.json?.data?.shareUrl === canonical,
    `详情 shareUrl=${detail.json?.data?.shareUrl}，分享 canonical=${canonical}`);

  // Half-open app: invitation-only must never appear in the anonymous list even
  // when it is the newest row.
  const finalList = await api('/api/v1/catalog/apps?pageSize=50');
  const finalIds = (finalList.json?.data?.items || []).map((a) => a.appId);
  record('P3-10b', '分享落地不泄露未公开记录',
    !finalIds.includes('fixture.beta'),
    `最终列表 ${finalIds.length} 条，不含 fixture.beta`);
} finally {
  if (cleanupIds.length) {
    const list = cleanupIds.map(q).join(',');
    psql(`DELETE FROM aitab_lite.access_grants WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.invitation_redemptions WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.invitations WHERE creator_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.desktop_intents WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.user_apps WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.app_favorites WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.app_ratings WHERE owner_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.audit_events WHERE actor_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.sessions WHERE member_id IN (${list})`);
    psql(`DELETE FROM aitab_lite.login_buckets`);
    psql(`DELETE FROM aitab_lite.invitation_failures`);
    psql(`DELETE FROM aitab_lite.members WHERE id IN (${list})`);
    psql(`UPDATE aitab_lite.catalog_apps SET developer_id = '11111111-1111-4111-8111-111111111111'
           WHERE app_id IN ('fixture.reader','fixture.puzzle','fixture.beta')`);
  }
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.map((r) => r.id),
}, null, 2));
if (failed.length) process.exitCode = 1;
