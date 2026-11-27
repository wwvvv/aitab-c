// P2-04 / P2-05 / P2-06 / P2-07 / P2-08 acceptance.
//
// Access verification is exercised with a real RS256 key pair whose public half
// is served through an injected fetcher, so every one of the seven checks runs
// against genuine cryptography rather than a stub. RBAC runs against the isolated
// PostgreSQL instance.
//
// Usage: node tools/p2-admin-checks.mjs [--base http://127.0.0.1:18287]
import {generateKeyPairSync, createSign, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const argv = process.argv.slice(2);
const base = (() => {
  const i = argv.indexOf('--base');
  return i === -1 ? 'http://127.0.0.1:18287' : argv[i + 1];
})();
const container = 'aitab-v3-pg';
const db = 'aitab_v3';

const password = readFileSync(path.join(root, 'runtime/p2/pg.password'), 'utf8').trim();
// Host-side run: only the published local URL is known. The data layer maps it
// onto HYPERDRIVE_DIRECT when no Hyperdrive binding is present.
const env = {HYPERDRIVE_DIRECT: {connectionString: `postgresql://postgres:${encodeURIComponent(password)}@127.0.0.1:15439/${db}`}};

const results = [];
const record = (id, name, ok, detail) => {
  results.push({id, name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(8)} ${name}  ${detail}`);
};

const psql = (sql) => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};

// --- real RSA key pair, used as the Access signing key ----------------------
const {publicKey, privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
const jwk = publicKey.export({format: 'jwk'});
const KID = 'p2-test-kid';
const TEAM = 'aitab-p2.cloudflareaccess.com';
const AUD = 'p2-aud-tag';

const certFetcher = async () => new Response(JSON.stringify({keys: [{...jwk, kid: KID, alg: 'RS256'}]}), {
  status: 200,
  headers: {'Content-Type': 'application/json', 'Cache-Control': 'max-age=300'},
});

const b64url = (input) => Buffer.from(input).toString('base64url');

function signJwt(claims, {kid = KID, alg = 'RS256'} = {}) {
  const header = b64url(JSON.stringify({alg, kid, typ: 'JWT'}));
  const payload = b64url(JSON.stringify(claims));
  const data = `${header}.${payload}`;
  if (alg === 'none') return `${data}.`;
  const signer = createSign('RSA-SHA256');
  signer.update(data);
  const signature = signer.sign(privateKey).toString('base64url');
  return `${data}.${signature}`;
}

const now = () => Math.floor(Date.now() / 1000);
const goodClaims = (email) => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  email,
  sub: 'access-subject',
  iat: now() - 10,
  nbf: now() - 10,
  exp: now() + 600,
});

const accessEnv = {ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD_TAG: AUD};

const {verifyAccessJwt, resetCertsCache} = await import('../source/workers/src/security/access.mjs');
const {resolveActor, can, authorize, grantRole, revokeRole, readAudit} = await import('../source/workers/src/pg/rbac.mjs');
const {withClient, transaction, setLocal, advisoryXactLock, CONNECT_TIMEOUT_MS,
       QUERY_TIMEOUT_MS, STATEMENT_TIMEOUT_MS, LOCK_TIMEOUT_MS, IDLE_TX_TIMEOUT_MS, IDLE_TIMEOUT_MS} =
  await import('../source/workers/src/db/pg.mjs');

const asRequest = (token) => new Request('http://x/open/api/v1/session', {
  headers: token ? {'Cf-Access-Jwt-Assertion': token} : {},
});

// --- P2-04 Access verification ---------------------------------------------
const tryVerify = async (request) => {
  resetCertsCache();
  try {
    return {ok: true, claims: await verifyAccessJwt({request, env: accessEnv, fetcher: certFetcher})};
  } catch (error) {
    return {ok: false, code: error?.code || 'ERR'};
  }
};

const valid = await tryVerify(asRequest(signJwt(goodClaims('admin@aitab.de'))));
record('P2-04a', 'Access 合法断言通过', valid.ok && valid.claims.email === 'admin@aitab.de',
  valid.ok ? `email=${valid.claims.email}` : `被拒 ${valid.code}`);

const noHeader = await tryVerify(asRequest(null));
record('P2-04b', '缺 Cf-Access-Jwt-Assertion 被拒', !noHeader.ok, noHeader.ok ? '错误放行' : `拒绝码 ${noHeader.code}`);

const wrongKid = await tryVerify(asRequest(signJwt(goodClaims('admin@aitab.de'), {kid: 'unknown-kid'})));
record('P2-04c', '未知 kid 被拒', !wrongKid.ok, wrongKid.ok ? '错误放行' : `拒绝码 ${wrongKid.code}`);

const algNone = await tryVerify(asRequest(signJwt(goodClaims('admin@aitab.de'), {alg: 'none'})));
record('P2-04d', 'alg=none 被拒', !algNone.ok, algNone.ok ? '错误放行' : `拒绝码 ${algNone.code}`);

const badSig = await (async () => {
  const good = signJwt(goodClaims('admin@aitab.de'));
  const parts = good.split('.');
  const flipped = Buffer.from(parts[2], 'base64url');
  flipped[0] ^= 0xff;
  return tryVerify(asRequest(`${parts[0]}.${parts[1]}.${flipped.toString('base64url')}`));
})();
record('P2-04e', '签名被篡改被拒', !badSig.ok, badSig.ok ? '错误放行' : `拒绝码 ${badSig.code}`);

const badAud = await tryVerify(asRequest(signJwt({...goodClaims('admin@aitab.de'), aud: ['other-aud']})));
record('P2-04f', '错误 audience 被拒', !badAud.ok, badAud.ok ? '错误放行' : `拒绝码 ${badAud.code}`);

const badIss = await tryVerify(asRequest(signJwt({...goodClaims('admin@aitab.de'), iss: 'https://other.cloudflareaccess.com'})));
record('P2-04g', '错误 issuer 被拒', !badIss.ok, badIss.ok ? '错误放行' : `拒绝码 ${badIss.code}`);

const expired = await tryVerify(asRequest(signJwt({...goodClaims('admin@aitab.de'), exp: now() - 3600})));
record('P2-04h', '过期断言被拒', !expired.ok, expired.ok ? '错误放行' : `拒绝码 ${expired.code}`);

const unconfigured = await (async () => {
  resetCertsCache();
  try {
    await verifyAccessJwt({request: asRequest(signJwt(goodClaims('admin@aitab.de'))), env: {}, fetcher: certFetcher});
    return {ok: true};
  } catch (error) {
    return {ok: false, code: error?.code};
  }
})();
record('P2-04i', 'Access 未配置时拒绝', !unconfigured.ok, unconfigured.ok ? '错误放行' : `拒绝码 ${unconfigured.code}`);

// --- management HTTP surface ------------------------------------------------
const httpProbe = async (headers, method = 'GET') => {
  const res = await fetch(`${base}/open/api/v1/session`, {
    method,
    headers: {Origin: 'https://open.aitab.de', ...headers},
    signal: AbortSignal.timeout(15000),
  });
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON stays null */ }
  return {status: res.status, body};
};

const noAccess = await httpProbe({});
record('P2-04j', 'HTTP 无 Access 头被拒', noAccess.status === 403, `HTTP ${noAccess.status}`);

const junkAccess = await httpProbe({'Cf-Access-Jwt-Assertion': 'not.a.jwt'});
record('P2-04k', 'HTTP 伪造 Access 头被拒', junkAccess.status === 403, `HTTP ${junkAccess.status}`);

const tamperedAccess = await httpProbe({'Cf-Access-Jwt-Assertion': signJwt(goodClaims('admin@aitab.de'))});
record('P2-04l', 'HTTP 自签断言被拒（未知 kid）', tamperedAccess.status === 403, `HTTP ${tamperedAccess.status}`);

// --- RBAC matrix ------------------------------------------------------------
const suffix = Date.now();
const mkMember = (tag) => {
  const id = randomUUID();
  const email = `${tag}${suffix}@aitab.test`;
  psql(`INSERT INTO aitab_lite.members(id, username, email, password_hash) VALUES ('${id}','${tag}${suffix}','${email}','$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA')`);
  return {id, email, tag};
};

const platformAdmin = mkMember('padmin');
const reviewer = mkMember('reviewer');
const financeOnly = mkMember('finance');
const nobody = mkMember('nobody');

psql(`INSERT INTO aitab_lite.admin_roles(member_id, role) VALUES ('${platformAdmin.id}','platform_admin')`);
psql(`INSERT INTO aitab_lite.admin_roles(member_id, role) VALUES ('${reviewer.id}','app_reviewer')`);
psql(`INSERT INTO aitab_lite.admin_roles(member_id, role) VALUES ('${financeOnly.id}','finance')`);

const actorOf = async (member) => resolveActor(env, {email: member.email});
const adminActor = await actorOf(platformAdmin);
const reviewerActor = await actorOf(reviewer);
const financeActor = await actorOf(financeOnly);

record('P2-05a', 'Access 身份映射到管理员角色',
  adminActor.roles.includes('platform_admin') && reviewerActor.roles.includes('app_reviewer'),
  `platform_admin=${adminActor.roles.join(',')}，reviewer=${reviewerActor.roles.join(',')}`);

const noRoleDenied = await (async () => {
  try { await actorOf(nobody); return false; } catch { return true; }
})();
record('P2-05b', '无角色管理员被拒', noRoleDenied, noRoleDenied ? '按预期拒绝' : '错误放行');

const matrix = [
  ['admin.role.grant', adminActor, true],
  ['admin.role.grant', reviewerActor, false],
  ['admin.role.grant', financeActor, false],
  ['admin.audit.read', adminActor, true],
  ['admin.audit.read', reviewerActor, false],
  ['admin.app.review', reviewerActor, true],
  ['admin.app.review', financeActor, false],
  ['admin.refund.issue', financeActor, true],
  ['admin.refund.issue', reviewerActor, false],
  ['admin.support.lookup', reviewerActor, false],
  ['admin.unknown.operation', adminActor, false],
];
const wrong = matrix.filter(([op, actor, want]) => can(actor.roles, op) !== want)
  .map(([op, actor, want]) => `${op}/${actor.roles.join('+')} 期望 ${want}`);
record('P2-05c', '角色权限矩阵', wrong.length === 0,
  wrong.length ? wrong.join('; ') : `${matrix.length} 组断言全部符合`);

// Audit rows must exist for both outcomes.
const beforeAudit = Number(psql("SELECT count(*) FROM aitab_lite.audit_events"));
try {
  await authorize(env, {actor: reviewerActor, operation: 'admin.role.grant', resourceType: 'member',
                        resourceId: financeOnly.id, requestId: 'p2-deny-probe'});
} catch { /* expected denial */ }
await authorize(env, {actor: adminActor, operation: 'admin.audit.read', resourceType: 'admin_api',
                      resourceId: '/open/api/v1/audit', requestId: 'p2-allow-probe'});
const auditRows = psql("SELECT count(*) FROM aitab_lite.audit_events WHERE request_id IN ('p2-deny-probe','p2-allow-probe')");
const denyRow = psql("SELECT result FROM aitab_lite.audit_events WHERE request_id='p2-deny-probe'");
const allowRow = psql("SELECT result FROM aitab_lite.audit_events WHERE request_id='p2-allow-probe'");
record('P2-05d', '允许与拒绝均留审计',
  Number(auditRows) === 2 && denyRow === 'deny' && allowRow === 'allow',
  `新增 ${Number(psql("SELECT count(*) FROM aitab_lite.audit_events")) - beforeAudit} 行，deny=${denyRow}，allow=${allowRow}`);

// --- P2-05e self-escalation blocked; grant/revoke round trip ------------------
const selfEscalate = await (async () => {
  try {
    await grantRole(env, {actor: financeActor, memberId: financeActor.id, role: 'platform_admin', requestId: 'p2-self'});
    return false;
  } catch { return true; }
})();
record('P2-05e', '禁止自我提权', selfEscalate, selfEscalate ? '自我授予 platform_admin 被拒' : '错误放行');

const granted = await grantRole(env, {actor: adminActor, memberId: financeOnly.id, role: 'app_reviewer', requestId: 'p2-grant'});
const revoked = await revokeRole(env, {actor: adminActor, memberId: financeOnly.id, role: 'app_reviewer', requestId: 'p2-revoke'});
record('P2-05f', '角色授予与撤销',
  granted.roles.includes('app_reviewer') && !revoked.roles.includes('app_reviewer'),
  `授予后 [${granted.roles.join(',')}] → 撤销后 [${revoked.roles.join(',')}]`);

// --- P2-06 transaction authority --------------------------------------------
const concurrent = await (async () => {
  // Two grants of the same role run concurrently; the advisory lock serialises
  // them and the unique constraint keeps the role set at exactly one row.
  const [a, b] = await Promise.all([
    grantRole(env, {actor: adminActor, memberId: reviewer.id, role: 'finance', requestId: 'p2-conc-a'}),
    grantRole(env, {actor: adminActor, memberId: reviewer.id, role: 'finance', requestId: 'p2-conc-b'}),
  ]);
  const rows = psql(`SELECT count(*) FROM aitab_lite.admin_roles WHERE member_id='${reviewer.id}' AND role='finance'`);
  return {rows: Number(rows), a: a.roles, b: b.roles};
})();
record('P2-06a', '并发授予不产生重复角色', concurrent.rows === 1,
  `finance 行数 ${concurrent.rows}，最终角色 [${concurrent.a.join(',')}]`);

// A write inside a revoked transaction must not persist.
const rollback = await (async () => {
  await withClient(env, async (client) => {
    try {
      await transaction(client, async (tx) => {
        await setLocal(tx, 'actor', 'p2-rollback');
        await tx.query(`UPDATE aitab_lite.members SET nickname='should-not-persist' WHERE id='${nobody.id}'`);
        throw new Error('ROLLBACK_PROBE');
      });
    } catch { /* expected */ }
  });
  return psql(`SELECT nickname FROM aitab_lite.members WHERE id='${nobody.id}'`);
})();
record('P2-06b', '事务失败整体回滚', rollback !== 'should-not-persist', `nickname='${rollback}'`);

// --- P2-07 connection lifecycle --------------------------------------------
const poolProbe = await (async () => {
  const before = Number(psql('SELECT count(*) FROM pg_stat_activity'));
  await Promise.all(Array.from({length: 8}, () =>
    withClient(env, async (client) => {
      await client.query('SELECT 1');
    })));
  // Give the server a moment to reap the closed backends.
  await new Promise((r) => setTimeout(r, 800));
  const after = Number(psql('SELECT count(*) FROM pg_stat_activity'));
  return {before, after};
})();
record('P2-07a', '每请求客户端在结束后释放',
  poolProbe.after <= poolProbe.before + 1,
  `并发 8 次后 pg_stat_activity ${poolProbe.before} → ${poolProbe.after}`);

const settingsProbe = await (async () => {
  const out = await withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT current_setting('statement_timeout') AS st,
              current_setting('lock_timeout') AS lt,
              current_setting('idle_in_transaction_session_timeout') AS it`,
    );
    return rows[0];
  });
  return out;
})();
record('P2-14a', '库端三项超时生效',
  ['60000ms', '60s', '1min'].includes(settingsProbe.st) && settingsProbe.lt === '5s' && settingsProbe.it === '30s',
  `statement_timeout=${settingsProbe.st}，lock_timeout=${settingsProbe.lt}，idle_in_tx=${settingsProbe.it}`);

