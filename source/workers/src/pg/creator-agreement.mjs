import {withClient} from '../db/pg.mjs';
import {createHash} from 'node:crypto';

const reject = (status, message, code) => Object.assign(new Error(message), {status, message, code});
const unavailable = () => reject(503, '创作者协议尚未配置', 'CREATOR_AGREEMENT_UNAVAILABLE');

async function using(env, fn) {
  if (!env?.HYPERDRIVE_DIRECT?.connectionString) throw unavailable();
  return withClient(env, fn);
}

// Draft versions are readable but can never confer upload rights.
const signingOpen = version => typeof version === 'string' && !version.startsWith('draft-');

export async function readCreatorAgreement(env, {actorId}) {
  if (!actorId) throw reject(401, '未登录', 'AUTH_REQUIRED');
  return using(env, async (client) => {
    const result = await client.query(`SELECT version, content, sha256 FROM aitab_lite.creator_agreement_version WHERE active`);
    if (result.rowCount !== 1) throw unavailable();
    const version = result.rows[0];
    const qualification = await client.query(`SELECT signed_version, signed_sha256, signed_at, restricted FROM aitab_lite.creator_qualification WHERE member_id=$1`, [actorId]);
    const row = qualification.rows[0];
    return {version: version.version, content: version.content, sha256: version.sha256,
      signingOpen: signingOpen(version.version),
      signed: Boolean(signingOpen(version.version) && row && row.signed_version === version.version && row.signed_sha256 === version.sha256),
      signedAt: row?.signed_version === version.version ? row.signed_at : null, restricted: row?.restricted === true};
  });
}

export async function signCreatorAgreement(env, {actorId, version, sha256}) {
  if (!actorId) throw reject(401, '未登录', 'AUTH_REQUIRED');
  return using(env, async (client) => {
    await client.query('BEGIN');
    try {
      const active = await client.query(`SELECT version, content, sha256 FROM aitab_lite.creator_agreement_version WHERE active FOR SHARE`);
      if (active.rowCount !== 1) throw unavailable();
      const agreement = active.rows[0];
      if (!signingOpen(agreement.version)) throw reject(403, '协议草案暂不开放签署', 'CREATOR_AGREEMENT_DRAFT');
      if (typeof version !== 'string' || version !== agreement.version || sha256 !== agreement.sha256) throw reject(409, '协议版本已变更', 'CREATOR_AGREEMENT_VERSION');
      const result = await client.query(`INSERT INTO aitab_lite.creator_qualification(member_id,signed_version,signed_sha256,signed_at)
        VALUES ($1,$2,$3,now()) ON CONFLICT(member_id) DO UPDATE SET signed_version=EXCLUDED.signed_version,
        signed_sha256=EXCLUDED.signed_sha256,signed_at=CASE WHEN creator_qualification.signed_version=EXCLUDED.signed_version AND creator_qualification.signed_sha256=EXCLUDED.signed_sha256 THEN creator_qualification.signed_at ELSE EXCLUDED.signed_at END WHERE NOT creator_qualification.restricted
        RETURNING member_id,signed_version,signed_sha256,signed_at,restricted`, [actorId, agreement.version, agreement.sha256]);
      if (!result.rowCount) throw reject(403, '创作者资格已被限制', 'CREATOR_RESTRICTED');
      await client.query('COMMIT');
      const row = result.rows[0];
      return {signed: true, version: row.signed_version, sha256: row.signed_sha256, signedAt: row.signed_at, restricted: false};
    } catch (error) { await client.query('ROLLBACK'); throw error; }
  });
}

export async function assertCreatorQualified(env, {actorId}) {
  if (!actorId) throw reject(401, '未登录', 'AUTH_REQUIRED');
  return using(env, async (client) => {
    const result = await client.query(`SELECT q.restricted, q.signed_version, q.signed_sha256, v.version, v.sha256
      FROM aitab_lite.creator_qualification q LEFT JOIN aitab_lite.creator_agreement_version v ON v.active
      WHERE q.member_id=$1`, [actorId]);
    const row = result.rows[0];
    if (!row || row.restricted || !signingOpen(row.version) || row.signed_version !== row.version || row.signed_sha256 !== row.sha256) {
      throw reject(403, '请先签署当前创作者协议', 'CREATOR_QUALIFICATION_REQUIRED');
    }
    return true;
  });
}

