// Unified catalogue: one model for apps and games.
//
// Visibility is decided in SQL, not in the response mapper. Three readers see
// three different sets:
//   anonymous        status='published' AND visibility='public'
//   signed-in        the above plus apps the account holds a live grant for
//   owner/creator    the above plus their own rows in any state
//
// Search, detail, share metadata and the library endpoint all call the same
// predicate, so a private or invitation-only row cannot leak through a side
// door such as an OG payload.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal} from '../db/pg.mjs';

export const SHARE_BASE = 'https://aitab.de/store';
const PAGE_MAX = 60;

const reject = (status, message, code) =>
  Object.assign(new Error(message), {status, code});

export const notFound = () => reject(404, '应用不存在', 'APP_NOT_FOUND');
export const accessRequired = () => reject(403, '需要受邀访问', 'ACCESS_REQUIRED');

export function shareUrl(appId) {
  return `${SHARE_BASE}/${encodeURIComponent(appId)}`;
}

// The visibility predicate. `params` positions must match the argument order.
// $1 = viewer id ('' for anonymous)
const VISIBLE = `(
  a.status = 'published' AND a.visibility = 'public'
  OR ($1 <> '' AND a.developer_id = $1)
  OR ($1 <> '' AND EXISTS (
        SELECT 1 FROM aitab_lite.access_grants g
         WHERE g.owner_id = $1 AND g.app_id = a.app_id
           AND g.revoked_at IS NULL
           AND (g.expires_at IS NULL OR g.expires_at > now())))
)`;

const APP_COLUMNS = `
  a.app_id, a.kind, a.name, a.summary, a.description, a.icon_url, a.cover_url,
  a.tags, a.visibility, a.developer_id, a.status, a.sort_order
`;

// Device icons come only from verified targets of the newest published release.
// A row without evidence contributes no icon, so an unverified claim never
// renders as a supported device.
const DEVICES = `
  COALESCE((
    SELECT json_agg(json_build_object('device', t.device, 'display', t.display) ORDER BY t.device)
      FROM aitab_lite.catalog_targets t
      JOIN aitab_lite.catalog_releases r ON r.release_id = t.release_id
     WHERE r.app_id = a.app_id AND r.status = 'published' AND t.verified
  ), '[]'::json) AS devices
`;

function normalise(row) {
  return {
    appId: row.app_id,
    kind: row.kind,
    name: row.name,
    summary: row.summary,
    description: row.description,
    iconUrl: row.icon_url,
    coverUrl: row.cover_url,
    tags: row.tags || [],
    visibility: row.visibility,
    developerId: row.developer_id,
    status: row.status,
    sortOrder: row.sort_order,
    devices: typeof row.devices === 'string' ? JSON.parse(row.devices) : (row.devices || []),
    shareUrl: shareUrl(row.app_id),
    ratingCount: Number(row.rating_count || 0),
    ratingAverage: row.rating_average === null || row.rating_average === undefined
      ? null
      : Math.round(Number(row.rating_average) * 100) / 100,
  };
}