// SET LOCAL must not survive its transaction.
const localScope = await (async () => {
  await withClient(env, async (client) => {
    await transaction(client, async (tx) => {
      await setLocal(tx, 'actor', 'p2-scoped');
    });
    const {rows} = await client.query("SELECT current_setting('aitab.actor', true) AS actor");
    return rows[0];
  });
  return withClient(env, async (client) => {
    const {rows} = await client.query("SELECT current_setting('aitab.actor', true) AS actor");
    return rows[0].actor;
  });
})();
record('P2-14b', 'SET LOCAL 随事务结束清除', !localScope, `事务外读取 aitab.actor = ${localScope || '空'}`);

// --- P2-08 fresh read through the direct binding ---------------------------
const freshRead = await (async () => {
  const id = nobody.id;
  await withClient(env, (client) =>
    client.query(`UPDATE aitab_lite.members SET nickname='fresh-value' WHERE id='${id}'`));
  return withClient(env, async (client) => {
    const {rows} = await client.query(`SELECT nickname FROM aitab_lite.members WHERE id='${id}'`);
    return rows[0].nickname;
  });
})();
record('P2-08a', '直连读到刚提交的值', freshRead === 'fresh-value', `nickname='${freshRead}'`);

// --- P2-14 constants -------------------------------------------------------
record('P2-14c', '超时常量', 
  CONNECT_TIMEOUT_MS === 15000 && IDLE_TIMEOUT_MS === 600000 && QUERY_TIMEOUT_MS === 60000
  && STATEMENT_TIMEOUT_MS === 60000 && LOCK_TIMEOUT_MS === 5000 && IDLE_TX_TIMEOUT_MS === 30000,
  `连接 ${CONNECT_TIMEOUT_MS}ms / 空闲 ${IDLE_TIMEOUT_MS}ms / 查询 ${QUERY_TIMEOUT_MS}ms / 语句 ${STATEMENT_TIMEOUT_MS}ms / 锁 ${LOCK_TIMEOUT_MS}ms / 事务空闲 ${IDLE_TX_TIMEOUT_MS}ms`);

// --- cleanup --------------------------------------------------------------
psql(`DELETE FROM aitab_lite.admin_roles WHERE member_id IN ('${platformAdmin.id}','${reviewer.id}','${financeOnly.id}','${nobody.id}')`);
psql(`DELETE FROM aitab_lite.audit_events WHERE actor_id IN ('${platformAdmin.id}','${reviewer.id}','${financeOnly.id}','${nobody.id}') OR request_id LIKE 'p2-%'`);
psql(`DELETE FROM aitab_lite.members WHERE id IN ('${platformAdmin.id}','${reviewer.id}','${financeOnly.id}','${nobody.id}')`);

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length,
  failed: failed.map((r) => r.id)}, null, 2));
if (failed.length) process.exitCode = 1;
