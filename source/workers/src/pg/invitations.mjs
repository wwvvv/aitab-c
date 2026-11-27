// Invitations: create, preview, redeem, disable, revoke.
//
// Three invariants drive the implementation:
//   1. A GET preview never consumes a seat and never writes a row.
//   2. The seat check and the increment are one conditional UPDATE, so two
//      concurrent redemptions cannot both pass a "count < quota" read.
//   3. A grant records its source. Revoking a test invitation cannot touch a
//      purchase, and a purchase cannot be cancelled by expiring a trial.
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';

// 32-character alphabet: uppercase letters and digits with 0/O/1/I removed so a
// code read off a screen cannot be mistyped into a different valid code.
// 26 letters - {I, O} = 24, plus digits 2-9 = 8, total 32.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;
const CODE_GROUP = 5;
const CODE_ENTROPY_BITS = CODE_LENGTH * Math.log2(ALPHABET.length); // ≈ 50 bit

const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const ACCOUNT_LIMIT = 5;
const ADDRESS_LIMIT = 20;
const GLOBAL_LIMIT = 500;

const reject = (status, message, code) =>
  Object.assign(new Error(message), {status, code});

export const invalidCode = () => reject(404, '邀请无效', 'INVITE_INVALID');
export const alreadyRedeemed = () => reject(409, '已领取', 'INVITE_ALREADY_REDEEMED');

// Uniform response for every unusable code: unknown, disabled, expired, exhausted.
// Telling them apart would let a caller distinguish "guessable" from "used up".
const neutral = () => reject(404, '邀请无效', 'INVITE_INVALID');

export function codeEntropyBits() {
  return Math.round(CODE_ENTROPY_BITS * 10) / 10;
}

function generateCode() {
  // CSPRNG per character. Rejection sampling keeps the distribution flat instead
  // of folding the 0-255 range onto 32 symbols with a modulo bias.
  const limit = Math.floor(256 / ALPHABET.length) * ALPHABET.length;
  let out = '';
  while (out.length < CODE_LENGTH) {
    const bytes = randomBytes(CODE_LENGTH * 2);
    for (const byte of bytes) {
      if (byte >= limit) continue;
      out += ALPHABET[byte % ALPHABET.length];
      if (out.length === CODE_LENGTH) break;
    }
  }
  return out;
}

export const hashCode = (code) => createHash('sha256').update(code.toUpperCase()).digest('hex');

export function normaliseCode(input) {
  if (typeof input !== 'string') throw reject(400, '请求被拒绝', 'BAD_REQUEST');
  const compact = input.replace(/[\s-]/g, '').toUpperCase();
  if (!new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(compact)) throw neutral();
  return compact;
}

export const formatCode = (code) =>
  `${code.slice(0, CODE_GROUP)}-${code.slice(CODE_GROUP)}`;

// Failure counters are keyed by a digest of the dimension value, so no raw code,
// username or IP address is stored.
const failureKey = (dimension, value) =>
  createHash('sha256').update(`${dimension}\0${value}`).digest('hex');

