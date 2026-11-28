// Identity on PostgreSQL: register, login, session, profile, logout, password
// change and account deletion.
//
// Every call opens one client on the caching-disabled binding and closes it in
// `finally`. Authentication, session validity, the registration switch and all
// profile writes must never be served from a Hyperdrive cache entry, so this
// module never touches the cached binding.
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {withClient, transaction, setLocal} from '../db/pg.mjs';
import {hashPassword, verifyPassword, needsRehash} from '../security/argon2.mjs';
import {csrfFor} from '../../../webos/ddli-api/src/lib/contracts.mjs';
import {profileUpdate} from '../../../webos/ddli-lite/src/profile.mjs';
import {getRegistration} from './registration.mjs';

export const SESSION_COOKIE = '__Host-aitab_session';
export const LOCAL_SESSION_COOKIE = 'aitab_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const authFailed = () => reject(401, '用户名或密码不正确', 'AUTH_FAILED');
const badRequest = (message = '请求被拒绝') => reject(400, message, 'BAD_REQUEST');
const registrationClosed = () => reject(403, '注册未开放', 'REGISTRATION_CLOSED');
const protectedResources = () => reject(409, '账号仍有受保护资源，无法注销', 'PROTECTED_RESOURCE');

export function canonicalUsername(value) {
  if (typeof value !== 'string') throw badRequest();
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9_.@+-]{3,254}$/.test(username)) throw badRequest('用户名格式不正确');
  return username;
}

function passwordInput(value, min = 8) {
  if (typeof value !== 'string') throw badRequest();
  if (value.length < min || value.length > 128) throw badRequest('密码长度不符合要求');
  if (value.includes('\0')) throw badRequest();
  return value;
}

const newToken = () => randomBytes(32).toString('base64url');
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');
const bucketKey = (username) => createHash('sha256').update(username).digest('hex');

function userDTO(row) {
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname || '',
    avatar: row.avatar || '',
    email: row.email || '',
    roles: row.roles || [],
  };
}

