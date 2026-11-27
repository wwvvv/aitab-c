// Launch tickets, app sessions and the bridge gateway.
//
// The whole module runs on the caching-disabled binding: a ticket that is
// consumed must be consumed for everyone, and a session nonce rotates on every
// accepted call, so none of it may be served from a cache entry.
//
// Ticket consumption is one conditional UPDATE. Two concurrent redemptions race
// on the same row; the second sees `consumed_at IS NOT NULL` and returns zero
// rows. There is no read-then-write window to lose.
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {
  resolveAccess, publicStatus, statusMessage, canLaunch, STATUS,
} from '../runtime/resolve.mjs';
import {clientsForDevice, hasReleasedClient, deviceFromHint} from '../runtime/clients.mjs';
import {shareUrl} from './catalog.mjs';

const TICKET_TTL_MS = 120_000;

// Capabilities an app frame may ask the host for. Anything else is refused by
// name, so a compromised frame cannot probe the boundary silently.
export const BRIDGE_PERMISSIONS = new Set([
  'clipboard.read',
  'clipboard.write',
  'file.pick',
  'file.save',
  'notification.show',
  'fullscreen.request',
  'fullscreen.exit',
  'storage.read',
  'storage.write',
]);

const reject = (status, message, code) =>
  Object.assign(new Error(message), {status, code});

const notFound = () => reject(404, '应用不存在', 'APP_NOT_FOUND');
const badInput = (message = '请求参数不正确') => reject(400, message, 'BAD_INPUT');

const hashTicket = (secret) => createHash('sha256').update(secret).digest('hex');
const newSecret = () => randomBytes(32).toString('base64url');
const newNonce = () => randomBytes(24).toString('base64url');

function requireDevice(value) {
  const device = deviceFromHint(value);
  if (!device) throw badInput('设备类型不正确');
  return device;
}

function originOf(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

// Where app frames are loaded from. A deployment sets APP_RUNTIME_ORIGIN once the
// runtime domain exists; until then it falls back to the host origin, which is
// the single-origin local mode the isolation checks exercise on two ports.
export function runtimeOrigin(env) {
  for (const candidate of [env?.APP_RUNTIME_ORIGIN, env?.APP_ORIGIN]) {
    const origin = originOf(candidate);
    if (origin) return origin;
  }
  throw Object.assign(new Error('运行域未配置'), {
    status: 500, code: 'RUNTIME_ORIGIN_MISSING',
  });
}

export function hostOrigin(env) {
  for (const candidate of [env?.APP_ORIGIN, 'https://aitab.de']) {
    const origin = originOf(candidate);
    if (origin) return origin;
  }
  return 'https://aitab.de';
}

// The frame policy handed to the runtime domain. A frame may only be embedded by
// the host origin, never by the runtime origin itself and never by any other site.
export function framePolicy(env) {
  return {
    frameAncestors: [hostOrigin(env)],
    sandbox: 'allow-scripts allow-same-origin allow-forms allow-downloads allow-popups',
  };
}

// Facts for one (account, app, device). One statement, so the decision never sees
// a row that was updated between two reads.
const FACTS_SQL = `
SELECT a.app_id,
       r.release_id,
       t.display,
       (t.verified IS TRUE) AS device_supported,
       EXISTS (SELECT 1 FROM aitab_lite.user_apps u
                WHERE u.owner_id = $2 AND u.app_id = a.app_id) AS added,
       (
         (a.status = 'published' AND a.visibility = 'public')
         OR a.developer_id = $2
         OR EXISTS (SELECT 1 FROM aitab_lite.access_grants g
                     WHERE g.owner_id = $2 AND g.app_id = a.app_id
                       AND g.revoked_at IS NULL
                       AND (g.expires_at IS NULL OR g.expires_at > now()))
       ) AS visible,
       EXISTS (SELECT 1 FROM aitab_lite.access_grants g
                WHERE g.owner_id = $2 AND g.app_id = a.app_id
                  AND g.revoked_at IS NULL
                  AND (g.expires_at IS NULL OR g.expires_at > now())
                  AND g.source IN ('invitation','purchase')) AS grant_live,
       EXISTS (SELECT 1 FROM aitab_lite.access_grants g
                WHERE g.owner_id = $2 AND g.app_id = a.app_id
                  AND g.revoked_at IS NULL
                  AND (g.expires_at IS NULL OR g.expires_at > now())
                  AND g.source = 'purchase') AS purchased,
       EXISTS (SELECT 1 FROM aitab_lite.access_grants g
                WHERE g.owner_id = $2 AND g.app_id = a.app_id
                  AND g.revoked_at IS NULL
                  AND g.source = 'trial'
                  AND g.expires_at IS NOT NULL AND g.expires_at <= now()) AS trial_expired,
       EXISTS (SELECT 1 FROM aitab_lite.catalog_products p
                WHERE p.app_id = a.app_id) AS paid,
       COALESCE((SELECT s.suspended FROM aitab_lite.app_publication_state s
                  WHERE s.app_id = a.app_id), false) AS suspended
  FROM aitab_lite.catalog_apps a
  LEFT JOIN LATERAL (
    SELECT release_id FROM aitab_lite.catalog_releases
     WHERE app_id = a.app_id AND status = 'published'
     ORDER BY published_at DESC NULLS LAST LIMIT 1
  ) r ON true
  LEFT JOIN aitab_lite.catalog_targets t
         ON t.release_id = r.release_id AND t.device = $3
 WHERE a.app_id = $1`;

function factsFromRow(row) {
  return {
    dbAvailable: true,
    suspended: row.suspended === true,
    added: row.added === true,
    visibleToAccount: row.visible === true,
    playable: typeof row.release_id === 'string' && row.release_id.length > 0,
    grantLive: row.grant_live === true,
    trialExpired: row.trial_expired === true,
    purchaseRequired: row.paid === true && row.purchased !== true,
    deviceSupported: row.device_supported === true,
    runtimeSupported: row.device_supported === true,
    capabilitiesSatisfied: true,
  };
}

async function loadFacts(client, {actorId, appId, device}) {
  const {rows} = await client.query(FACTS_SQL, [appId, actorId, device]);
  if (!rows.length) return null;
  return {row: rows[0], facts: factsFromRow(rows[0])};
}

// Resolution answer shared by the resolve and ticket endpoints, so a ticket can
// never be minted for a state the resolve endpoint would not allow.
async function decide(client, {env, actorId, appId, device}) {
  const loaded = await loadFacts(client, {actorId, appId, device});
  if (!loaded) throw notFound();
  const {row, facts} = loaded;
  facts.releasedCompatibleClient = hasReleasedClient(device);
  const internal = resolveAccess(facts);
  const status = publicStatus(internal);
  return {
    internal,
    body: {
      status,
      appId: row.app_id,
      detailUrl: shareUrl(row.app_id),
      message: statusMessage(internal),
      ...(status === STATUS.READY ? {
        releaseId: row.release_id,
        targetId: `${row.release_id}:${device}`,
        display: row.display,
      } : {}),
      ...(status === STATUS.DEVICE_UNSUPPORTED ? {
        deviceClass: device,
        message: statusMessage(internal),
      } : {}),
      ...(status === STATUS.CLIENT_REQUIRED || status === STATUS.CLIENT_NOT_RELEASED ? {
        deviceClass: device,
        clients: clientsForDevice(device),
        message: statusMessage(internal),
      } : {}),
      ...(status === STATUS.TRIAL_EXPIRED || status === STATUS.PURCHASE_REQUIRED ? {
        message: statusMessage(internal),
      } : {}),
    },
  };
}

export async function resolveApp(env, {actorId, appId, device}) {
  const wanted = requireDevice(device);
  if (typeof appId !== 'string' || !appId) throw badInput('缺少 appId');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {body} = await decide(client, {env, actorId, appId, device: wanted});
    return {...body, device: wanted, framePolicy: framePolicy(env)};
  });
}

