import {withClient} from '../db/pg.mjs';
import {resolvePreviewSession} from '../pg/publication.mjs';
import {hostOrigin} from './domain.mjs';
import {sdkScript} from './sdk.mjs';

// The bucket holds both public and restricted releases; a key is never proof
// that an object may be served. Re-read the authoritative pointer every time.
export async function readPublicPackage(env, pathname) {
  if(pathname==='/__aitab/sdk.v1.js')return {body:sdkScript(hostOrigin(env)),type:'application/javascript; charset=utf-8'};
  const preview=/^\/preview\/([A-Za-z0-9_-]{43})\/(.*)$/u.exec(pathname);
  const match = /^\/([a-z][a-z0-9.-]{2,95})\/(\d+\.\d+\.\d+)\/(.*)$/u.exec(pathname);
  if(!preview && (!match || match[1]==='preview'))return null;
  const [,appId,version]=match || [];
  const raw=preview ? preview[2] : match[3];
  let path;
  try { path = decodeURIComponent(raw); } catch { return null; }
  if (/%(?:2f|5c)/i.test(raw) || /[%\\\x00-\x1f\x7f]/.test(path) || (path && path.split('/').some(s => !s || s === '.' || s === '..'))) return null;
  const row=preview ? await resolvePreviewSession(env,{sessionId:preview[1]}) : (await withClient(env, client => client.query(`
    SELECT r.manifest->>'entry' AS entry FROM aitab_lite.catalog_apps a
    JOIN aitab_lite.app_release_pointer p ON p.app_id=a.app_id AND p.channel='stable'
    JOIN aitab_lite.catalog_releases r ON r.release_id=p.release_id AND r.app_id=a.app_id
    LEFT JOIN aitab_lite.app_publication_state s ON s.app_id=a.app_id
    WHERE a.app_id=$1 AND r.version=$2 AND r.status='published' AND a.status='published'
      AND a.visibility='public' AND NOT coalesce(s.suspended,false)`, [appId, version]))).rows[0];
  if(!row)return null;
  const entry=row.entry || 'index.html', objectPath=path || entry;
  const prefix=preview ? row.prefix : `apps/${appId}/${version}/`;
  const object = await env.PRIVATE_FILES.get(prefix+objectPath);
  return object && {body:object.body,type:object.httpMetadata?.contentType || 'application/octet-stream',entry:objectPath===entry,reviewPreview:preview!==null && row.audience==='reviewer'};
}