export function readCookie(request, name) {
  const raw = request.headers.get('Cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

export function sessionCookie(token, {secure}) {
  const name = secure ? SESSION_COOKIE : LOCAL_SESSION_COOKIE;
  const parts = [
    `${name}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  // No Domain attribute: the cookie is host-only and never reaches a sibling origin.
  parts.push(`Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`);
  return parts.join('; ');
}

export function clearedCookie({secure}) {
  const name = secure ? SESSION_COOKIE : LOCAL_SESSION_COOKIE;
  const parts = [`${name}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

async function audit(client, {actorId, actorRole, action, resourceType, resourceId, requestId, result, detail}) {
  await client.query(
    `INSERT INTO aitab_lite.audit_events
       (actor_id, actor_role, action, resource_type, resource_id, request_id, result, detail)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [actorId, actorRole, action, resourceType, resourceId || null, requestId || null, result, detail ? JSON.stringify(detail) : null],
  );
}

// Failed attempts are charged to a hashed username bucket. The bucket never
// stores a raw username or an IP address.
async function chargeAttempt(client, username) {
  const key = bucketKey(username);
  const windowStart = new Date(Math.floor(Date.now() / LOGIN_WINDOW_MS) * LOGIN_WINDOW_MS);
  const {rows} = await client.query(
    `INSERT INTO aitab_lite.login_buckets(key, window_start, attempts)
     VALUES ($1,$2,1)
     ON CONFLICT (key) DO UPDATE
       SET attempts = CASE
             WHEN aitab_lite.login_buckets.window_start = excluded.window_start
             THEN LEAST(aitab_lite.login_buckets.attempts + 1, 1000000)
             ELSE 1 END,
           window_start = excluded.window_start
     RETURNING attempts`,
    [key, windowStart],
  );
  if (rows[0].attempts > LOGIN_MAX_ATTEMPTS) throw reject(429, '尝试次数过多，请稍后再试');
}

async function clearAttempts(client, username) {
  await client.query('DELETE FROM aitab_lite.login_buckets WHERE key = $1', [bucketKey(username)]);
}

const USER_COLUMNS = `
  m.id, m.username, m.password_hash, m.nickname, m.avatar, m.email, m.disabled,
  COALESCE((SELECT array_agg(r.role ORDER BY r.role)
            FROM aitab_lite.admin_roles r WHERE r.member_id = m.id), '{}') AS roles
`;

// Owned resources whose deletion would orphan stored bytes, erase a financial
// record, or remove an app that other accounts have added. Account deletion is
// all-or-nothing: the caller clears these first, then retries.
const PROTECTED_SQL = `
SELECT
  EXISTS (SELECT 1 FROM aitab_lite.files f
           WHERE f.owner_id = $1 AND f.status <> 'deleted') AS files,
  EXISTS (SELECT 1 FROM aitab_lite.catalog_apps a
           WHERE a.developer_id = $1) AS apps,
  EXISTS (SELECT 1 FROM aitab_lite.commerce_orders o
           WHERE o.owner_id = $1) AS orders,
  EXISTS (SELECT 1 FROM aitab_lite.admin_roles r
           WHERE r.member_id = $1) AS admin
`;

export function createIdentity({env, csrfSecret, withClientImpl = withClient}) {
  if (!env) throw new Error('env required');
  const secure = String(env.APP_ORIGIN || '').startsWith('https:');
  const sessionCookieName = secure ? SESSION_COOKIE : LOCAL_SESSION_COOKIE;
  const tokenFrom = request => readCookie(request, sessionCookieName);
  const db = (fn) => withClientImpl(env, fn);

  const json = (status, body, extraHeaders = {}) =>
    Response.json(body, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...extraHeaders,
      },
    });

  const withSession = (token) => `${sessionCookie(token, {secure})}`;

  async function register(request, requestId) {
    const body = await request.json().catch(() => null);
    if (!body) throw badRequest();
    const username = canonicalUsername(body.username);
    const password = passwordInput(body.password);

    // Refuse before spending an Argon2 hash, then re-check under the row lock in
    // the insert transaction below. Only the second read decides.
    const {registrationOpen} = await getRegistration(env, {withClientImpl});
    if (!registrationOpen) throw registrationClosed();

    const hash = await hashPassword(password);
    const id = randomUUID();

    return db(async (client) => {
      let row;
      try {
        row = await transaction(client, async (tx) => {
          await setLocal(tx, 'actor', id);
          // Share lock: an operator closing the switch waits for this insert, and
          // a registration that starts after the close reads `false`.
          const settings = await tx.query(
            'SELECT registration_open FROM aitab_lite.platform_settings WHERE singleton FOR SHARE',
          );
          if (settings.rows[0]?.registration_open !== true) throw registrationClosed();
          const inserted = await tx.query(
            `INSERT INTO aitab_lite.members(id, username, password_hash, nickname)
             VALUES ($1,$2,$3,$2)
             RETURNING id, username, nickname, avatar, email`,
            [id, username, hash],
          );
          await audit(tx, {
            actorId: id, action: 'identity.register', resourceType: 'member',
            resourceId: id, requestId, result: 'allow',
          });
          return inserted.rows[0];
        });
      } catch (error) {
        if (error?.code === '23505') throw reject(409, '用户名已被占用', 'USERNAME_TAKEN');
        throw error;
      }

      const token = newToken();
      await client.query(
        `INSERT INTO aitab_lite.sessions(token_hash, member_id, expires_at, revoked, created_at)
         VALUES ($1,$2, now() + ($3 || ' milliseconds')::interval, false, now())`,
        [tokenHash(token), row.id, String(SESSION_TTL_MS)],
      );
      return json(200, {
        data: {
          user: userDTO({...row, roles: []}),
          csrfToken: csrfFor(token, csrfSecret),
        },
      }, {'Set-Cookie': withSession(token)});
    });
  }

  async function login(request, requestId) {
    const body = await request.json().catch(() => null);
    if (!body) throw badRequest();
    const username = canonicalUsername(body.username);
    const password = passwordInput(body.password, 1);

    return db(async (client) => {
      await chargeAttempt(client, username);
      const {rows} = await client.query(
        `SELECT ${USER_COLUMNS} FROM aitab_lite.members m WHERE m.username = $1`,
        [username],
      );
      const member = rows[0];

      // Uniform failure wording: an unknown account and a wrong password are
      // indistinguishable to the caller.
      if (!member || member.disabled) {
        await audit(client, {
          actorId: member?.id || null, action: 'identity.login', resourceType: 'member',
          resourceId: member?.id || null, requestId, result: 'deny',
          detail: {reason: member ? 'disabled' : 'unknown'},
        });
        throw authFailed();
      }

      const ok = await verifyPassword(member.password_hash, password);
      if (!ok) {
        await audit(client, {
          actorId: member.id, action: 'identity.login', resourceType: 'member',
          resourceId: member.id, requestId, result: 'deny', detail: {reason: 'password'},
        });
        throw authFailed();
      }

      const token = newToken();
      await transaction(client, async (tx) => {
        await setLocal(tx, 'actor', member.id);
        // Transparent upgrade when the stored hash uses weaker parameters.
        if (needsRehash(member.password_hash)) {
          const fresh = await hashPassword(password);
          await tx.query('UPDATE aitab_lite.members SET password_hash = $1 WHERE id = $2', [fresh, member.id]);
        }
        await tx.query(
          `INSERT INTO aitab_lite.sessions(token_hash, member_id, expires_at, revoked, created_at)
           VALUES ($1,$2, now() + ($3 || ' milliseconds')::interval, false, now())`,
          [tokenHash(token), member.id, String(SESSION_TTL_MS)],
        );
        await audit(tx, {
          actorId: member.id, action: 'identity.login', resourceType: 'member',
          resourceId: member.id, requestId, result: 'allow',
        });
      });
      await clearAttempts(client, username);

      return json(200, {
        data: {user: userDTO(member), csrfToken: csrfFor(token, csrfSecret)},
      }, {'Set-Cookie': withSession(token)});
    });
  }

  async function currentSession(request) {
    const token = tokenFrom(request);
    if (!token) throw reject(401, '未登录');
    return db(async (client) => {
      const {rows} = await client.query(
        `SELECT ${USER_COLUMNS}
           FROM aitab_lite.sessions s
           JOIN aitab_lite.members m ON m.id = s.member_id
          WHERE s.token_hash = $1 AND s.revoked = false
            AND s.expires_at > now() AND m.disabled = false`,
        [tokenHash(token)],
      );
      if (!rows[0]) throw reject(401, '未登录');
      return {member: rows[0], token};
    });
  }

  async function session(request) {
    const {member, token} = await currentSession(request);
    return json(200, {data: {user: userDTO(member), csrfToken: csrfFor(token, csrfSecret)}});
  }

  async function logout(request, requestId) {
    const token = tokenFrom(request);
    if (token) {
      await db(async (client) => {
        await client.query('UPDATE aitab_lite.sessions SET revoked = true WHERE token_hash = $1', [tokenHash(token)]);
        await audit(client, {
          action: 'identity.logout', resourceType: 'session',
          resourceId: null, requestId, result: 'allow',
        });
      });
    }
    return json(200, {data: {ok: true}}, {'Set-Cookie': clearedCookie({secure})});
  }

  async function changePassword(request, requestId) {
    const {member, token} = await currentSession(request);
    const body = await request.json().catch(() => null);
    if (!body) throw badRequest();
    const current = passwordInput(body.current, 1);
    const next = passwordInput(body.next);

    return db(async (client) => {
      const ok = await verifyPassword(member.password_hash, current);
      if (!ok) throw authFailed();
      const hash = await hashPassword(next);
      await transaction(client, async (tx) => {
        await setLocal(tx, 'actor', member.id);
        await tx.query('UPDATE aitab_lite.members SET password_hash = $1 WHERE id = $2', [hash, member.id]);
        // Every other session dies; the caller's own session is replaced below.
        await tx.query(
          'UPDATE aitab_lite.sessions SET revoked = true WHERE member_id = $1',
          [member.id],
        );
        await audit(tx, {
          actorId: member.id, action: 'identity.password.change', resourceType: 'member',
          resourceId: member.id, requestId, result: 'allow',
        });
      });

      const fresh = newToken();
      await client.query(
        `INSERT INTO aitab_lite.sessions(token_hash, member_id, expires_at, revoked, created_at)
         VALUES ($1,$2, now() + ($3 || ' milliseconds')::interval, false, now())`,
        [tokenHash(fresh), member.id, String(SESSION_TTL_MS)],
      );
      return json(200, {
        data: {ok: true, csrfToken: csrfFor(fresh, csrfSecret)},
      }, {'Set-Cookie': withSession(fresh)});
    });
  }

  async function profile(request) {
    const {member} = await currentSession(request);
    return json(200, {data: {user: userDTO(member)}});
  }

  // The body carries the profile field only. `profileUpdate` accepts exactly one
  // of nickname/avatar and rejects every extra key, so a client cannot name a
  // target user or smuggle a role change into the same request.
  async function updateProfile(request, requestId) {
    const {member} = await currentSession(request);
    const body = await request.json().catch(() => null);
    let update;
    try {
      update = profileUpdate(body);
    } catch {
      throw badRequest('昵称或头像不符合要求');
    }
    const nickname = Object.hasOwn(update, 'nickname') ? update.nickname : null;
    const avatar = Object.hasOwn(update, 'avatar') ? update.avatar : null;

    return db(async (client) => {
      const user = await transaction(client, async (tx) => {
        await setLocal(tx, 'actor', member.id);
        const updated = await tx.query(
          `UPDATE aitab_lite.members
              SET nickname = COALESCE($2, nickname),
                  avatar = COALESCE($3, avatar)
            WHERE id = $1 AND disabled = false
            RETURNING id`,
          [member.id, nickname, avatar],
        );
        // The session can be revoked between the read above and this write; an
        // update that matched no row is treated as a dead session.
        if (!updated.rowCount) throw reject(401, '未登录', 'NO_SESSION');
        await audit(tx, {
          actorId: member.id,
          action: Object.hasOwn(update, 'nickname') ? 'identity.profile.nickname' : 'identity.profile.avatar',
          resourceType: 'member', resourceId: member.id, requestId, result: 'allow',
        });
        const {rows} = await tx.query(
          `SELECT ${USER_COLUMNS} FROM aitab_lite.members m WHERE m.id = $1`,
          [member.id],
        );
        return rows[0];
      });
      return json(200, {data: {user: userDTO(user)}});
    });
  }

  // Account deletion happens in one transaction: password check, protected
  // resource check, session removal and member removal commit together. A
  // failure at any step leaves the account and every session intact.
  async function deleteAccount(request, requestId) {
    const {member} = await currentSession(request);
    const body = await request.json().catch(() => null);
    if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'currentPassword')) {
      throw badRequest();
    }
    const password = passwordInput(body.currentPassword, 1);

    return db(async (client) => {
      try {
        await transaction(client, async (tx) => {
          const locked = await tx.query(
            'SELECT id, password_hash, disabled FROM aitab_lite.members WHERE id = $1 FOR UPDATE',
            [member.id],
          );
          const row = locked.rows[0];
          if (!row || row.disabled) throw reject(401, '未登录', 'NO_SESSION');
          if (!(await verifyPassword(row.password_hash, password))) throw authFailed();

          const {rows} = await tx.query(PROTECTED_SQL, [member.id]);
          const held = rows[0] || {};
          if (held.files || held.apps || held.orders || held.admin) throw protectedResources();

          await tx.query("DELETE FROM aitab_lite.documents WHERE owner_id=$1 AND kind='desktop'", [member.id]);
          await tx.query('DELETE FROM aitab_lite.sessions WHERE member_id = $1', [member.id]);
          await audit(tx, {
            actorId: member.id, action: 'identity.account.delete', resourceType: 'member',
            resourceId: member.id, requestId, result: 'allow',
          });
          await tx.query('DELETE FROM aitab_lite.members WHERE id = $1', [member.id]);
        }, {actor: member.id});
      } catch (error) {
        // A leftover legacy row still points at this member: that is a protected
        // resource, not an internal error, and nothing was committed.
        if (error?.code === '23503') throw protectedResources();
        throw error;
      }
      return json(200, {data: {ok: true}}, {'Set-Cookie': clearedCookie({secure})});
    });
  }

  return Object.freeze({
    register, login, session, logout, changePassword, currentSession, tokenFrom,
    profile, updateProfile, deleteAccount,
  });
}

export const IDENTITY_ROUTES = Object.freeze([
  ['GET', '/api/v1/auth/registration'],
  ['POST', '/api/v1/auth/register'],
  ['POST', '/api/v1/auth/login'],
  ['POST', '/api/v1/auth/logout'],
  ['GET', '/api/v1/auth/session'],
  ['POST', '/api/v1/auth/password'],
  ['GET', '/api/v1/me/profile'],
  ['PATCH', '/api/v1/me/profile'],
  ['DELETE', '/api/v1/me/account'],
]);