// Issues a ticket only when the current resolution is `ready`. Re-resolving here
// is deliberate: the caller passes the answer it saw, and the server decides
// again rather than trusting it.
export async function issueTicket(env, {actorId, appId, device}) {
  const wanted = requireDevice(device);
  if (typeof appId !== 'string' || !appId) throw badInput('缺少 appId');
  const origin = runtimeOrigin(env);

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {internal, body} = await decide(client, {env, actorId, appId, device: wanted});
    if (!canLaunch(internal)) {
      throw Object.assign(new Error(body.message || '当前不可启动'), {
        status: 409, code: 'NOT_LAUNCHABLE', resolveStatus: body.status,
      });
    }

    const id = randomUUID();
    const secret = newSecret();
    const expiresAt = new Date(Date.now() + TICKET_TTL_MS);

    await transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      // A reload before the previous ticket was used must invalidate it, or two
      // tabs could each hold a usable ticket for the same frame.
      await tx.query(
        `UPDATE aitab_lite.launch_tickets SET consumed_at = now()
          WHERE owner_id = $1 AND app_id = $2 AND consumed_at IS NULL`,
        [actorId, appId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.launch_tickets
           (id, ticket_hash, owner_id, app_id, release_id, device, display, origin, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, hashTicket(secret), actorId, appId, body.releaseId, wanted, body.display, origin, expiresAt],
      );
    });

    return {
      ticketId: id,
      secret,
      appId,
      releaseId: body.releaseId,
      device: wanted,
      display: body.display,
      runtimeOrigin: origin,
      expiresAt: expiresAt.toISOString(),
      framePolicy: framePolicy(env),
    };
  });
}