export async function listPublicApps(env, {query = '', kind = '', tag = '', page = 1, pageSize = 24} = {}) {
  const size = Math.min(Math.max(Number(pageSize) || 24, 1), PAGE_MAX);
  const offset = (Math.max(Number(page) || 1, 1) - 1) * size;
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT ${APP_COLUMNS}, ${DEVICES},
              s.rating_count, s.rating_average
         FROM aitab_lite.catalog_apps a
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS rating_count, avg(r.rating) AS rating_average
             FROM aitab_lite.app_ratings r WHERE r.app_id = a.app_id
         ) s ON true
        WHERE ${VISIBLE}
          AND ($2 = '' OR a.kind = $2)
          AND ($3 = '' OR $4 = ANY (a.tags))
          AND ($5 = '' OR a.name ILIKE '%' || $5 || '%' OR a.summary ILIKE '%' || $5 || '%')
        ORDER BY a.sort_order, a.app_id
        LIMIT $6 OFFSET $7`,
      ['', kind, tag, tag, query, size, offset],
    );
    const {rows: counted} = await client.query(
      `SELECT count(*)::int AS total
         FROM aitab_lite.catalog_apps a
        WHERE ${VISIBLE} AND ($2 = '' OR a.kind = $2)
          AND ($3 = '' OR $4 = ANY (a.tags))
          AND ($5 = '' OR a.name ILIKE '%' || $5 || '%' OR a.summary ILIKE '%' || $5 || '%')`,
      ['', kind, tag, tag, query],
    );
    return {items: rows.map(normalise), total: counted[0].total, page: Number(page) || 1, pageSize: size};
  });
}

async function readApp(client, appId, viewerId) {
  const {rows} = await client.query(
    `SELECT ${APP_COLUMNS}, ${DEVICES},
            s.rating_count, s.rating_average,
            ($1 <> '' AND EXISTS (SELECT 1 FROM aitab_lite.user_apps u
                                   WHERE u.owner_id = $1 AND u.app_id = a.app_id)) AS in_library,
            ($1 <> '' AND EXISTS (SELECT 1 FROM aitab_lite.app_favorites f
                                   WHERE f.owner_id = $1 AND f.app_id = a.app_id)) AS favorited
       FROM aitab_lite.catalog_apps a
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS rating_count, avg(r.rating) AS rating_average
           FROM aitab_lite.app_ratings r WHERE r.app_id = a.app_id
       ) s ON true
      WHERE a.app_id = $2 AND ${VISIBLE}`,
    [viewerId, appId],
  );
  return rows[0] || null;
}

export async function getApp(env, appId, viewerId = '') {
  return withClient(env, async (client) => {
    const row = await readApp(client, appId, viewerId);
    if (!row) {
      // A row that exists but is not visible to this viewer is a permissions
      // answer, not a missing app; the two must not be conflated for owners.
      const exists = await client.query(
        'SELECT 1 FROM aitab_lite.catalog_apps WHERE app_id = $1', [appId],
      );
      if (exists.rowCount) throw accessRequired();
      throw notFound();
    }
    return {
      ...normalise(row),
      inLibrary: Boolean(row.in_library),
      favorited: Boolean(row.favorited),
    };
  });
}

// Share metadata is a strict subset: only public fields of a public app.
export async function shareMetadata(env, appId) {
  const app = await getApp(env, appId, '');
  return {
    appId: app.appId,
    name: app.name,
    summary: app.summary,
    iconUrl: app.iconUrl,
    coverUrl: app.coverUrl,
    kind: app.kind,
    canonical: app.shareUrl,
  };
}

// Adding to the library is idempotent in one transaction. It never creates or
// modifies desktop layout; those are separate user choices.
export async function addToLibrary(env, {appId, ownerId, requestId}) {
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);
      const app = await tx.query(
        `SELECT a.app_id, a.name, a.visibility,
                EXISTS (SELECT 1 FROM aitab_lite.access_grants g
                         WHERE g.owner_id = $2 AND g.app_id = a.app_id
                           AND g.revoked_at IS NULL
                           AND (g.expires_at IS NULL OR g.expires_at > now())) AS granted
           FROM aitab_lite.catalog_apps a
          WHERE a.app_id = $1 AND a.status = 'published'
          FOR SHARE OF a`,
        [appId, ownerId],
      );
      const row = app.rows[0];
      if (!row) throw notFound();
      if (row.visibility !== 'public' && !row.granted) throw accessRequired();

      const inserted = await tx.query(
        `INSERT INTO aitab_lite.user_apps (owner_id, app_id, source)
         VALUES ($1, $2, $3)
         ON CONFLICT (owner_id, app_id) DO NOTHING
         RETURNING app_id`,
        [ownerId, appId, row.visibility === 'public' ? 'free' : 'invitation'],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,'catalog.library.add','app',$2,$3,'allow',$4)`,
        [ownerId, appId, requestId || null, JSON.stringify({created: inserted.rowCount > 0})],
      );
      return {appId, name: row.name, created: inserted.rowCount > 0};
    });
  });
}