export async function createCreatorApp(env, {actorId, input = {}}) {
  if (!actorId) throw reject(401, '未登录', 'AUTH_REQUIRED');
  const allowed = new Set(['appId', 'kind', 'name', 'summary', 'description', 'iconUrl', 'coverUrl', 'tags']);
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !allowed.has(key))) throw reject(400, '请求参数不正确', 'BAD_REQUEST');
  const text = (key, max, required = false) => {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > max || required && !value.trim()) throw reject(400, '请求参数不正确', 'BAD_REQUEST');
    return value.trim();
  };
  const appId = text('appId', 100, true);
  if (!/^[a-z][a-z0-9.-]{2,95}$/.test(appId)) throw reject(400, '应用标识不正确', 'BAD_REQUEST');
  const kind = input.kind ?? 'app';
  if (!['app', 'game'].includes(kind)) throw reject(400, '请求参数不正确', 'BAD_REQUEST');
  const tags = input.tags ?? [];
  if (!Array.isArray(tags) || tags.length > 30 || tags.some((tag) => typeof tag !== 'string' || tag.length > 40)) throw reject(400, '请求参数不正确', 'BAD_REQUEST');
  return using(env, async (client) => {
    try {
      const result = await client.query(`INSERT INTO aitab_lite.catalog_apps
        (app_id,kind,name,summary,description,icon_url,cover_url,tags,visibility,developer_id,status,sort_order,created_at,updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[],'private',$9,'draft',0,now(),now())
        RETURNING app_id,kind,name,summary,description,icon_url,cover_url,tags,visibility,developer_id,status,sort_order`,
      [appId, kind, text('name', 120, true), text('summary', 400), text('description', 20000), text('iconUrl', 2048), text('coverUrl', 2048), tags, actorId]);
      const row = result.rows[0];
      return {appId: row.app_id, kind: row.kind, name: row.name, summary: row.summary, description: row.description,
        iconUrl: row.icon_url, coverUrl: row.cover_url, tags: row.tags, visibility: row.visibility,
        developerId: row.developer_id, status: row.status, sortOrder: row.sort_order};
    } catch (error) {
      if (error?.code === '23505') throw reject(409, '应用标识已存在', 'APP_ID_CONFLICT');
      throw error;
    }
  });
}


export async function hashCreatorAgreement(content) {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}
async function requireLatestBan(client, memberId) {
  const result=await client.query(`SELECT action FROM aitab_lite.audit_events
    WHERE resource_type='creator' AND resource_id=$1 AND action IN ('creator.ban','creator.unban','creator.revoke')
    AND result='allow' ORDER BY id DESC LIMIT 1`, [memberId]);
  if(result.rows[0]?.action!=='creator.ban')throw reject(409,'最近一次操作为封禁时才可解封','CREATOR_NOT_BANNED');
}
export async function restrictCreator(env, {memberId, action, actorId, requestId, reason}) {
  if (!['ban', 'unban', 'revoke'].includes(action) || !memberId || !actorId) throw reject(400, '请求参数不正确', 'BAD_REQUEST');
  return using(env, async (client) => {
    await client.query('BEGIN');
    try {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[memberId]);
      if(action==='unban')await requireLatestBan(client,memberId);
      const result = action==='unban' ? await client.query(`UPDATE aitab_lite.creator_qualification q
        SET restricted=false,restricted_at=NULL,restricted_by=NULL,restriction_reason=NULL
        WHERE member_id=$1 AND restricted
        RETURNING member_id,restricted,restricted_at`,[memberId]) : await client.query(`INSERT INTO aitab_lite.creator_qualification(member_id,restricted,restricted_at,restricted_by,restriction_reason)
        VALUES ($1,true,now(),$2,$3) ON CONFLICT(member_id) DO UPDATE SET restricted=true,restricted_at=now(),restricted_by=EXCLUDED.restricted_by,restriction_reason=EXCLUDED.restriction_reason
        RETURNING member_id,restricted,restricted_at`, [memberId, actorId, String(reason || action).slice(0,500)]);
      if(!result.rowCount)throw reject(409,'该成员没有可解除的封禁','CREATOR_NOT_BANNED');
      await client.query(`INSERT INTO aitab_lite.audit_events
        (actor_id,actor_role,action,resource_type,resource_id,request_id,result,detail)
        VALUES ($1,'platform_admin',$2,'creator',$3,$4,'allow',$5::jsonb)`,
      [actorId, `creator.${action}`, memberId, requestId || null, JSON.stringify({reason: String(reason || '').slice(0,500)})]);
      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) { await client.query('ROLLBACK'); throw error; }
  });
}