// Consumes a ticket and opens a session. The error code distinguishes the five
// failure causes so a caller can tell "reused" from "never existed".
export async function consumeTicket(env, {actorId, ticketId, secret, runtimeOrigin: claimed}) {
  if (typeof ticketId !== 'string' || !ticketId) throw badInput('缺少 ticketId');
  if (typeof secret !== 'string' || secret.length < 32) throw badInput('缺少票据凭据');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id, owner_id, app_id, release_id, device, display, origin, expires_at, consumed_at
         FROM aitab_lite.launch_tickets WHERE id = $1`,
      [ticketId],
    );
    if (!rows.length) throw reject(404, '票据不存在', 'TICKET_NOT_FOUND');
    const ticket = rows[0];

    if (ticket.owner_id !== actorId) throw reject(403, '票据不属于该账号', 'TICKET_OWNER');
    if (ticket.consumed_at) throw reject(403, '票据已使用', 'TICKET_CONSUMED');
    if (new Date(ticket.expires_at).getTime() <= Date.now()) {
      throw reject(403, '票据已过期', 'TICKET_EXPIRED');
    }
    // The ticket names the origin the frame will be loaded from. A caller that
    // claims a different one is either a stale tab or a replay against another
    // origin; both are refused before the consuming UPDATE runs.
    const wantedOrigin = originOf(claimed) || runtimeOrigin(env);
    if (wantedOrigin !== ticket.origin) {
      throw reject(403, '票据与运行域不匹配', 'TICKET_ORIGIN');
    }

    const consumed = await client.query(
      `UPDATE aitab_lite.launch_tickets SET consumed_at = now()
        WHERE id = $1 AND ticket_hash = $2 AND owner_id = $3
          AND origin = $4 AND consumed_at IS NULL AND expires_at > now()
        RETURNING app_id, release_id, device, display, origin`,
      [ticketId, hashTicket(secret), actorId, wantedOrigin],
    );
    // Lost the race, or the secret was wrong: both land here with no row.
    if (!consumed.rows.length) throw reject(403, '票据无法兑换', 'TICKET_REJECTED');

    const row = consumed.rows[0];
    const sessionId = randomUUID();
    const nonce = newNonce();
    await client.query(
      `INSERT INTO aitab_lite.app_sessions
         (id, owner_id, app_id, release_id, ticket_id, origin, nonce)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [sessionId, actorId, row.app_id, row.release_id, ticketId, row.origin, nonce],
    );

    return {
      sessionId,
      appId: row.app_id,
      releaseId: row.release_id,
      device: row.device,
      display: row.display,
      runtimeOrigin: row.origin,
      entryUrl: `${row.origin}/${encodeURIComponent(row.app_id)}/`,
      bridgeNonce: nonce,
      framePolicy: framePolicy(env),
    };
  });
}

export async function endSession(env, {actorId, sessionId}) {
  if (typeof sessionId !== 'string' || !sessionId) throw badInput('缺少 sessionId');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.app_sessions
          SET ended_at = now(), last_seen_at = now()
        WHERE id = $1 AND owner_id = $2 AND ended_at IS NULL
        RETURNING id`,
      [sessionId, actorId],
    );
    return {ended: rows.length === 1, sessionId};
  });
}

// The bridge gateway. Frames talk to the host over postMessage; anything that
// needs authority (clipboard, file pickers, storage) lands here through the host,
// carrying the frame's origin and the session nonce.
//
// Three checks, all server-side: the origin must be the one the session was
// opened for, the nonce must match, and the permission must be on the list. A
// failed call rotates nothing, so a caller cannot burn a nonce by guessing.
export async function bridgeCall(env, {actorId, sessionId, nonce, origin, permission, payload = {}}) {
  if (typeof sessionId !== 'string' || !sessionId) throw badInput('缺少 sessionId');
  if (typeof permission !== 'string' || !permission) throw badInput('缺少 permission');
  if (!BRIDGE_PERMISSIONS.has(permission)) {
    throw reject(403, '能力不在允许范围', 'BRIDGE_PERMISSION');
  }

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id, owner_id, app_id, origin, nonce, ended_at
         FROM aitab_lite.app_sessions WHERE id = $1`,
      [sessionId],
    );
    if (!rows.length) throw reject(404, '会话不存在', 'SESSION_NOT_FOUND');
    const session = rows[0];

    if (session.owner_id !== actorId) throw reject(403, '会话不属于该账号', 'SESSION_OWNER');
    if (session.ended_at) throw reject(403, '会话已结束', 'SESSION_ENDED');
    if (originOf(origin) !== session.origin) {
      throw reject(403, '消息来源不正确', 'BRIDGE_ORIGIN');
    }
    if (typeof nonce !== 'string' || nonce !== session.nonce) {
      throw reject(403, '桥凭据不正确', 'BRIDGE_NONCE');
    }

    const rotated = newNonce();
    const updated = await client.query(
      `UPDATE aitab_lite.app_sessions
          SET nonce = $2, last_seen_at = now()
        WHERE id = $1 AND nonce = $3 AND ended_at IS NULL
        RETURNING id`,
      [sessionId, rotated, session.nonce],
    );
    // Another caller rotated first: the nonce this request carried is spent.
    if (!updated.rows.length) throw reject(403, '桥凭据已被使用', 'BRIDGE_NONCE_REUSED');

    return {
      accepted: true,
      permission,
      appId: session.app_id,
      // The host performs the work; the gateway authorises and rotates.
      handle: {permission, payload},
      nextNonce: rotated,
    };
  });
}

export function listClients(device) {
  const wanted = requireDevice(device);
  return {device: wanted, clients: clientsForDevice(wanted)};
}