export async function listLibrary(env, ownerId) {
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT ${APP_COLUMNS}, u.source, u.added_at,
              EXISTS (SELECT 1 FROM aitab_lite.app_favorites f
                       WHERE f.owner_id = u.owner_id AND f.app_id = u.app_id) AS favorited,
              (SELECT r.rating FROM aitab_lite.app_ratings r
                WHERE r.owner_id = u.owner_id AND r.app_id = u.app_id) AS my_rating
         FROM aitab_lite.user_apps u
         JOIN aitab_lite.catalog_apps a ON a.app_id = u.app_id
        WHERE u.owner_id = $1 AND ${VISIBLE}
        ORDER BY u.added_at DESC`,
      [ownerId],
    );
    return rows.map((row) => ({
      appId: row.app_id,
      kind: row.kind,
      name: row.name,
      iconUrl: row.icon_url,
      source: row.source,
      addedAt: row.added_at,
      favorited: Boolean(row.favorited),
      myRating: row.my_rating === null ? null : Number(row.my_rating),
    }));
  });
}

export async function toggleFavorite(env, {appId, ownerId, value}) {
  if (typeof value !== 'boolean') throw reject(400, '收藏值必须是布尔值', 'BAD_FAVORITE');
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      const app = await tx.query(
        `SELECT 1 FROM aitab_lite.user_apps u JOIN aitab_lite.catalog_apps a ON a.app_id=u.app_id
          WHERE u.owner_id=$1 AND u.app_id=$2 AND ${VISIBLE}`,
        [ownerId, appId],
      );
      if (!app.rowCount) throw notFound();
      if (value) {
        await tx.query(
          `INSERT INTO aitab_lite.app_favorites (owner_id, app_id) VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [ownerId, appId],
        );
      } else {
        await tx.query(
          'DELETE FROM aitab_lite.app_favorites WHERE owner_id = $1 AND app_id = $2',
          [ownerId, appId],
        );
      }
      return {appId, favorited: value};
    });
  });
}

// Rating is one row per account and app; a second call updates in place.
export async function rateApp(env, {appId, ownerId, rating, requestId}) {
  const score = rating;
  if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) throw reject(400, '评分必须是 1 到 5', 'BAD_RATING');
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);
      const app = await tx.query(
        `SELECT 1 FROM aitab_lite.user_apps u JOIN aitab_lite.catalog_apps a ON a.app_id=u.app_id
          WHERE u.owner_id=$1 AND u.app_id=$2 AND ${VISIBLE}`,
        [ownerId, appId],
      );
      if (!app.rowCount) throw notFound();
      await tx.query(
        `INSERT INTO aitab_lite.app_ratings (owner_id, app_id, rating, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (owner_id, app_id)
         DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()`,
        [ownerId, appId, score],
      );
      const stats = await tx.query(
        `SELECT count(*)::int AS n, avg(rating) AS avg FROM aitab_lite.app_ratings WHERE app_id = $1`,
        [appId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.audit_events
           (actor_id, action, resource_type, resource_id, request_id, result, detail)
         VALUES ($1,'catalog.rating.set','app',$2,$3,'allow',$4)`,
        [ownerId, appId, requestId || null, JSON.stringify({rating: score})],
      );
      return {
        appId,
        rating: score,
        ratingCount: stats.rows[0].n,
        ratingAverage: Math.round(Number(stats.rows[0].avg) * 100) / 100,
      };
    });
  });
}

export async function removeRating(env, {appId, ownerId}) {
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      const app = await tx.query(
        `SELECT 1 FROM aitab_lite.user_apps u JOIN aitab_lite.catalog_apps a ON a.app_id=u.app_id
          WHERE u.owner_id=$1 AND u.app_id=$2 AND ${VISIBLE}`,
        [ownerId, appId],
      );
      if (!app.rowCount) throw notFound();
      await tx.query(
        'DELETE FROM aitab_lite.app_ratings WHERE owner_id = $1 AND app_id = $2',
        [ownerId, appId],
      );
      const stats = await tx.query(
        'SELECT count(*)::int AS n, avg(rating) AS avg FROM aitab_lite.app_ratings WHERE app_id = $1',
        [appId],
      );
      return {
        appId,
        rating: null,
        ratingCount: stats.rows[0].n,
        ratingAverage: stats.rows[0].avg === null ? null : Math.round(Number(stats.rows[0].avg) * 100) / 100,
      };
    });
  });
}

export const CATALOG_APP_SELECT = `SELECT ${APP_COLUMNS} FROM aitab_lite.catalog_apps a`;
export const CATALOG_VISIBLE = VISIBLE;
export {normalise as normaliseAppRow, readApp as readAppRow};
export const newId = () => randomUUID();
