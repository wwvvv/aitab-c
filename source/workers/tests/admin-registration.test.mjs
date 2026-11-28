// Management registration switch: Access, RBAC and admin CSRF.
//
// Access verification and the audit write are injected so the routing, the
// permission key and the CSRF binding can be exercised without cloud keys or a
// database; the store itself is stubbed at the registration module boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {createAdminApi} from '../src/pg/admin-router.mjs';
import {can, ROLES} from '../src/pg/rbac.mjs';

const ACCESS = 'access-assertion-' + 'a'.repeat(24);
const SUBJECT = 'access-subject-1';
const SECRET = 'admin-csrf-test-secret-'.repeat(2);
const CSRF = csrfFor(SUBJECT, SECRET);
const ORIGIN = 'https://open.aitab.de';
const ENV = {ACCESS_TEAM_DOMAIN: 'aitab.cloudflareaccess.com', ACCESS_AUD_TAG: 'aud', APP_ORIGIN: ORIGIN, CORS_ADMIN_ORIGINS: [ORIGIN]};
const ADMIN = {id: 'admin-1', username: 'admin', email: 'admin@aitab.de', roles: ['platform_admin']};
const PATH = '/open/api/v1/settings/registration';

function harness({actor = ADMIN, deny = false, readError = null} = {}) {
  const calls = {reads: 0, writes: [], operations: []};
  const registration = {
    async getRegistration(env) {
      assert.equal(env, ENV);
      calls.reads += 1;
      if (readError) throw readError;
      return {registrationOpen: false};
    },
    async setRegistration(env, registrationOpen, actorId) {
      assert.equal(env, ENV);
      calls.writes.push({registrationOpen, actorId});
      return {registrationOpen};
    },
  };
  const verifyAccess = async ({request}) => {
    if (request.headers.get('Cf-Access-Jwt-Assertion') !== ACCESS) {
      throw Object.assign(new Error('请求被拒绝'), {status: 403, code: 'ACCESS_DENIED'});
    }
    return {sub: SUBJECT, email: actor?.email || 'nobody@aitab.de'};
  };
  const resolveAccessActor = async (env, claims) => {
    assert.equal(env, ENV);
    if (!actor) throw Object.assign(new Error('NOT_ADMIN'), {status: 403, code: 'NOT_ADMIN'});
    return {...actor, email: claims.email};
  };
  const authorizeOperation = async (env, input) => {
    assert.equal(env, ENV);
    calls.operations.push(input.operation);
    if (deny) throw Object.assign(new Error('请求被拒绝'), {status: 403, code: 'ACCESS_DENIED'});
    return true;
  };
  const handler = createAdminApi({
    env: ENV, csrfSecret: SECRET, verifyAccess, resolveAccessActor, authorizeOperation, registration,
  });
  return {calls, handler};
}

const adminRequest = (method = 'GET', {
  body, origin = ORIGIN, access = ACCESS, csrf, path = PATH, headers = {},
} = {}) => {
  const merged = new Headers(headers);
  if (origin) merged.set('Origin', origin);
  if (access) merged.set('Cf-Access-Jwt-Assertion', access);
  if (csrf !== undefined) merged.set('X-CSRF-Token', csrf);
  if (body !== undefined) merged.set('Content-Type', 'application/json');
  return new Request(ORIGIN + path, {
    method,
    headers: merged,
    ...(body !== undefined ? {body: typeof body === 'string' ? body : JSON.stringify(body)} : {}),
  });
};

test('registration read requires Access, an administrator account and the permission', async () => {
  const anonymous = harness();
  const missing = await anonymous.handler(adminRequest('GET', {access: null}));
  assert.equal(missing.status, 403);
  assert.equal((await missing.json()).error.code, 'ACCESS_DENIED');
  assert.equal(anonymous.calls.reads, 0);

  const forged = harness();
  const bad = await forged.handler(adminRequest('GET', {access: 'not-a-real-assertion'}));
  assert.equal(bad.status, 403);
  assert.equal((await bad.json()).error.code, 'ACCESS_DENIED');
  assert.equal(forged.calls.reads, 0);

  const notAdmin = harness({actor: null});
  const denied = await notAdmin.handler(adminRequest('GET'));
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error.code, 'NOT_ADMIN');
  assert.equal(notAdmin.calls.reads, 0);

  const allowed = harness();
  const ok = await allowed.handler(adminRequest('GET'));
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).data, {registrationOpen: false});
  assert.equal(ok.headers.get('Cache-Control'), 'no-store');
  assert.equal(ok.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(ok.headers.get('Access-Control-Allow-Credentials'), 'true');
  assert.equal(allowed.calls.reads, 1);
  assert.deepEqual(allowed.calls.operations, ['admin.settings.registration']);
});

