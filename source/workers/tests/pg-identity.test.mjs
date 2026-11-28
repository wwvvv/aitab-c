import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createIdentity, IDENTITY_ROUTES, SESSION_COOKIE, LOCAL_SESSION_COOKIE} from '../src/pg/identity.mjs';
import {getRegistration, setRegistration} from '../src/pg/registration.mjs';
import {createPgApi} from '../src/pg/router.mjs';
import {csrfFor} from '../../webos/ddli-api/src/lib/contracts.mjs';
import {hashPassword} from '../src/security/argon2.mjs';

const ENV = {APP_ORIGIN: 'https://aitab.de', CORS_USER_ORIGINS: ['https://aitab.de']};
const CSRF = 'csrf-secret-for-identity-tests-'.repeat(2);
const PASSWORD = 'Identity-test-password';
const AVATAR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

test('provider callbacks reject browser origins before reading or processing the event', async () => {
  const handle = createPgApi({env: ENV, csrfSecret: CSRF});
  for (const origin of ['https://app.aitab.de', 'null', ENV.APP_ORIGIN]) {
    const request = new Request(`${ENV.APP_ORIGIN}/api/v1/payments/webhook/test`, {
      method: 'POST', headers: {Origin: origin}, body: '{}',
    });
    const response = await handle(request);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'WEBHOOK_BROWSER_ORIGIN');
    assert.equal(request.bodyUsed, false);
  }
});

