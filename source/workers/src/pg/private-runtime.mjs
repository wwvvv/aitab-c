import {createHash,randomBytes} from 'node:crypto';
import {withClient} from '../db/pg.mjs';
import {runtimeOrigin} from '../runtime/domain.mjs';

const token = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const deny = () => Object.assign(Error('无权运行此版本'),{status:403,code:'PRIVATE_LAUNCH_DENIED'});

// scope binds the exact original session, member, app and version. Perform
// the permission check in the same statement as issue, exchange, or read.
const authority = `SELECT x.*,r.manifest->>'entry' AS entry FROM scope x
  JOIN aitab_lite.sessions s ON s.token_hash=x.session_hash AND s.member_id=x.owner_id
  JOIN aitab_lite.members m ON m.id=s.member_id AND NOT m.disabled
  JOIN aitab_lite.catalog_apps a ON a.app_id=x.app_id
  JOIN aitab_lite.app_release_pointer p ON p.app_id=a.app_id AND p.channel='stable'
  JOIN aitab_lite.catalog_releases r ON r.release_id=p.release_id AND r.app_id=a.app_id AND r.version=x.version
  WHERE NOT s.revoked AND s.expires_at>now() AND a.status='published' AND r.status='published'
    AND a.visibility IN ('private','invitation')
    AND NOT EXISTS (SELECT 1 FROM aitab_lite.app_publication_state st WHERE st.app_id=a.app_id AND st.suspended)
    AND (a.developer_id=s.member_id OR (
      EXISTS (SELECT 1 FROM aitab_lite.access_grants g WHERE g.owner_id=s.member_id AND g.app_id=a.app_id
        AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>now())
        AND (g.source='purchase' OR (g.source IN ('invitation','trial') AND NOT EXISTS
          (SELECT 1 FROM aitab_lite.catalog_products cp WHERE cp.app_id=a.app_id))))
      AND EXISTS (SELECT 1 FROM aitab_lite.user_apps u WHERE u.owner_id=s.member_id AND u.app_id=a.app_id)))`;

export async function createPrivateLaunch(env,{actorId,sessionToken,appId,version}) {
  if(!actorId || !sessionToken || typeof appId!=='string' || typeof version!=='string') throw deny();
  const launchId=token(),bootstrapSecret=token(),bootstrapUrl=runtimeOrigin(env)+'/run/bootstrap';
  const {rows}=await withClient(env,c=>c.query(`WITH scope AS (SELECT $1::text AS session_hash,$2::text AS owner_id,$3::text AS app_id,$4::text AS version), eligible AS (${authority})
    INSERT INTO aitab_lite.private_launches(launch_hash,bootstrap_hash,session_hash,owner_id,app_id,version,expires_at)
    SELECT $5,$6,session_hash,owner_id,app_id,version,now()+interval '120 seconds' FROM eligible RETURNING expires_at`,
    [digest(sessionToken),actorId,appId,version,digest(launchId),digest(bootstrapSecret)]));
  if(!rows.length) throw deny();
  return {launchId,bootstrapSecret,bootstrapUrl,expiresAt:rows[0].expires_at.toISOString()};
}

export async function redeemPrivateLaunch(env,{launchId,bootstrapSecret}) {
  if(!valid(launchId)||!valid(bootstrapSecret))return null;
  const cookieSecret=token();
  const {rows}=await withClient(env,c=>c.query(`WITH scope AS (SELECT * FROM aitab_lite.private_launches WHERE launch_hash=$1 AND bootstrap_hash=$2 AND expires_at>now()), eligible AS (${authority})
    UPDATE aitab_lite.private_launches l SET cookie_hash=$3 FROM eligible e
    WHERE l.launch_hash=e.launch_hash AND l.cookie_hash IS NULL RETURNING l.app_id,l.version,l.expires_at`,[digest(launchId),digest(bootstrapSecret),digest(cookieSecret)]));
  const row=rows[0];
  return row ? {appId:row.app_id,version:row.version,cookieSecret,expiresAt:row.expires_at.toISOString()} : null;
}

export async function resolvePrivateFile(env,{launchId,appId,version,cookieSecret}) {
  if(!valid(launchId)||!valid(cookieSecret))return null;
  const {rows}=await withClient(env,c=>c.query(`WITH scope AS (SELECT * FROM aitab_lite.private_launches WHERE launch_hash=$1 AND cookie_hash=$2 AND app_id=$3 AND version=$4 AND expires_at>now()) ${authority}`,
    [digest(launchId),digest(cookieSecret),appId,version]));
  return rows.length ? {prefix:`apps/${appId}/${version}/`,entry:rows[0].entry || 'index.html'} : null;
}