// Failure counters live in their own transaction that commits before the
// business transaction starts. A rejected guess must still be counted: if the
// counter shared the business transaction, every failed attempt would roll back
// the increment and the limit would never be reached.
async function chargeFailures(client, dimensions) {
  const windowStart = new Date(Math.floor(Date.now() / FAILURE_WINDOW_MS) * FAILURE_WINDOW_MS);
  await client.query('BEGIN');
  const over = [];
  try {
    for (const [dimension, value, limit] of dimensions) {
      if (!value) continue;
      const {rows} = await client.query(
        `INSERT INTO aitab_lite.invitation_failures (key, window_start, attempts)
         VALUES ($1,$2,1)
         ON CONFLICT (key) DO UPDATE
           SET attempts = CASE
                 WHEN aitab_lite.invitation_failures.window_start = EXCLUDED.window_start
                 THEN LEAST(aitab_lite.invitation_failures.attempts + 1, 1000000)
                 ELSE 1 END,
               window_start = EXCLUDED.window_start
         RETURNING attempts`,
        [failureKey(dimension, value), windowStart],
      );
      if (rows[0].attempts > limit) over.push(dimension);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
  if (over.length) throw reject(429, '尝试次数过多，请稍后再试', 'INVITE_RATE_LIMITED');
}

async function clearFailures(client, dimension, value) {
  await client.query('DELETE FROM aitab_lite.invitation_failures WHERE key = $1', [failureKey(dimension, value)]);
}

// Scopes an invitation covers, resolved at redeem time so `include_future` keeps
// working when a matching app is published after the invitation was created.
async function resolveApps(client, invitation) {
  if (invitation.scope === 'app') {
    return invitation.app_id ? [invitation.app_id] : [];
  }
  if (invitation.scope === 'release') {
    const {rows} = await client.query(
      'SELECT app_id FROM aitab_lite.catalog_releases WHERE release_id = $1',
      [invitation.release_id],
    );
    return rows.map((r) => r.app_id);
  }
  // Creator scope: exactly the creator's published apps that match the tag
  // filter. A private app, another creator's app, or a re-assigned app is never
  // included implicitly.
  const {rows} = await client.query(
    `SELECT app_id FROM aitab_lite.catalog_apps
      WHERE developer_id = $1 AND visibility <> 'private'
        AND ($2 = '' OR $2 = ANY (tags))
      ORDER BY app_id`,
    [invitation.creator_id, invitation.tag_filter],
  );
  if (!invitation.include_future) {
    const {rows: atCreation} = await client.query(
      `SELECT app_id FROM aitab_lite.catalog_apps
        WHERE developer_id = $1 AND created_at <= $2 AND visibility <> 'private'
          AND ($3 = '' OR $3 = ANY (tags))`,
      [invitation.creator_id, invitation.created_at, invitation.tag_filter],
    );
    const allowed = new Set(atCreation.map((r) => r.app_id));
    return rows.map((r) => r.app_id).filter((id) => allowed.has(id));
  }
  return rows.map((r) => r.app_id);
}

export async function createInvitation(env, {creatorId, input, requestId}) {
  const scope = input?.scope;
  if (!['app', 'release', 'creator'].includes(scope)) {
    throw reject(400, '邀请范围不正确', 'BAD_SCOPE');
  }
  const quota = Number(input.quota);
  if (!Number.isInteger(quota) || quota < 1 || quota > 100000) {
    throw reject(400, '名额不正确', 'BAD_QUOTA');
  }
  const trialDays = Number(input.trialDays || 0);
  if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 3650) {
    throw reject(400, '试用天数不正确', 'BAD_TRIAL');
  }

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    // Ownership check: a creator may only invite a range they manage.
    if (scope === 'app') {
      const {rows} = await client.query(
        'SELECT developer_id FROM aitab_lite.catalog_apps WHERE app_id = $1',
        [String(input.appId || '')],
      );
      if (!rows[0]) throw reject(404, '应用不存在', 'APP_NOT_FOUND');
      if (rows[0].developer_id !== creatorId) throw reject(403, '请求被拒绝', 'NOT_OWNER');
    }
    if (scope === 'release') {
      const {rows} = await client.query(
        `SELECT a.developer_id FROM aitab_lite.catalog_releases r
           JOIN aitab_lite.catalog_apps a ON a.app_id = r.app_id
          WHERE r.release_id = $1`,
        [String(input.releaseId || '')],
      );
      if (!rows[0]) throw reject(404, '版本不存在', 'RELEASE_NOT_FOUND');
      if (rows[0].developer_id !== creatorId) throw reject(403, '请求被拒绝', 'NOT_OWNER');
    }

    // Retry on digest collision. 50 bits makes a collision unlikely, and the
    // unique index turns it into a retry rather than a duplicate.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const code = generateCode();
      const id = randomUUID();
      try {
        const created = await transaction(client, async (tx) => {
          await setLocal(tx, 'actor', creatorId);
          const {rows} = await tx.query(
            `INSERT INTO aitab_lite.invitations
               (id, creator_id, scope, app_id, release_id, tag_filter, include_future,
                code_hash, code_tail, quota, trial_days, claim_deadline, grant_deadline)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
             RETURNING id, scope, app_id, release_id, quota, trial_days, disabled, created_at`,
            [
              id, creatorId, scope,
              scope === 'app' ? String(input.appId) : null,
              scope === 'release' ? String(input.releaseId) : null,
              String(input.tagFilter || ''),
              Boolean(input.includeFuture),
              hashCode(code), code.slice(-4), quota, trialDays,
              input.claimDeadline ? new Date(input.claimDeadline) : null,
              input.grantDeadline ? new Date(input.grantDeadline) : null,
            ],
          );
          await tx.query(
            `INSERT INTO aitab_lite.audit_events
               (actor_id, action, resource_type, resource_id, request_id, result, detail)
             VALUES ($1,'invitation.create','invitation',$2,$3,'allow',$4)`,
            [creatorId, id, requestId || null, JSON.stringify({scope, quota})],
          );
          return rows[0];
        });
        return {
          id: created.id,
          // The plaintext code is returned exactly once, at creation, and never stored.
          code: formatCode(code),
          scope: created.scope,
          appId: created.app_id,
          releaseId: created.release_id,
          quota: created.quota,
          trialDays: created.trial_days,
          entropyBits: codeEntropyBits(),
        };
      } catch (error) {
        if (error?.code === '23505') continue;
        throw error;
      }
    }
    throw reject(503, '服务暂不可用', 'CODE_GENERATION_FAILED');
  });
}