// In-memory stand-in for the direct PostgreSQL client. It answers only the
// statements the identity module issues and rolls state back on ROLLBACK, so a
// failed account deletion is tested as a real all-or-nothing transaction.
function fakeDatabase({
  registrationOpen = false,
  members = [],
  sessions = [],
  protected: {files = 0, apps = 0, orders = 0, admin = 0} = {},
  failMemberDelete = false,
} = {}) {
  const state = {
    settings: {registration_open: registrationOpen},
    members: new Map(members.map((member) => [member.id, {...member}])),
    sessions: sessions.map((session) => ({...session})),
    audit: [],
    protected: {files, apps, orders, admin},
  };
  const calls = [];
  let snapshot = null;

  const clone = () => ({
    settings: state.settings ? {...state.settings} : null,
    members: new Map([...state.members].map(([id, member]) => [id, {...member}])),
    sessions: state.sessions.map((session) => ({...session})),
    audit: state.audit.map((event) => ({...event})),
    protected: {...state.protected},
  });
  const row = (member) => member && {...member, roles: member.roles || []};

  async function query(sql, params = []) {
    const text = sql.replace(/\s+/g, ' ').trim();
    calls.push({sql: text, params});

    if (text === 'BEGIN') { snapshot = clone(); return {rows: [], rowCount: 0}; }
    if (text === 'COMMIT') { snapshot = null; return {rows: [], rowCount: 0}; }
    if (text === 'ROLLBACK') { if (snapshot) Object.assign(state, snapshot); snapshot = null; return {rows: [], rowCount: 0}; }
    if (text.startsWith('SELECT set_config')) return {rows: [{}], rowCount: 1};

    if (text.startsWith('SELECT registration_open FROM aitab_lite.platform_settings')) {
      return state.settings
        ? {rows: [{registration_open: state.settings.registration_open}], rowCount: 1}
        : {rows: [], rowCount: 0};
    }
    if (text.startsWith('UPDATE aitab_lite.platform_settings')) {
      if (!state.settings) return {rows: [], rowCount: 0};
      state.settings.registration_open = params[0];
      return {rows: [{registration_open: params[0]}], rowCount: 1};
    }

    if (text.startsWith('INSERT INTO aitab_lite.members')) {
      const [id, username, password_hash] = params;
      if ([...state.members.values()].some((member) => member.username === username)) {
        throw Object.assign(new Error('duplicate username'), {code: '23505'});
      }
      const member = {
        id, username, password_hash, nickname: username,
        avatar: '', email: '', disabled: false, roles: [],
      };
      state.members.set(id, member);
      return {rows: [row(member)], rowCount: 1};
    }
    if (text.startsWith('INSERT INTO aitab_lite.audit_events')) {
      // Two writers: identity passes every column as a parameter; the
      // registration switch embeds the action in the statement.
      const event = text.includes("'admin.registration.update'")
        ? {actor_id: params[0], action: 'admin.registration.update', detail: params[1]}
        : {
            actor_id: params[0], action: params[2], resource_type: params[3],
            resource_id: params[4], result: params[6], detail: params[7],
          };
      state.audit.push(event);
      return {rows: [], rowCount: 1};
    }
    if (text.startsWith('INSERT INTO aitab_lite.sessions')) {
      state.sessions.push({token_hash: params[0], member_id: params[1], revoked: false});
      return {rows: [], rowCount: 1};
    }
    if (text.includes('FROM aitab_lite.members m WHERE m.username = $1')) {
      const member = [...state.members.values()].find((item) => item.username === params[0]);
      return {rows: member ? [row(member)] : [], rowCount: member ? 1 : 0};
    }
    if (text.includes('FROM aitab_lite.sessions s JOIN aitab_lite.members m')) {
      const session = state.sessions.find(
        (item) => item.token_hash === params[0] && !item.revoked,
      );
      const member = session && state.members.get(session.member_id);
      return {rows: member && !member.disabled ? [row(member)] : [], rowCount: 0};
    }
    if (text.startsWith('SELECT m.id, m.username')) {
      const member = state.members.get(params[0]);
      return {rows: member ? [row(member)] : [], rowCount: member ? 1 : 0};
    }
    if (text.startsWith('UPDATE aitab_lite.members SET nickname = COALESCE')) {
      const member = state.members.get(params[0]);
      if (!member || member.disabled) return {rows: [], rowCount: 0};
      if (params[1] !== null) member.nickname = params[1];
      if (params[2] !== null) member.avatar = params[2];
      return {rows: [{id: member.id}], rowCount: 1};
    }
    if (text.startsWith('UPDATE aitab_lite.members SET password_hash')) {
      const member = state.members.get(params[1]);
      if (member) member.password_hash = params[0];
      return {rows: [], rowCount: member ? 1 : 0};
    }
    if (text.startsWith('UPDATE aitab_lite.sessions SET revoked = true WHERE member_id')) {
      for (const session of state.sessions) {
        if (session.member_id === params[0]) session.revoked = true;
      }
      return {rows: [], rowCount: 1};
    }
    if (text.startsWith('UPDATE aitab_lite.sessions SET revoked = true WHERE token_hash')) {
      for (const session of state.sessions) {
        if (session.token_hash === params[0]) session.revoked = true;
      }
      return {rows: [], rowCount: 1};
    }
    if (text.startsWith('SELECT id, password_hash, disabled FROM aitab_lite.members')) {
      const member = state.members.get(params[0]);
      return {
        rows: member ? [{id: member.id, password_hash: member.password_hash, disabled: member.disabled}] : [],
        rowCount: member ? 1 : 0,
      };
    }
    if (text.includes('EXISTS (SELECT 1 FROM aitab_lite.files f')) {
      const held = state.protected;
      return {
        rows: [{
          files: held.files > 0, apps: held.apps > 0,
          orders: held.orders > 0, admin: held.admin > 0,
        }],
        rowCount: 1,
      };
    }
    if (text.startsWith("DELETE FROM aitab_lite.documents WHERE owner_id=")) return {rows:[],rowCount:0};
    if (text.startsWith('DELETE FROM aitab_lite.sessions WHERE member_id')) {
      const before = state.sessions.length;
      state.sessions = state.sessions.filter((session) => session.member_id !== params[0]);
      return {rows: [], rowCount: before - state.sessions.length};
    }
    if (text.startsWith('DELETE FROM aitab_lite.members WHERE id')) {
      if (failMemberDelete) throw Object.assign(new Error('foreign key'), {code: '23503'});
      const removed = state.members.delete(params[0]);
      return {rows: [], rowCount: removed ? 1 : 0};
    }
    throw new Error('unexpected SQL: ' + text);
  }

  // transaction() talks to the same object; it never holds a second client.
  const withClient = async (env, fn) => {
    return fn({query});
  };

  return {state, calls, withClient};
}

function member(id, username, extra = {}) {
  return {
    id, username, password_hash: extra.password_hash || '',
    nickname: extra.nickname ?? username, avatar: extra.avatar || '',
    email: extra.email || '', disabled: false, roles: extra.roles || [],
  };
}

