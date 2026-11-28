import {withClient} from '../db/pg.mjs';

// The bucket holds both public and restricted releases; a key is never proof
// that an object may be served. Re-read the authoritative pointer every time.
export async function readPublicPackage(env, pathname) {
  const match = /^\/([a-z][a-z0-9.-]{2,95})\/(\d+\.\d+\.\d+)\/(.*)$/u.exec(pathname);
  if (!match || match[1] === 'preview') return null;
  const [, appId, version, raw] = match;
  let path;
  try { path = decodeURIComponent(raw); } catch { return null; }
  if (/%(?:2f|5c)/i.test(raw) || /[%\\\x00-\x1f\x7f]/.test(path) || (path && path.split('/').some(s => !s || s === '.' || s === '..'))) return null;
  const {rows} = await withClient(env, client => client.query(`
    SELECT r.manifest->>'entry' AS entry FROM aitab_lite.catalog_apps a
    JOIN aitab_lite.app_release_pointer p ON p.app_id=a.app_id AND p.channel='stable'
    JOIN aitab_lite.catalog_releases r ON r.release_id=p.release_id AND r.app_id=a.app_id
    LEFT JOIN aitab_lite.app_publication_state s ON s.app_id=a.app_id
    WHERE a.app_id=$1 AND r.version=$2 AND r.status='published' AND a.status='published'
      AND a.visibility='public' AND NOT coalesce(s.suspended,false)`, [appId, version]));
  if (!rows.length) return null;
  const object = await env.PRIVATE_FILES.get(`apps/${appId}/${version}/${path || rows[0].entry || 'index.html'}`);
  return object && {body:object.body,type:object.httpMetadata?.contentType || 'application/octet-stream'};
}