// Preview: read-only. No row is written, no counter moves, so a link unfurler or
// a social preview bot costs nothing.
export async function previewInvitation(env, {code}) {
  const normalised = normaliseCode(code);
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT i.id, i.scope, i.app_id, i.creator_id, i.quota, i.redeemed_count,
              i.trial_days, i.disabled, i.claim_deadline
         FROM aitab_lite.invitations i
        WHERE i.code_hash = $1`,
      [hashCode(normalised)],
    );
    const row = rows[0];
    if (!row) throw neutral();
    if (row.disabled) throw neutral();
    if (row.claim_deadline && row.claim_deadline <= new Date()) throw neutral();

    const appIds = await resolveApps(client, {...row, created_at: new Date()});
    const {rows: apps} = await client.query(
      `SELECT app_id, name, summary, icon_url, kind
         FROM aitab_lite.catalog_apps
        WHERE app_id = ANY ($1::text[]) AND status = 'published' AND visibility <> 'private'`,
      [appIds],
    );
    return {
      id: row.id,
      // Minimum needed to render the page: no creator identity, no grants, no
      // tester list, no price.
      apps: apps.map((a) => ({appId: a.app_id, name: a.name, summary: a.summary, iconUrl: a.icon_url, kind: a.kind})),
      remaining: Math.max(row.quota - row.redeemed_count, 0),
      trialDays: row.trial_days,
      canRedeem: row.redeemed_count < row.quota && !row.disabled,
    };
  });
}

// Redeem: one transaction. The seat check and the increment are a single
// conditional UPDATE, and the redemption row is unique per (invitation, member).
export async function redeemInvitation(env, {code, ownerId, requestId, address}) {
  const normalised = normaliseCode(code);
  const digest = hashCode(normalised);

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    // Rate limits run before any state read so guessing is expensive, and they
    // commit independently of the outcome below.
    await chargeFailures(client, [
      ['account', ownerId, ACCOUNT_LIMIT],
      ['address', address, ADDRESS_LIMIT],
      ['global', digest, GLOBAL_LIMIT],
    ]);

    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);

      const {rows: found} = await tx.query(
        `SELECT id, creator_id, scope, app_id, release_id, tag_filter, include_future,
                quota, redeemed_count, trial_days, disabled, claim_deadline,
                grant_deadline, created_at
           FROM aitab_lite.invitations WHERE code_hash = $1 FOR UPDATE`,
        [digest],
      );
      const invitation = found[0];
      if (!invitation || invitation.disabled) throw neutral();
      if (invitation.claim_deadline && invitation.claim_deadline <= new Date()) throw neutral();

      // Already redeemed: return the existing result without consuming a seat.
      const {rows: existing} = await tx.query(
        'SELECT redeemed_at FROM aitab_lite.invitation_redemptions WHERE invitation_id = $1 AND owner_id = $2',
        [invitation.id, ownerId],
      );
      if (existing[0]) {
        const appIds = await resolveApps(tx, invitation);
        return {id: invitation.id, appIds, alreadyRedeemed: true, redeemedAt: existing[0].redeemed_at};
      }

      // Conditional increment: the WHERE clause carries the seat check, so two
      // concurrent transactions cannot both succeed on the last seat.
      const {rows: seated} = await tx.query(
        `UPDATE aitab_lite.invitations
            SET redeemed_count = redeemed_count + 1
          WHERE id = $1 AND NOT disabled AND redeemed_count < quota
          RETURNING redeemed_count, quota`,
        [invitation.id],
      );
      if (!seated[0]) throw neutral();

      await tx.query(
        `INSERT INTO aitab_lite.invitation_redemptions (invitation_id, owner_id)
         VALUES ($1, $2)`,
        [invitation.id, ownerId],
      );

      const appIds = await resolveApps(tx, invitation);
      const expiresAt = invitation.grant_deadline
        ? new Date(invitation.grant_deadline)
        : invitation.trial_days > 0
          ? new Date(Date.now() + invitation.trial_days * 86400000)
          : null;

      for (const appId of appIds) {
        // Invitation access and the trial entitlement are separate sources: the
        // invitation grants eligibility, the trial carries its own expiry.
        await tx.query(
          `INSERT INTO aitab_lite.access_grants
             (id, owner_id, app_id, source, invitation_id, expires_at)
           VALUES ($1,$2,$3,'invitation',$4,$5)`,
          [randomUUID(), ownerId, appId, invitation.id, invitation.grant_deadline ? expiresAt : null],
        );
        if (invitation.trial_days > 0) {
          await tx.query(
            `INSERT INTO aitab_lite.access_grants
               (id, owner_id, app_id, source, invitation_id, expires_at)
             VALUES ($1,$2,$3,'trial',$4,$5)
             ON CONFLICT DO NOTHING`,
            [randomUUID(), ownerId, appId, invitation.id, expiresAt],
          );
        }
      }

      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,'invitation.redeem','invitation',$2,$3,'allow',$4)`,
        [ownerId, invitation.id, requestId || null,
          JSON.stringify({apps: appIds.length, seat: seated[0].redeemed_count})],
      );

      await clearFailures(tx, 'account', ownerId);
      return {
        id: invitation.id,
        appIds,
        alreadyRedeemed: false,
        remaining: Math.max(seated[0].quota - seated[0].redeemed_count, 0),
        trialDays: invitation.trial_days,
        expiresAt,
      };
    });
  });
}