function jsonRequest(path, body, {method = 'POST', token, cookieName = SESSION_COOKIE, headers = {}, origin = 'https://aitab.de'} = {}) {
  return new Request(origin + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...(token ? {Cookie: `${cookieName}=${token}`} : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const cookieFor = (response, name = SESSION_COOKIE) =>
  response.headers.getSetCookie().find((cookie) => cookie.startsWith(name + '='));
const tokenOf = (response, name = SESSION_COOKIE) => cookieFor(response, name).split(';')[0].slice(name.length + 1);

test('local HTTP keeps the legacy cookie name for issuance, reads, rejects alternates, and logout', async () => {
  const localEnv = {APP_ORIGIN: 'http://localhost:8787', CORS_USER_ORIGINS: ['http://localhost:8787']};
  const db = fakeDatabase({registrationOpen: true, members: [member('one', 'one')]});
  const identity = createIdentity({env: localEnv, csrfSecret: CSRF, withClientImpl: db.withClient});
  const response = await identity.register(jsonRequest('/api/v1/auth/register', {
    username: 'new-user', password: PASSWORD,
  }, {origin: localEnv.APP_ORIGIN}));
  assert.equal(response.status, 200);
  const cookie = cookieFor(response, LOCAL_SESSION_COOKIE);
  assert.match(cookie, /^aitab_session=[A-Za-z0-9_-]{43};/);
  assert.doesNotMatch(cookie, /Secure/);
  const token = tokenOf(response, LOCAL_SESSION_COOKIE);
  const request = jsonRequest('/api/v1/me/profile', undefined, {
    method: 'GET', token, cookieName: LOCAL_SESSION_COOKIE, origin: localEnv.APP_ORIGIN,
  });
  assert.equal((await identity.profile(request)).status, 200);
  await assert.rejects(identity.profile(jsonRequest('/api/v1/me/profile', undefined, {
    method: 'GET', token, cookieName: SESSION_COOKIE, origin: localEnv.APP_ORIGIN,
  })), (error) => error.status === 401);
  const loggedOut = await identity.logout(jsonRequest('/api/v1/auth/logout', undefined, {
    method: 'POST', token, cookieName: LOCAL_SESSION_COOKIE, origin: localEnv.APP_ORIGIN,
  }));
  assert.match(loggedOut.headers.getSetCookie().join(';'), /aitab_session=;/);
  assert.doesNotMatch(loggedOut.headers.getSetCookie().join(';'), /__Host-aitab_session/);
  assert.match(loggedOut.headers.getSetCookie().join(';'), /Max-Age=0/);
});

test('the registration switch is read from the database and never defaults open', async () => {
  const db = fakeDatabase({registrationOpen: false});
  assert.deepEqual(await getRegistration(ENV, {withClientImpl: db.withClient}), {registrationOpen: false});

  assert.deepEqual(
    await setRegistration(ENV, true, 'admin-1', {withClientImpl: db.withClient}),
    {registrationOpen: true},
  );
  assert.equal(db.state.settings.registration_open, true);
  const event = db.state.audit.at(-1);
  assert.equal(event.action, 'admin.registration.update');
  assert.equal(event.actor_id, 'admin-1');
  assert.match(event.detail, /"registrationOpen":true/);

  await assert.rejects(
    setRegistration(ENV, 'open', 'admin-1', {withClientImpl: db.withClient}),
    (error) => error.status === 400,
  );
  await assert.rejects(
    setRegistration(ENV, true, '', {withClientImpl: db.withClient}),
    (error) => error.status === 403,
  );

  db.state.settings = null;
  await assert.rejects(
    getRegistration(ENV, {withClientImpl: db.withClient}),
    (error) => error.status === 503,
  );
});

test('registration is forced by the switch inside the insert transaction', async () => {
  const closed = fakeDatabase({registrationOpen: false});
  const closedIdentity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: closed.withClient});
  await assert.rejects(
    closedIdentity.register(jsonRequest('/api/v1/auth/register', {
      username: 'new-user', password: PASSWORD,
    })),
    (error) => error.status === 403 && error.code === 'REGISTRATION_CLOSED',
  );
  assert.equal(closed.state.members.size, 0);
  assert.equal(closed.calls.some((call) => call.sql.startsWith('INSERT INTO aitab_lite.members')), false);

  const open = fakeDatabase({registrationOpen: true});
  const identity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: open.withClient});
  const response = await identity.register(jsonRequest('/api/v1/auth/register', {
    username: 'New-User', password: PASSWORD,
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const body = await response.json();
  assert.equal(body.data.user.username, 'new-user');
  assert.equal(body.data.user.nickname, 'new-user');
  assert.equal(body.data.user.avatar, '');
  assert.deepEqual(body.data.user.roles, []);
  assert.ok(body.data.csrfToken);

  const cookie = cookieFor(response);
  assert.match(cookie, /^__Host-aitab_session=[A-Za-z0-9_-]{43};/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.equal(/Domain=/i.test(cookie), false);
  assert.equal(open.state.sessions[0].token_hash, sha256(tokenOf(response)));
  assert.equal(open.state.audit.at(-1).action, 'identity.register');
  // The gate is re-read under a share lock, not trusted from the first read.
  assert.equal(open.calls.some((call) => /FOR SHARE/.test(call.sql)), true);
});

test('profile reads and writes touch only the session account', async () => {
  const hash = await hashPassword(PASSWORD);
  const db = fakeDatabase({
    members: [member('one', 'one', {password_hash: hash}), member('two', 'two', {password_hash: hash})],
    sessions: [{token_hash: sha256('a'.repeat(43)), member_id: 'one', revoked: false}],
  });
  const identity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: db.withClient});
  const token = 'a'.repeat(43);

  const read = await identity.profile(jsonRequest('/api/v1/me/profile', undefined, {method: 'GET', token}));
  assert.equal(read.status, 200);
  const initial = (await read.json()).data.user;
  assert.equal(initial.id, 'one');
  assert.equal(initial.username, 'one');
  assert.equal(initial.avatar, '');
  assert.ok(Array.isArray(initial.roles));

  for (const body of [
    {nickname: 'ok', userId: 'two'},
    {nickname: ''},
    {nickname: 'a'.repeat(41)},
    {avatar: 'data:image/png;base64,YWJj'},
    {},
  ]) {
    await assert.rejects(
      identity.updateProfile(jsonRequest('/api/v1/me/profile', body, {method: 'PATCH', token})),
      (error) => error.status === 400,
    );
  }

  const renamed = await identity.updateProfile(
    jsonRequest('/api/v1/me/profile', {nickname: '  中文昵称  '}, {method: 'PATCH', token}),
  );
  assert.equal(renamed.status, 200);
  assert.equal((await renamed.json()).data.user.nickname, '中文昵称');
  assert.equal(db.state.members.get('two').nickname, 'two');

  const avatar = await identity.updateProfile(
    jsonRequest('/api/v1/me/profile', {avatar: AVATAR}, {method: 'PATCH', token}),
  );
  assert.equal(avatar.status, 200);
  assert.equal((await avatar.json()).data.user.avatar, AVATAR);
  assert.equal(db.state.members.get('two').avatar, '');

  db.state.sessions[0].revoked = true;
  await assert.rejects(
    identity.updateProfile(jsonRequest('/api/v1/me/profile', {nickname: '不应写入'}, {method: 'PATCH', token})),
    (error) => error.status === 401,
  );
});

test('account deletion verifies the password and refuses protected resources atomically', async () => {
  const hash = await hashPassword(PASSWORD);
  const seed = (options = {}) => fakeDatabase({
    members: [member('one', 'one', {password_hash: hash}), member('two', 'two', {password_hash: hash})],
    sessions: [
      {token_hash: sha256('a'.repeat(43)), member_id: 'one', revoked: false},
      {token_hash: sha256('b'.repeat(43)), member_id: 'two', revoked: false},
    ],
    ...options,
  });
  const token = 'a'.repeat(43);
  const remove = (identity) => identity.deleteAccount(
    jsonRequest('/api/v1/me/account', {currentPassword: PASSWORD}, {method: 'DELETE', token}),
  );

  const wrong = seed();
  const wrongIdentity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: wrong.withClient});
  await assert.rejects(
    wrongIdentity.deleteAccount(jsonRequest('/api/v1/me/account', {
      currentPassword: 'not-the-password',
    }, {method: 'DELETE', token})),
    (error) => error.status === 401,
  );
  await assert.rejects(
    wrongIdentity.deleteAccount(jsonRequest('/api/v1/me/account', {
      currentPassword: PASSWORD, userId: 'two',
    }, {method: 'DELETE', token})),
    (error) => error.status === 400,
  );
  assert.ok(wrong.state.members.has('one'));

  for (const held of [{files: 1}, {apps: 1}, {orders: 1}, {admin: 1}]) {
    const blocked = seed({protected: held});
    const identity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: blocked.withClient});
    await assert.rejects(remove(identity), (error) => error.status === 409);
    assert.ok(blocked.state.members.has('one'), 'a protected account is not partially deleted');
    assert.equal(blocked.state.sessions.filter((session) => session.member_id === 'one').length, 1);
  }

  const broken = seed({failMemberDelete: true});
  const brokenIdentity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: broken.withClient});
  await assert.rejects(remove(brokenIdentity), (error) => error.status === 409);
  assert.ok(broken.state.members.has('one'));
  assert.equal(
    broken.state.sessions.filter((session) => session.member_id === 'one').length, 1,
    'a failed delete rolls the session removal back too',
  );

  const accepted = seed();
  const identity = createIdentity({env: ENV, csrfSecret: CSRF, withClientImpl: accepted.withClient});
  const response = await remove(identity);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {data: {ok: true}});
  assert.match(cookieFor(response), /^__Host-aitab_session=;/);
  assert.match(cookieFor(response), /Max-Age=0/);
  assert.equal(accepted.state.members.has('one'), false);
  assert.equal(accepted.state.members.has('two'), true);
  assert.equal(accepted.state.sessions.some((session) => session.member_id === 'one'), false);
  assert.equal(accepted.state.sessions.some((session) => session.member_id === 'two'), true);
  const event = accepted.state.audit.at(-1);
  assert.equal(event.action, 'identity.account.delete');
  assert.equal(event.actor_id, 'one');
});