test('the management surface only answers its own origin', async () => {
  const {handler} = harness();
  const response = await handler(adminRequest('GET', {origin: 'https://web.aitab.de'}));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});

test('the registration switch is guarded by the operational role set, not every admin', () => {
  for (const role of ['platform_admin', 'operations']) {
    assert.equal(can([role], 'admin.settings.registration'), true, role);
  }
  for (const role of ['app_reviewer', 'finance', 'support']) {
    assert.equal(can([role], 'admin.settings.registration'), false, role);
  }
  assert.equal(can([], 'admin.settings.registration'), false);
  assert.equal(ROLES.includes('operations'), true);
});

test('admin CSRF is bound to the Access subject, not one assertion', async () => {
  const missing = harness();
  const withoutToken = await missing.handler(adminRequest('PUT', {body: {registrationOpen: true}}));
  assert.equal(withoutToken.status, 403);
  assert.equal(missing.calls.writes.length, 0);
  assert.equal(missing.calls.operations.length, 0);

  const wrong = harness();
  const otherToken = await wrong.handler(adminRequest('PUT', {
    body: {registrationOpen: true}, csrf: csrfFor('another-subject', SECRET),
  }));
  assert.equal(otherToken.status, 403);
  assert.equal(wrong.calls.writes.length, 0);

  const crossSite = harness();
  const wrongOrigin = await crossSite.handler(adminRequest('PUT', {
    body: {registrationOpen: true}, csrf: CSRF, origin: 'https://web.aitab.de',
  }));
  assert.equal(wrongOrigin.status, 403);
  assert.equal((await wrongOrigin.json()).error.message, '请求来源不正确');
  assert.equal(crossSite.calls.writes.length, 0);
});

test('the write requires exactly one boolean field', async () => {
  const {handler, calls} = harness();
  const token = CSRF;
  const bodies = [
    'not json',
    [],
    {},
    {registrationOpen: 'true'},
    {registrationOpen: 1},
    {registrationOpen: true, extra: 'x'},
    {open: true},
  ];
  for (const body of bodies) {
    const response = await handler(adminRequest('PUT', {body, csrf: token}));
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.equal((await response.json()).error.code, 'BAD_INPUT');
  }
  assert.equal(calls.writes.length, 0);
  assert.equal(calls.reads, 0);
});

test('an allowed write attributes the change to the resolved actor', async () => {
  const {handler, calls} = harness();
  const token = CSRF;
  const response = await handler(adminRequest('PUT', {body: {registrationOpen: true}, csrf: token}));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {registrationOpen: true});
  assert.deepEqual(calls.writes, [{registrationOpen: true, actorId: 'admin-1'}]);
  assert.deepEqual(calls.operations, ['admin.settings.registration']);

  const closed = await handler(adminRequest('PUT', {body: {registrationOpen: false}, csrf: token}));
  assert.equal(closed.status, 200);
  assert.deepEqual((await closed.json()).data, {registrationOpen: false});
  assert.equal(calls.writes.at(-1).registrationOpen, false);
});

test('RBAC denial and unexpected methods never reach the store', async () => {
  const denied = harness({deny: true});
  const read = await denied.handler(adminRequest('GET'));
  assert.equal(read.status, 403);
  assert.equal((await read.json()).error.code, 'ACCESS_DENIED');
  assert.equal(denied.calls.reads, 0);

  const write = await denied.handler(adminRequest('PUT', {
    body: {registrationOpen: true}, csrf: CSRF,
  }));
  assert.equal(write.status, 403);
  assert.equal(denied.calls.writes.length, 0);

  const {handler, calls} = harness();
  const notFound = await handler(adminRequest('POST', {body: {registrationOpen: true}}));
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).error.code, 'NOT_FOUND');
  assert.equal(calls.writes.length, 0);
});

test('a database outage is reported as unavailable, never as a value', async () => {
  const {handler} = harness({
    readError: Object.assign(new Error('driver detail'), {status: 503, code: 'DB_UNAVAILABLE'}),
  });
  const response = await handler(adminRequest('GET'));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.error.code, 'DB_UNAVAILABLE');
  assert.equal(body.error.message, '服务暂不可用');
  assert.equal(body.error.retryable, true);
  assert.equal(JSON.stringify(body).includes('driver detail'), false);
});

test('the admin session hands out the subject-derived CSRF token', async () => {
  const {handler} = harness();
  const response = await handler(adminRequest('GET', {path: '/open/api/v1/session'}));
  assert.equal(response.status, 200);
  const {data} = await response.json();
  assert.equal(data.csrfToken, CSRF);
  assert.deepEqual(data.roles, ROLES);
  assert.equal(data.actor.id, 'admin-1');
});