// Disabling stops future claims. Grants already issued stay valid; removing them
// is a separate, audited decision.
export async function disableInvitation(env, {id, actorId, requestId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const {rows} = await tx.query(
        `UPDATE aitab_lite.invitations SET disabled = true
          WHERE id = $1 AND creator_id = $2 AND NOT disabled
          RETURNING id`,
        [id, actorId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, request_id, result)
         VALUES ($1,'invitation.disable','invitation',$2,$3,$4)`,
        [actorId, id, requestId || null, rows[0] ? 'allow' : 'deny'],
      );
      if (!rows[0]) throw reject(404, '邀请不存在', 'INVITE_NOT_FOUND');
      return {id, disabled: true};
    });
  });
}

// Revoking one grant removes only that source. A purchase row for the same app
// is a different row and stays untouched.
export async function revokeGrant(env, {grantId, actorId, requestId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const {rows} = await tx.query(
        `SELECT g.id, g.owner_id, g.app_id, g.source, g.invitation_id,
                i.creator_id
           FROM aitab_lite.access_grants g
           LEFT JOIN aitab_lite.invitations i ON i.id = g.invitation_id
          WHERE g.id = $1`,
        [grantId],
      );
      const grant = rows[0];
      if (!grant) throw reject(404, '授权不存在', 'GRANT_NOT_FOUND');
      // The creator who issued the invitation may revoke it; a platform admin
      // path is handled by the management API, not here.
      if (grant.creator_id !== actorId) throw reject(403, '请求被拒绝', 'NOT_OWNER');

      await tx.query(
        `UPDATE aitab_lite.access_grants SET revoked_at = now()
          WHERE id = $1 AND revoked_at IS NULL`,
        [grantId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,'invitation.grant.revoke','grant',$2,$3,'allow',$4)`,
        [actorId, grantId, requestId || null,
          JSON.stringify({ownerId: grant.owner_id, appId: grant.app_id, source: grant.source})],
      );
      return {id: grantId, appId: grant.app_id, source: grant.source, revoked: true};
    });
  });
}

// Effective access for one account and app, in the documented priority order:
// account state, any live access source, then the target release.
export async function effectiveAccess(env, {ownerId, appId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT g.source, g.expires_at, g.revoked_at
         FROM aitab_lite.access_grants g
        WHERE g.owner_id = $1 AND g.app_id = $2
        ORDER BY CASE g.source WHEN 'purchase' THEN 0 WHEN 'invitation' THEN 1 ELSE 2 END`,
      [ownerId, appId],
    );
    const live = rows.filter((r) => !r.revoked_at && (!r.expires_at || r.expires_at > new Date()));
    const expiredTrial = rows.some((r) => r.source === 'trial' && r.expires_at && r.expires_at <= new Date());
    return {
      sources: [...new Set(live.map((r) => r.source))],
      granted: live.length > 0,
      trialExpired: expiredTrial && live.length === 0,
      purchased: live.some((r) => r.source === 'purchase'),
    };
  });
}
