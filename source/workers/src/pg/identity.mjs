// Identity on PostgreSQL: register, login, session, logout, password change.
//
// Every call opens one client on the caching-disabled binding and closes it in
// `finally`. Authentication, session validity, and password writes must never be
// served from a Hyperdrive cache entry, so this module never touches the cached
// binding.
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {hashPassword, verifyPassword, needsRehash} from '../security/argon2.mjs';
import {csrfFor} from '../../../webos/ddli-api/src/lib/contracts.mjs';

export const SESSION_COOKIE = 'aitab_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

const reject = (status, message) => Object.assign(new Error(message), {status});
const authFailed = () => reject(401, '用户名或密码不正确');
const badRequest = (message = '请求被拒绝') => reject(400, message);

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
  const parts = [
    `${SESSION_COOKIE}=${token}`,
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
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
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
  m.id, m.username, m.password_hash, m.nickname, m.email, m.disabled,
  COALESCE((SELECT array_agg(r.role ORDER BY r.role)
            FROM aitab_lite.admin_roles r WHERE r.member_id = m.id), '{}') AS roles
`;

export function createIdentity({env, csrfSecret}) {
  if (!env) throw new Error('env required');
  const secure = String(env.APP_ORIGIN || '').startsWith('https:');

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
    const hash = await hashPassword(password);
    const id = randomUUID();

    return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
      let row;
      try {
        row = await transaction(client, async (tx) => {
          await setLocal(tx, 'actor', id);
          const inserted = await tx.query(
            `INSERT INTO aitab_lite.members(id, username, password_hash, nickname)
             VALUES ($1,$2,$3,$2)
             RETURNING id, username, nickname, email`,
            [id, username, hash],
          );
          await audit(tx, {
            actorId: id, action: 'identity.register', resourceType: 'member',
            resourceId: id, requestId, result: 'allow',
          });
          return inserted.rows[0];
        });
      } catch (error) {
        if (error?.code === '23505') throw reject(409, '用户名已被占用');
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

    return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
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
    const token = readCookie(request, SESSION_COOKIE);
    if (!token) throw reject(401, '未登录');
    return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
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
    const token = readCookie(request, SESSION_COOKIE);
    if (token) {
      await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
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

    return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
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

  return Object.freeze({register, login, session, logout, changePassword, currentSession});
}

export const IDENTITY_ROUTES = Object.freeze([
  ['POST', '/api/v1/auth/register'],
  ['POST', '/api/v1/auth/login'],
  ['POST', '/api/v1/auth/logout'],
  ['GET', '/api/v1/auth/session'],
  ['POST', '/api/v1/auth/password'],
]);