test('the platform router serves registration anonymously and enforces session, CSRF and body rules', async () => {
  const hash = await hashPassword(PASSWORD);
  const db = fakeDatabase({
    registrationOpen: true,
    members: [member('one', 'one', {password_hash: hash}), member('two', 'two', {password_hash: hash})],
    sessions: [{token_hash: sha256('a'.repeat(43)), member_id: 'one', revoked: false}],
  });
  const api = createPgApi({env: ENV, csrfSecret: CSRF, withClientImpl: db.withClient});
  const token = 'a'.repeat(43);
  const csrf = csrfFor(token, CSRF);
  const call = (path, {method = 'GET', body, headers = {}, anonymous = false, cookieName = SESSION_COOKIE} = {}) => api(new Request('https://aitab.de' + path, {
    method,
    headers: {
      Origin: 'https://aitab.de',
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      ...(anonymous ? {} : {Cookie: `${cookieName}=${token}`, 'X-CSRF-Token': csrf}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

  const registration = await call('/api/v1/auth/registration', {anonymous: true});
  assert.equal(registration.status, 200);
  assert.equal(registration.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await registration.json(), {data: {registrationOpen: true}});
  const foreign = await call('/api/v1/auth/registration', {
    anonymous: true, headers: {Origin: 'https://foreign.test'},
  });
  assert.equal(foreign.headers.get('Access-Control-Allow-Origin'), null);

  const anonymous = await api(new Request('https://aitab.de/api/v1/me/profile', {
    headers: {Origin: 'https://aitab.de'},
  }));
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.code, 'REQUEST_REJECTED');

  assert.equal((await call('/api/v1/me/profile', {cookieName: LOCAL_SESSION_COOKIE})).status, 401);
  assert.equal((await call('/api/v1/me/profile')).status, 200);
  assert.equal((await call('/api/v1/me/profile', {
    headers: {Cookie: `${LOCAL_SESSION_COOKIE}=${token}`, 'X-CSRF-Token': csrf},
  })).status, 401);
  const noCsrf = await call('/api/v1/me/profile', {
    method: 'PATCH', body: {nickname: '新昵称'}, headers: {'X-CSRF-Token': 'wrong'},
  });
  assert.equal(noCsrf.status, 403);
  assert.equal((await call('/api/v1/me/profile', {
    method: 'PATCH', body: {nickname: '新昵称'},
  })).status, 200);
  assert.equal((await call('/api/v1/me/profile', {
    method: 'PATCH', body: {nickname: '越权', userId: 'two'},
  })).status, 400);

  const localApi = createPgApi({env: {APP_ORIGIN: 'http://localhost:8787', CORS_USER_ORIGINS: ['http://localhost:8787']}, csrfSecret: CSRF, withClientImpl: db.withClient});
  assert.equal((await localApi(new Request('http://localhost:8787/api/v1/me/profile', {
    headers: {Cookie: `${LOCAL_SESSION_COOKIE}=${token}`, Origin: 'http://localhost:8787'},
  }))).status, 200);
  assert.equal((await localApi(new Request('http://localhost:8787/api/v1/me/profile', {
    headers: {Cookie: `${SESSION_COOKIE}=${token}`, Origin: 'http://localhost:8787'},
  }))).status, 401);
  const removed = await call('/api/v1/me/account', {
    method: 'DELETE', body: {currentPassword: PASSWORD},
  });
  assert.equal(removed.status, 200);
  assert.equal(db.state.members.has('one'), false);
  assert.equal(db.state.members.has('two'), true);
});

test('the identity route table covers the S4-b paths', () => {
  const keys = new Set(IDENTITY_ROUTES.map(([method, path]) => `${method} ${path}`));
  for (const key of [
    'GET /api/v1/auth/registration',
    'POST /api/v1/auth/register',
    'POST /api/v1/auth/login',
    'POST /api/v1/auth/logout',
    'GET /api/v1/auth/session',
    'POST /api/v1/auth/password',
    'GET /api/v1/me/profile',
    'PATCH /api/v1/me/profile',
    'DELETE /api/v1/me/account',
  ]) assert.equal(keys.has(key), true, key);
});
