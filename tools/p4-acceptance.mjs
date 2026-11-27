// P4 acceptance: launch resolution, one-shot tickets, bridge boundary, and the
// isolation policy that stands in for the runtime domain while G07 is open.
//
// Everything runs against the live worker on :18287, the isolated PostgreSQL
// container, and a second HTTP origin on :18288 that serves the app frame. The
// resolver cases are executed as data, so a change to the decision order fails
// here rather than in a browser.
//
// Usage: node tools/p4-acceptance.mjs [--base http://127.0.0.1:18287] [--runtime http://127.0.0.1:18288]
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolveAccess, publicStatus, DEVICE_UNSUPPORTED_TEXT} from '../source/workers/src/runtime/resolve.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const runtimeBase = arg('runtime', 'http://127.0.0.1:18288');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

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

async function api(path, {method = 'GET', body, cookie, csrf, headers = {}, origin = base} = {}) {
  const h = {...headers};
  // Every call carries an Origin here, reads included: the CORS answer for a
  // cross-origin read is part of what P4-11 checks.
  if (origin) h.Origin = h.Origin || origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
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

const setCookieRaw = (res) => res.headers.get('set-cookie') || '';

async function signUp(tag) {
  const username = `${tag}${Date.now()}${randomBytes(3).toString('hex')}`;
  const password = `Pw-${randomBytes(9).toString('hex')}`;
  const res = await api('/api/v1/auth/register', {method: 'POST', body: {username, password}});
  const cookie = cookieFrom(res);
  const csrf = (res.json?.data?.csrfToken || '').replace(/[\r\n]/g, '');
  const id = res.json?.data?.user?.id;
  if (!cookie || !csrf || !id) throw new Error(`sign-up failed: ${JSON.stringify(res.json)}`);
  return {username, password, cookie, csrf, id, rawCookie: setCookieRaw(res)};
}

const cleanupIds = [];

try {
  // --------------------------------------------------------- P4-09 resolver
  const cases = JSON.parse(readFileSync(new URL('../docs/platform-plan-v3/examples/runtime-resolver-cases.json', import.meta.url), 'utf8'));
  const mismatches = [];
  for (const item of cases.cases) {
    const facts = {...cases.defaults};
    for (const key of Object.keys(cases.defaults)) if (key in item) facts[key] = item[key];
    const got = publicStatus(resolveAccess(facts));
    if (got !== item.expected) mismatches.push(`${item.id}:${item.expected}!=${got}`);
  }
  const statuses = new Set(cases.cases.map((c) => c.expected));
  record('P4-09', '能力向量',
    mismatches.length === 0 && statuses.size === 10,
    `${cases.cases.length - mismatches.length}/${cases.cases.length} 符合预期，覆盖 ${statuses.size} 种公开状态${mismatches.length ? `，不符 ${mismatches.join(' ')}` : ''}`);

  // ------------------------------------------------------------- fixtures
  const owner = await signUp('p4owner');
  const other = await signUp('p4other');
  cleanupIds.push(owner.id, other.id);

  await api('/api/v1/me/apps/fixture.reader', {method: 'POST', cookie: owner.cookie, csrf: owner.csrf});
  await api('/api/v1/me/apps/fixture.puzzle', {method: 'POST', cookie: owner.cookie, csrf: owner.csrf});

  // -------------------------------------------------------- P4-01 tickets
  const resolveReady = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.reader', device: 'desktop'},
  });
  const issued = await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.reader', device: 'desktop'},
  });
  const ticket = issued.json?.data;
  const consumeOk = await api(`/api/v1/runtime/tickets/${ticket?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: ticket?.secret, runtimeOrigin: ticket?.runtimeOrigin},
  });
  const reuse = await api(`/api/v1/runtime/tickets/${ticket?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: ticket?.secret, runtimeOrigin: ticket?.runtimeOrigin},
  });

  const ticket2 = (await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.reader', device: 'desktop'},
  })).json?.data;
  const wrongSecret = await api(`/api/v1/runtime/tickets/${ticket2?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: randomBytes(32).toString('base64url'), runtimeOrigin: ticket2?.runtimeOrigin},
  });
  const wrongOrigin = await api(`/api/v1/runtime/tickets/${ticket2?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: ticket2?.secret, runtimeOrigin: 'http://127.0.0.1:18999'},
  });
  const wrongOwner = await api(`/api/v1/runtime/tickets/${ticket2?.ticketId}/consume`, {
    method: 'POST', cookie: other.cookie, csrf: other.csrf,
    body: {secret: ticket2?.secret, runtimeOrigin: ticket2?.runtimeOrigin},
  });

  const ticket3 = (await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.reader', device: 'desktop'},
  })).json?.data;
  psql(`UPDATE aitab_lite.launch_tickets SET expires_at = now() - interval '1 second' WHERE id = ${q(ticket3?.ticketId)}`);
  const expired = await api(`/api/v1/runtime/tickets/${ticket3?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: ticket3?.secret, runtimeOrigin: ticket3?.runtimeOrigin},
  });

  // Concurrent redemption of one ticket: exactly one may win.
  const ticket4 = (await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.reader', device: 'desktop'},
  })).json?.data;
  const race = await Promise.all([0, 1].map(() => api(`/api/v1/runtime/tickets/${ticket4?.ticketId}/consume`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {secret: ticket4?.secret, runtimeOrigin: ticket4?.runtimeOrigin},
  })));
  const raceOk = race.filter((r) => r.status === 200).length;

  const codes = [
    reuse.json?.error?.code,
    wrongSecret.json?.error?.code,
    wrongOrigin.json?.error?.code,
    wrongOwner.json?.error?.code,
    expired.json?.error?.code,
  ];
  record('P4-01', '票据防重放',
    resolveReady.json?.data?.status === 'ready'
      && issued.status === 200 && consumeOk.status === 200
      && reuse.status === 403 && wrongSecret.status === 403 && wrongOrigin.status === 403
      && wrongOwner.status === 403 && expired.status === 403
      && raceOk === 1
      && ticket?.runtimeOrigin === runtimeBase
      && ticket?.framePolicy?.sandbox === 'allow-scripts'
      && JSON.stringify(ticket?.framePolicy?.frameAncestors) === JSON.stringify([base])
      && consumeOk.json?.data?.framePolicy?.sandbox === 'allow-scripts'
      && consumeOk.json?.data?.entryUrl === `${runtimeBase}/fixture.reader/1.0.0/`,
    `resolve=${resolveReady.json?.data?.status}；首次兑换 ${consumeOk.status}；重复/错误凭据/错误来源/他人/过期 均 403；并发 2 次成功 ${raceOk}；` +
    `sandbox=${ticket?.framePolicy?.sandbox}；entryUrl=${consumeOk.json?.data?.entryUrl}；code=[${codes.join(',')}]`);

  const session = consumeOk.json?.data;

  // ------------------------------------------------ P4-04 device unsupported
  const mobileOnDesktopOnly = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.puzzle', device: 'mobile'},
  });
  const mobileBody = mobileOnDesktopOnly.json?.data;
  record('P4-04', '未适配提示',
    mobileBody?.status === 'device_unsupported'
      && mobileBody?.message === DEVICE_UNSUPPORTED_TEXT
      && mobileBody?.entryUrl === undefined
      && mobileBody?.releaseId === undefined,
    `status=${mobileBody?.status}；文案固定=${mobileBody?.message === DEVICE_UNSUPPORTED_TEXT}；无 entryUrl=${mobileBody?.entryUrl === undefined}`);

  const mobileTicket = await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'fixture.puzzle', device: 'mobile'},
  });

  // ------------------------------------------------- P4-05 client guidance
  const mobileClients = await api('/api/v1/runtime/clients?device=mobile');
  const desktopClients = await api('/api/v1/runtime/clients?device=desktop');
  const mList = mobileClients.json?.data?.clients || [];
  const dList = desktopClients.json?.data?.clients || [];
  const mobileIds = mList.map((c) => c.id);
  const onlyCompatible = mList.every((c) => c.devices.includes('mobile'));
  const noDownloads = mList.every((c) => c.downloadable === false && c.downloadUrl === null);
  record('P4-05', '客户端引导',
    mobileClients.status === 200 && dList.length > 0
      && onlyCompatible && noDownloads && !mobileIds.includes('windows') && !mobileIds.includes('macos')
      && mobileTicket.status === 409,
    `mobile=[${mobileIds.join(',')}]；全部无下载=${noDownloads}；desktop 不含移动端=${!dList.some((c) => c.id === 'android' || c.id === 'ios')}；未 ready 不发票据=${mobileTicket.status}`);

  // ---------------------------------------------------- P4-08 bridge boundary
  const bridgeHeaders = (origin, nonce) => ({'X-Bridge-Origin': origin, 'X-Bridge-Nonce': nonce});
  const bridgeOk = await api(`/api/v1/runtime/sessions/${session?.sessionId}/bridge`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    headers: bridgeHeaders(session?.runtimeOrigin, session?.bridgeNonce),
    body: {permission: 'clipboard.write', payload: {text: 'x'}},
  });
  const nonceReuse = await api(`/api/v1/runtime/sessions/${session?.sessionId}/bridge`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    headers: bridgeHeaders(session?.runtimeOrigin, session?.bridgeNonce),
    body: {permission: 'clipboard.write', payload: {text: 'x'}},
  });
  const nextNonce = bridgeOk.json?.data?.nextNonce;
  const badOrigin = await api(`/api/v1/runtime/sessions/${session?.sessionId}/bridge`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    headers: bridgeHeaders('http://evil.example', nextNonce),
    body: {permission: 'clipboard.write'},
  });
  const badPermission = await api(`/api/v1/runtime/sessions/${session?.sessionId}/bridge`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    headers: bridgeHeaders(session?.runtimeOrigin, nextNonce),
    body: {permission: 'filesystem.delete'},
  });
  const foreignSession = await api(`/api/v1/runtime/sessions/${session?.sessionId}/bridge`, {
    method: 'POST', cookie: other.cookie, csrf: other.csrf,
    headers: bridgeHeaders(session?.runtimeOrigin, nextNonce),
    body: {permission: 'clipboard.write'},
  });
  record('P4-08', '桥授权',
    bridgeOk.status === 200 && nextNonce && nextNonce !== session?.bridgeNonce
      && nonceReuse.status === 403 && badOrigin.status === 403
      && badPermission.status === 403 && foreignSession.status === 403,
    `正常 ${bridgeOk.status} 且凭据轮换=${nextNonce !== session?.bridgeNonce}；旧凭据 ${nonceReuse.json?.error?.code}；伪造来源 ${badOrigin.json?.error?.code}；越界能力 ${badPermission.json?.error?.code}；他人会话 ${foreignSession.json?.error?.code}`);

  // ---------------------------------------------------- P4-11 local isolation
  // The second port is the runtime origin. A frame request carries
  // `Sec-Fetch-Dest: iframe`; direct navigation does not.
  const crossOrigin = await api('/api/v1/auth/session', {cookie: owner.cookie, origin: runtimeBase});
  const sameOrigin = await api('/api/v1/auth/session', {cookie: owner.cookie, origin: base});
  const frame = await fetch(`${runtimeBase}/fixture.reader/1.0.0/`, {
    headers: {'Sec-Fetch-Dest': 'iframe'}, signal: AbortSignal.timeout(8000),
  });
  const csp = frame.headers.get('content-security-policy') || '';
  const directives = new Set(csp.split(';').map((part) => part.trim()).filter(Boolean));
  const topMissing = await fetch(`${runtimeBase}/fixture.reader/1.0.0/`, {
    redirect: 'manual', signal: AbortSignal.timeout(8000),
  });
  const topDocument = await fetch(`${runtimeBase}/fixture.reader/1.0.0/`, {
    redirect: 'manual', headers: {'Sec-Fetch-Dest': 'document'}, signal: AbortSignal.timeout(8000),
  });
  const asset = await fetch(`${runtimeBase}/fixture.reader/1.0.0/probe.js`, {
    headers: {'Sec-Fetch-Dest': 'script'}, signal: AbortSignal.timeout(8000),
  });
  const assetCsp = asset.headers.get('content-security-policy') || '';
  const frameCookie = frame.headers.get('set-cookie');
  const sessionCookie = owner.rawCookie;
  const noEval = !csp.includes("'unsafe-eval'") && !csp.includes('wasm-unsafe-eval');
  const isRedirect = (response) => response.status === 302
    && response.headers.get('location') === 'https://web.aitab.de/'
    && (response.headers.get('cache-control') || '').includes('no-store');

  record('P4-11', '本地隔离',
    crossOrigin.headers.get('access-control-allow-origin') === null
      && sameOrigin.headers.get('access-control-allow-origin') === base
      && frame.status === 200
      && directives.has('sandbox allow-scripts')
      && directives.has("connect-src 'none'")
      && directives.has("worker-src 'none'")
      && directives.has(`frame-ancestors ${base}`)
      && !csp.includes(runtimeBase)
      && noEval
      && (frame.headers.get('vary') || '').includes('Sec-Fetch-Dest')
      && (frame.headers.get('permissions-policy') || '').includes('camera=()')
      && isRedirect(topMissing) && isRedirect(topDocument)
      && asset.status === 200
      && asset.headers.get('access-control-allow-origin') === '*'
      && assetCsp.includes('sandbox allow-scripts')
      && frameCookie === null
      && !/;\s*domain=/i.test(sessionCookie)
      && /samesite=lax/i.test(sessionCookie),
    `跨源 API 无 CORS=${crossOrigin.headers.get('access-control-allow-origin') === null}；` +
    `iframe 200 且 CSP ${directives.size} 条、无 eval=${noEval}、只允许 ${base} 嵌入；` +
    `顶层无头/document 均 302 固定主站=${isRedirect(topMissing) && isRedirect(topDocument)}；` +
    `静态 SDK ACAO=*=${asset.headers.get('access-control-allow-origin') === '*'}；运行域无 Cookie=${frameCookie === null}`);

  // --------------------------------------------------------------- teardown
  const ended = await api(`/api/v1/runtime/sessions/${session?.sessionId}/end`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  if (ended.status !== 200) console.log(`note: session end returned ${ended.status}`);
} finally {
  for (const id of cleanupIds) {
    try {
      psql(`DELETE FROM aitab_lite.app_sessions WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.launch_tickets WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.sessions WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.members WHERE id = ${q(id)}`);
    } catch (error) {
      console.log(`cleanup failed for ${id}: ${error.message}`);
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length, failed: failed.map((r) => r.id)}, null, 2));
process.exit(failed.length ? 1 : 0);
