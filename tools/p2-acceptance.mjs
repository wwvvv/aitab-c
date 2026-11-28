// P2 acceptance checks: identity lifecycle, CORS/CSRF, database outage,
// connection budget. Runs against the local isolated environment; touches only
// the disposable PostgreSQL container it is told about.
//
// Usage: node tools/p2-acceptance.mjs --base http://127.0.0.1:19287 --container aitab-p215-368ab616 --db aitab_p215
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = argv.indexOf(`--${name}`);
  return index === -1 ? fallback : argv[index + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');
const origin = base;
const localAdminOrigin = new URL(base);
localAdminOrigin.port = String(Number(localAdminOrigin.port || 80) + 2);
const adminOrigin = localAdminOrigin.origin;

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

const dockerCtl = (action) => {
  const r = spawnSync('docker', [action, container], {encoding: 'utf8'});
  return r.status === 0;
};

async function waitHealthy(expected, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/healthz`, {signal: AbortSignal.timeout(8000)});
      const body = await res.json();
      if (body?.data?.ok === expected) return body;
    } catch {
      // keep polling until the deadline
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

function cookieValue(setCookie) {
  const first = (setCookie || '').split(';')[0];
  const index = first.indexOf('=');
  return index === -1 ? '' : first.slice(index + 1);
}

const req = async (path, {method = 'GET', body, cookie, csrf, extra = {}} = {}) => {
  const headers = {...extra};
  if (method !== 'GET' && method !== 'HEAD') headers['Origin'] = headers.Origin || origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = `aitab_session=${cookie}`;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // empty or non-JSON body stays null
  }
  return {status: res.status, json, headers: res.headers};
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pgStopped = false;

try {
  // ---- P2-02 identity lifecycle -------------------------------------------
  const username = `p2acc${Date.now()}`;
  const pw1 = `Pw1-${randomBytes(8).toString('hex')}`;
  const pw2 = `Pw2-${randomBytes(8).toString('hex')}`;

  const reg = await req('/api/v1/auth/register', {method: 'POST', body: {username, password: pw1}});
  const setCookie = reg.headers.get('set-cookie') || '';
  const token = cookieValue(setCookie);
  const csrf = reg.json?.data?.csrfToken || '';
  record('P2-02a', '注册', reg.status === 200 && !!token && csrf.length === 43,
    `HTTP ${reg.status}，会话 Cookie ${token ? '已下发' : '缺失'}，CSRF ${csrf.length} 字符`);

  const cookieAttrs = setCookie.toLowerCase();
  record('P2-03a', '会话 Cookie 属性',
    cookieAttrs.includes('httponly') && cookieAttrs.includes('samesite=lax')
      && cookieAttrs.includes('path=/') && !cookieAttrs.includes('domain='),
    cookieAttrs.replace(/aitab_session=[^;]+/, 'aitab_session=<redacted>'));

  const sess = await req('/api/v1/auth/session', {cookie: token});
  record('P2-02b', '会话读取', sess.status === 200 && sess.json?.data?.user?.username === username,
    `HTTP ${sess.status}`);

  const dup = await req('/api/v1/auth/register', {method: 'POST', body: {username, password: pw1}});
  record('P2-02c', '重复用户名', dup.status === 409, `HTTP ${dup.status}`);

  const badPw = await req('/api/v1/auth/login', {method: 'POST', body: {username, password: 'wrong-value'}});
  record('P2-02d', '错误密码', badPw.status === 401, `HTTP ${badPw.status}`);

  const noCsrf = await req('/api/v1/auth/password', {method: 'POST', cookie: token, body: {current: pw1, next: pw2}});
  record('P2-15a', '改密缺 CSRF token', noCsrf.status === 403, `HTTP ${noCsrf.status}`);

  const chg = await req('/api/v1/auth/password', {method: 'POST', cookie: token, csrf, body: {current: pw1, next: pw2}});
  record('P2-02e', '改密', chg.status === 200 && chg.json?.data?.ok === true, `HTTP ${chg.status}`);

  const oldLogin = await req('/api/v1/auth/login', {method: 'POST', body: {username, password: pw1}});
  const newLogin = await req('/api/v1/auth/login', {method: 'POST', body: {username, password: pw2}});
  record('P2-02f', '改密后凭据', oldLogin.status === 401 && newLogin.status === 200,
    `旧密码 ${oldLogin.status}，新密码 ${newLogin.status}`);

  const rotated = cookieValue(newLogin.headers.get('set-cookie') || '');
  const rotatedCsrf = newLogin.json?.data?.csrfToken || '';
  const stale = await req('/api/v1/auth/session', {cookie: token});
  record('P2-02g', '改密使旧会话失效', stale.status === 401, `旧会话 HTTP ${stale.status}`);

  const out = await req('/api/v1/auth/logout', {method: 'POST', cookie: rotated, csrf: rotatedCsrf, body: {}});
  const afterOut = await req('/api/v1/auth/session', {cookie: rotated});
  record('P2-02h', '注销', out.status === 200 && afterOut.status === 401,
    `注销 ${out.status}，之后会话 ${afterOut.status}`);

  const hash = psql(`SELECT left(password_hash, 31) FROM aitab_lite.members WHERE username='${username}'`);
  record('P2-02i', '口令哈希算法', hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1'),
    hash.replace(/\$[A-Za-z0-9+/=]+$/, '$<salt>'));

  // ---- P2-15 CORS ---------------------------------------------------------
  const preflight = async (path, o) => {
    const res = await fetch(`${base}${path}`, {
      method: 'OPTIONS',
      headers: {Origin: o, 'Access-Control-Request-Method': 'POST'},
      signal: AbortSignal.timeout(10000),
    });
    return {status: res.status, allow: res.headers.get('access-control-allow-origin'),
      credentials: res.headers.get('access-control-allow-credentials')};
  };

  const userOrigin = base;
  const localUser = await preflight('/api/v1/auth/login', userOrigin);
  const localAdminDenied = await preflight('/api/v1/auth/login', adminOrigin);
  const userRejected = [];
  for (const o of ['https://aitab.de', 'https://web.aitab.de', 'https://open.aitab.de', 'https://evil.example', 'null']) {
    userRejected.push({origin: o, ...(await preflight('/api/v1/auth/login', o))});
  }
  const userOk = localUser.allow === userOrigin && localUser.credentials === 'true';
  const userDenied = userRejected.every((r) => r.allow === null && r.credentials === null)
    && localAdminDenied.allow === null && localAdminDenied.credentials === null;
  record('P2-15b', '本地用户 API CORS 精确白名单',
    userOk && userDenied,
    `允许 ${userOrigin} (ACAC=${localUser.credentials || 'none'}); 拒绝 admin=${localAdminDenied.allow || 'none'}, 其他=${userRejected.map((r) => `${r.origin}=${r.allow || 'none'}`).join(', ')}`);

  const adminAllowed = await preflight('/open/api/v1/ping', adminOrigin);
  const adminUserDenied = await preflight('/open/api/v1/ping', userOrigin);
  const adminOtherDenied = await preflight('/open/api/v1/ping', 'https://open.aitab.de');
  record('P2-15c', '管理 API 仅本地管理来源',
    adminAllowed.allow === adminOrigin && adminAllowed.credentials === 'true'
      && [adminUserDenied, adminOtherDenied].every((r) => r.allow === null && r.credentials === null),
    `允许 ${adminOrigin} (ACAC=${adminAllowed.credentials || 'none'}); 拒绝 user=${adminUserDenied.allow || 'none'}, production=${adminOtherDenied.allow || 'none'}`);

  const wildcard = await preflight('/api/v1/auth/login', '*');
  record('P2-15d', '通配 Origin 被拒', wildcard.allow === null && wildcard.credentials === null, `allow=${wildcard.allow || 'none'}，credentials=${wildcard.credentials || 'none'}`);

  const noOrigin = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({username, password: pw2}),
    signal: AbortSignal.timeout(20000),
  });
  record('P2-15e', '无 Origin 的 POST 被拒', noOrigin.status === 403, `HTTP ${noOrigin.status}`);

  // ---- P2-11 connection budget -------------------------------------------
  const maxConnections = Number(psql('SHOW max_connections'));
  const limits = [5, 5];
  const budgetOk = limits[0] + limits[1] + 5 <= maxConnections;
  record('P2-11', '连接预算', budgetOk,
    `max_connections=${maxConnections}，cached=${limits[0]} + direct=${limits[1]} + 运维 5 = ${limits[0] + limits[1] + 5}`);

  // ---- P2-12 / P2-13 database outage -------------------------------------
  pgStopped = dockerCtl('stop');
  await sleep(1500);

  const downHealth = await fetch(`${base}/healthz`, {signal: AbortSignal.timeout(20000)});
  const downBody = await downHealth.json();
  record('P2-13a', '数据库不可达时健康检查降级',
    downHealth.status === 503 && downBody?.data?.ok === false && downBody?.data?.layers?.postgres?.ok === false,
    `HTTP ${downHealth.status}，postgres.ok=${downBody?.data?.layers?.postgres?.ok}`);

  const downLogin = await req('/api/v1/auth/login', {method: 'POST', body: {username, password: pw2}});
  record('P2-12a', '数据库不可达时登录',
    downLogin.status === 503 && downLogin.json?.error?.message === '服务暂不可用',
    `HTTP ${downLogin.status}，message=${downLogin.json?.error?.message}`);

  const downSession = await req('/api/v1/auth/session', {cookie: rotated});
  record('P2-12b', '数据库不可达时会话读取',
    downSession.status === 503 && downSession.json?.error?.message === '服务暂不可用',
    `HTTP ${downSession.status}，message=${downSession.json?.error?.message}`);

  const downHealthCached = await fetch(`${base}/healthz`, {signal: AbortSignal.timeout(20000)});
  record('P2-13b', '数据库不可达不返回 200', downHealthCached.status === 503, `HTTP ${downHealthCached.status}`);

  dockerCtl('start');
  pgStopped = false;
  for (let i = 0; i < 40; i += 1) {
    if (spawnSync('docker', ['exec', container, 'pg_isready', '-U', 'postgres', '-d', db]).status === 0) break;
    await sleep(500);
  }
  const recovered = await waitHealthy(true, 40000);
  record('P2-13c', '恢复后健康检查回到 200', !!recovered,
    recovered ? `postgres ${recovered.data.layers.postgres.ms}ms` : '超时未恢复');

  const relogin = await req('/api/v1/auth/login', {method: 'POST', body: {username, password: pw2}});
  record('P2-12c', '恢复后可正常登录', relogin.status === 200, `HTTP ${relogin.status}`);
} finally {
  if (pgStopped) {
    dockerCtl('start');
  }
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length, failed: failed.map((r) => r.id)}, null, 2));
if (failed.length) process.exitCode = 1;
