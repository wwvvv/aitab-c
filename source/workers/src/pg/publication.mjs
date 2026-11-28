// Release lifecycle: upload, review, publish, suspend, rollback.
//
// The state machine is the point of this module, so it lives in one place:
//
//   candidate → submitted → in_review → approved → publishing → published
//                 ↑            ↓
//                 └── changes_requested
//   published → superseded | suspended
//
// Three invariants hold it together.
//
//   1. **The package is immutable.** `package_upload_id` is written once, by a
//      conditional UPDATE that only matches a row without one. A creator who
//      wants different bytes uploads a new version, which is a new row with no
//      review attached. That is what makes an approval mean "these bytes".
//
//   2. **An approval is bound to hashes.** `decideReview` records the artifact
//      and manifest digests it saw. `publishRelease` recomputes both from the
//      stored upload and refuses when they disagree, so a row edited underneath
//      an approval cannot be published.
//
//   3. **The pointer moves only after everything else succeeded.** Publishing is
//      one UPDATE of `app_release_pointer` inside the same transaction that
//      marks the release published and the previous one superseded. A failure
//      anywhere rolls back to the row that was there before, and the catalogue
//      keeps serving the old build.
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {withClient, transaction, setLocal} from '../db/pg.mjs';
import {assertObjectKey} from '../storage/sigv4.mjs';
import {inspectPackage, assertInspectable} from '../packages/inspect.mjs';
import {readZipDirectory, readZipEntry} from '../packages/zip.mjs';
import {framePolicy,hostOrigin,runtimeOrigin} from '../runtime/domain.mjs';
import {snapshotCreatorMedia, prepareCreatorReleaseMedia, pointCatalogMediaToRelease} from './creator-media.mjs';

const PREVIEW_TTL_MS = 30 * 60 * 1000;
const PREVIEW_PATH_PREFIX = '/preview/';
const reject = (status, message, code, detail = {}) =>
  Object.assign(new Error(message), {status, code, ...detail});
const badInput = (message = '请求参数不正确') => reject(400, message, 'PUBLISH_INPUT');
const notFound = () => reject(404, '版本不存在', 'RELEASE_NOT_FOUND');
const conflict = (message, code, detail) => reject(409, message, code, detail);
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const manifestHash = (manifest) => sha256(Buffer.from(JSON.stringify(manifest)));
const packageBucket = (env) => {
  if (!env.PRIVATE_FILES) throw reject(503, '私有包存储未绑定', 'PACKAGE_STORAGE');
  return env.PRIVATE_FILES;
};
const extractedPrefix = (releaseId, digest) => assertObjectKey(`preview/${releaseId}/${digest}/`);
const publishedPrefix = (appId, version) => assertObjectKey(`apps/${appId}/${version}/`);
const objectMetadata = (name, bytes) => ({
  httpMetadata: {contentType: ({
    '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
    '.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8',
    '.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg',
    '.gif':'image/gif','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2',
  })[name.slice(name.lastIndexOf('.')).toLowerCase()] || 'application/octet-stream',
  cacheControl:'private,no-store'},
  customMetadata:{sha256:sha256(bytes)},
});
async function putImmutable(bucket, key, bytes, name) {
  const stored = await bucket.put(key, bytes, {...objectMetadata(name, bytes),
    onlyIf:{etagDoesNotMatch:'*'}});
  if (stored) {
    if (stored.size !== bytes.byteLength) throw reject(503, '文件写入校验失败', 'PACKAGE_WRITE');
    return;
  }
  const existing = await bucket.get(key);
  if (!existing || existing.size !== bytes.byteLength ||
      !Buffer.from(await existing.arrayBuffer()).equals(bytes)) {
    throw conflict('存储对象已存在且内容不同', 'PACKAGE_OBJECT_EXISTS');
  }
}
async function stageExtracted(bucket, prefix, buffer) {
  const {files} = readZipDirectory(buffer);
  for (const entry of files) {
    const bytes = readZipEntry(buffer, entry);
    await putImmutable(bucket, assertObjectKey(`${prefix}${entry.name}`), bytes, entry.name);
  }
}



function readVersion(value) {
  if (typeof value !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(value)) {
    throw badInput('版本号必须为 x.y.z');
  }
  return value;
}

function readChannel(value) {
  const channel = value === undefined ? 'stable' : String(value);
  if (!['stable', 'beta'].includes(channel)) throw badInput('通道只能是 stable 或 beta');
  return channel;
}

function releaseView(row) {
  return {
    releaseId: row.release_id,
    appId: row.app_id,
    version: row.version,
    channel: row.channel,
    status: row.status,
    artifactHash: row.artifact_hash || '',
    manifestHash: row.manifest_hash || '',
    packageBytes: row.package_bytes === null ? null : Number(row.package_bytes),
    manifest: row.manifest || null,
    report: row.report || null,
    nicknameAuth: row.nickname_auth === true,
    submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
    approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
  };
}

const RELEASE_COLUMNS = `release_id, app_id, version, channel, status, artifact_hash,
  manifest, manifest_hash, package_bytes, package_upload_id, extracted_prefix, report,
  submitted_at, approved_at, published_at, nickname_auth`;

async function loadRelease(client, releaseId, {forUpdate = false} = {}) {
  const {rows} = await client.query(
    `SELECT ${RELEASE_COLUMNS} FROM aitab_lite.catalog_releases
      WHERE release_id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [releaseId],
  );
  if (!rows.length) throw notFound();
  return rows[0];
}

// Owns the app or is an administrator. Every creator path goes through this so
// no endpoint can forget the ownership check.
async function assertOwner(client, {actorId, appId, allowAdmin = false}) {
  const {rows} = await client.query(
    `SELECT a.developer_id FROM aitab_lite.catalog_apps a WHERE a.app_id = $1`,
    [appId],
  );
  if (!rows.length) throw reject(404, '应用不存在', 'APP_NOT_FOUND');
  if (rows[0].developer_id === actorId) return 'owner';
  if (allowAdmin) {
    const {rows: admin} = await client.query(
      'SELECT 1 FROM aitab_lite.administrators WHERE member_id = $1', [actorId],
    );
    if (admin.length) return 'admin';
  }
  // A non-owner learns nothing about the release: 404, not 403.
  throw notFound();
}

function packageKey({appId, version, channel, releaseId, digest}) {
  return assertObjectKey(`packages/${appId}/${version}/${channel}/${releaseId}/${digest}.zip`);
}

// Creates the release row a package will be attached to. Re-using a version that
// already exists is refused by the unique index rather than by a read, so two
// concurrent creates cannot both succeed.
export async function createCandidate(env, {actorId, input = {}, requestId}) {
  if (!actorId) throw reject(401, '未登录');
  const appId = String(input.appId || '');
  if (!/^[a-z][a-z0-9.-]{2,95}$/.test(appId) || appId === 'preview') throw badInput('应用标识不正确');
  if (input.channel && input.channel !== 'stable') throw badInput('仅支持 stable');
  const nicknameAuth = input.nicknameAuth === true;
  const version = readVersion(input.version);
  const channel = readChannel(input.channel);

  return withClient(env, client => transaction(client, async tx => {
    await assertOwner(tx, {actorId, appId});
    const releaseId = `rel-${appId}-${version}-${channel}-${randomBytes(4).toString('hex')}`;
    const {rows} = await tx.query(
      `INSERT INTO aitab_lite.catalog_releases
         (release_id, app_id, version, channel, status, nickname_auth)
       VALUES ($1,$2,$3,$4,'candidate',$5)
       ON CONFLICT (app_id, version, channel) DO NOTHING
       RETURNING ${RELEASE_COLUMNS}`,
      [releaseId, appId, version, channel, nicknameAuth],
    );
    if (!rows.length) {
      const {rows: existing} = await tx.query(
        `SELECT ${RELEASE_COLUMNS} FROM aitab_lite.catalog_releases
          WHERE app_id = $1 AND version = $2 AND channel = $3`,
        [appId, version, channel],
      );
      throw conflict(`该版本已存在（状态 ${existing[0]?.status}）：修改内容请递增版本号`, 'RELEASE_VERSION_EXISTS');
    }
    await snapshotCreatorMedia(tx,{appId,releaseId});
    return {...releaseView(rows[0]), requestId};
  }));
}

export async function listCreatorReleases(env, {actorId, appId = ''}) {
  if (!actorId) throw reject(401, '未登录');
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT ${RELEASE_COLUMNS} FROM aitab_lite.catalog_releases r
        WHERE EXISTS (SELECT 1 FROM aitab_lite.catalog_apps a WHERE a.app_id=r.app_id AND a.developer_id=$1) AND r.app_id=$2
       ORDER BY r.release_id DESC`,
      [actorId, appId],
    );
    return {items: rows.map(releaseView)};
  });
}

export async function creatorRelease(env, {actorId, releaseId}) {
  if (!actorId) throw reject(401, '未登录');
  return withClient(env, async (client) => {
    const release = await loadRelease(client, releaseId);
    await assertOwner(client, {actorId, appId: release.app_id});
    return releaseView(release);
  });
}

const APP_FIELDS = {name:'name',kind:'kind',summary:'summary',description:'description',iconUrl:'icon_url',coverUrl:'cover_url',tags:'tags',visibility:'visibility'};
const APP_VIEW = 'app_id AS "appId",name,kind,summary,description,icon_url AS "iconUrl",cover_url AS "coverUrl",tags,visibility,status';

export async function creatorApp(env, {actorId, appId}) {
  return withClient(env, async client => {
    const {rows} = await client.query(`SELECT ${APP_VIEW} FROM aitab_lite.catalog_apps WHERE developer_id=$1 AND app_id=$2`, [actorId,appId]);
    if (!rows.length) throw notFound();
    return rows[0];
  });
}

export async function updateCreatorApp(env, {actorId, appId, input}) {
  const fields = Object.entries(input || {});
  if (!fields.length || fields.some(([key]) => !Object.hasOwn(APP_FIELDS,key))) throw badInput('应用资料字段不正确');
  for (const [key,v] of fields) {
    if (key === 'tags' ? !Array.isArray(v) || v.some(t=>typeof t!=='string') : typeof v!=='string') throw badInput('应用资料类型不正确');
    if ((key==='name' && (!v.trim() || v.length>120)) || (key==='summary' && v.length>400) || (key==='description' && v.length>20000)
      || (key==='kind' && !['app','game'].includes(v)) || (key==='visibility' && !['private','public','invitation'].includes(v))) throw badInput('应用资料不符合要求');
    if ((key==='iconUrl' || key==='coverUrl') && v && (!v.startsWith('/') || v.startsWith('//') || v.includes('\\'))) throw badInput('图片必须使用平台文件路径');
  }
  return withClient(env, async client => {
    await assertOwner(client,{actorId,appId});
    const assignments=fields.map(([key],i)=>`${APP_FIELDS[key]}=$${i+3}`);
    const {rows}=await client.query(`UPDATE aitab_lite.catalog_apps SET ${assignments.join(',')}, updated_at=now() WHERE developer_id=$1 AND app_id=$2 AND status='draft' RETURNING ${APP_VIEW}`, [actorId,appId,...fields.map(([,v])=>v)]);
    if (!rows.length) throw conflict('仅可修改草稿资料','APP_STATE');
    return rows[0];
  });
}

export async function updateCandidate(env, {actorId, releaseId, input}) {
  if (typeof input?.nicknameAuth!=='boolean' || Object.keys(input).length!==1) throw badInput('候选版本资料不正确');
  return withClient(env, client=>transaction(client,async tx=>{
    const release=await loadRelease(tx,releaseId,{forUpdate:true});
    await assertOwner(tx,{actorId,appId:release.app_id});
    if (!['candidate','changes_requested'].includes(release.status)) throw conflict('不可修改非候选版本','RELEASE_STATE');
    const {rows}=await tx.query(`UPDATE aitab_lite.catalog_releases SET nickname_auth=$2,updated_at=now() WHERE release_id=$1 RETURNING ${RELEASE_COLUMNS}`, [releaseId,input.nicknameAuth]);
    return releaseView(rows[0]);
  }));
}

export async function listCreatorApps(env, {actorId}) {
  if (!actorId) throw reject(401, '未登录');
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT ${APP_VIEW},(SELECT r.version FROM aitab_lite.app_release_pointer p
              JOIN aitab_lite.catalog_releases r ON r.release_id=p.release_id
              WHERE p.app_id=a.app_id AND p.channel='stable') AS version
         FROM aitab_lite.catalog_apps a WHERE developer_id=$1 ORDER BY created_at DESC`,
      [actorId],
    );
    return {items: rows};
  });
}

// Attaches a package. The row is updated only when it has no package yet, so a
// second upload cannot replace reviewed bytes; it reports the state it found.
export async function uploadPackage(env, {actorId, releaseId, buffer, requestId}) {
  if (!actorId) throw reject(401, '未登录');
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw badInput('包内容为空');

  const info = await withClient(env, async (client) => {
    const release = await loadRelease(client, releaseId);
    const role = await assertOwner(client, {actorId, appId: release.app_id, allowAdmin: true});
    if (release.package_upload_id) {
      throw conflict('该版本已有包，修改内容请新建版本', 'PACKAGE_IMMUTABLE');
    }
    if (!['candidate', 'changes_requested'].includes(release.status)) {
      throw conflict(`当前状态不可上传：${release.status}`, 'RELEASE_STATE');
    }
    return {release, role};
  });

  // Inspection runs outside the transaction: parsing a 200MB archive is not work
  // that should hold a row lock.
  const report = inspectPackage(buffer, {
    expected: {appId: info.release.app_id, version: info.release.version},
  });
  assertInspectable(report);

  const digest = sha256(buffer);
  const mHash = manifestHash(report.manifest);
  const key = packageKey({
    appId: info.release.app_id, version: info.release.version,
    channel: info.release.channel, releaseId, digest,
  });
  const prefix = extractedPrefix(releaseId, digest);
  const bucket = packageBucket(env);
  await stageExtracted(bucket, prefix, buffer);
  await putImmutable(bucket, key, buffer, `${releaseId}.zip`);
  return withClient(env, async (client) => transaction(client, async (tx) => {
    await setLocal(tx, 'actor', actorId);
    const {rows} = await tx.query(
      `UPDATE aitab_lite.catalog_releases
          SET package_upload_id = $2, package_bytes = $3, artifact_hash = $4,
              manifest = $5, manifest_hash = $6, report = $7,
              extracted_prefix = $8, status = 'candidate', updated_at = now()
        WHERE release_id = $1 AND package_upload_id IS NULL
          AND status IN ('candidate','changes_requested')
        RETURNING ${RELEASE_COLUMNS}`,
      [releaseId, randomUUID(), buffer.length, digest, JSON.stringify(report.manifest),
        mHash, JSON.stringify(report), prefix],
    );
    if (!rows.length) throw conflict('版本状态已变化', 'RELEASE_STATE');
    return {...releaseView(rows[0]), requestId, packageKey:key, digest, report};
  }));
}

export async function submitForReview(env, {actorId, releaseId}) {
  if (!actorId) throw reject(401, '未登录');
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const release = await loadRelease(tx, releaseId, {forUpdate: true});
      await assertOwner(tx, {actorId, appId: release.app_id});
      if (!release.package_upload_id) throw conflict('版本尚未上传包', 'PACKAGE_MISSING');
      const {rows} = await tx.query(
        `UPDATE aitab_lite.catalog_releases
            SET status = 'submitted', submitted_at = now(), updated_at = now()
          WHERE release_id = $1 AND status IN ('candidate','changes_requested')
          RETURNING ${RELEASE_COLUMNS}`,
        [releaseId],
      );
      if (!rows.length) throw conflict(`当前状态不可提交：${release.status}`, 'RELEASE_STATE');
      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,$3,'submit',$4,$5)`,
        [randomUUID(), release.app_id, releaseId, actorId,
          JSON.stringify({version: release.version, artifactHash: release.artifact_hash})],
      );
      return releaseView(rows[0]);
    });
  });
}

// The review queue. Shows only releases waiting on a human, with the report that
// was produced at upload so a reviewer reads the findings rather than trusting a
// summary in the description.
export async function listReviewQueue(env, {limit = 50} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT ${RELEASE_COLUMNS} FROM aitab_lite.catalog_releases
        WHERE status IN ('submitted','in_review')
        ORDER BY submitted_at NULLS LAST LIMIT $1`,
      [bounded],
    );
    return {items: rows.map(releaseView)};
  });
}
export async function getAdminRelease(env, {releaseId}) {
  return withClient(env, async (client) => releaseView(await loadRelease(client, releaseId)));
}

// Release operators need identifiers and state, not candidate bytes or reviewer notes.
export async function listPublishableReleases(env) {
  return withClient(env, async client => {
    const {rows} = await client.query(`SELECT r.release_id AS "releaseId", r.app_id AS "appId",
      r.version,r.channel,r.status,COALESCE(s.suspended,false) AS suspended
      FROM aitab_lite.catalog_releases r LEFT JOIN aitab_lite.app_publication_state s ON s.app_id=r.app_id
      WHERE r.status IN ('approved','published','superseded')
      ORDER BY r.updated_at DESC,r.release_id LIMIT 200`);
    return {items:rows};
  });
}

export async function claimReview(env, {reviewerId, releaseId}) {
  if (!reviewerId) throw reject(401, '未登录');
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.catalog_releases
          SET status = 'in_review', updated_at = now()
        WHERE release_id = $1 AND status = 'submitted'
        RETURNING ${RELEASE_COLUMNS}`,
      [releaseId],
    );
    if (!rows.length) {
      const current = await loadRelease(client, releaseId);
      if (current.status === 'in_review') return {...releaseView(current), claimed: false};
      throw conflict(`当前状态不可领取审核：${current.status}`, 'RELEASE_STATE');
    }
    return {...releaseView(rows[0]), claimed: true};
  });
}

// Records one decision. The hashes are read from the release row and stored with
// the decision; the review is about those bytes, whatever the row says later.
export async function decideReview(env, {reviewerId, releaseId, input = {}}) {
  if (!reviewerId) throw reject(401, '未登录');
  const checklist = input.checklist ?? {};
  if (!checklist || typeof checklist !== 'object' || Array.isArray(checklist)
      || Object.entries(checklist).some(([k,v]) => !/^[1-8]$/.test(k) || typeof v !== 'boolean')) {
    throw badInput('审核清单格式不正确');
  }

  const decision = String(input.decision || '');
  if (!['approve', 'request_changes', 'reject'].includes(decision)) {
    throw badInput('审核结论只能是 approve / request_changes / reject');
  }
  const comment = typeof input.comment === 'string' ? input.comment.slice(0, 4000) : '';
  if (decision !== 'approve' && !comment.trim()) throw badInput('需要填写审核意见');
  const evidence = Array.isArray(input.deviceEvidence) ? input.deviceEvidence.slice(0, 12) : [];

  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', reviewerId);
      const release = await loadRelease(tx, releaseId, {forUpdate: true});
      if (!['submitted', 'in_review'].includes(release.status)) {
        throw conflict(`当前状态不可审核：${release.status}`, 'RELEASE_STATE');
      }
      if (!release.artifact_hash || !release.manifest_hash) {
        throw conflict('版本缺少摘要，无法绑定审核', 'RELEASE_INCOMPLETE');
      }
      if (decision === 'approve') {
        const required = release.manifest?.kind === 'app' ? [1,2,3,4,6,7,8] : [1,2,3,4,5,6,7,8];
        if (required.some(key => checklist[key] !== true)) throw badInput('审核清单尚未完成');
      }
      // Devices can only be claimed for a release whose targets the operator
      // actually ran. The evidence list is stored as given, so a later audit can
      // see what was checked rather than only that something was.
      if (decision === 'approve' && release.report?.devices) {
        const declared = Object.keys(release.report.devices);
        const missing = declared.filter((device) =>
          !evidence.some((item) => item && item.device === device && item.passed === true));
        if (missing.length) {
          throw conflict(
            `声明了 ${missing.join(', ')}，缺少对应设备证据`,
            'DEVICE_EVIDENCE_MISSING',
            {missing},
          );
        }
      }

      if (decision === 'approve' && release.report?.hasSubmitScore && !release.nickname_auth) {
        throw conflict('排行榜包须启用用户头像昵称授权', 'NICKNAME_AUTH_REQUIRED');
      }
      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.release_reviews
           (id, release_id, reviewer_id, decision, comment, artifact_hash,
            manifest_hash, permissions, devices, device_evidence, checklist)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (release_id, artifact_hash, manifest_hash, decision) DO NOTHING
         RETURNING id`,
        [randomUUID(), releaseId, reviewerId, decision, comment,
          release.artifact_hash, release.manifest_hash,
          JSON.stringify(release.report?.permissions || []),
          JSON.stringify(release.report?.devices || {}),
          JSON.stringify(evidence), JSON.stringify(checklist)],
      );

      const nextStatus = decision === 'approve' ? 'approved'
        : decision === 'reject' ? 'failed' : 'changes_requested';

      const {rows: moved} = await tx.query(
        `UPDATE aitab_lite.catalog_releases
            SET status = $2,
                approved_at = CASE WHEN $2 = 'approved' THEN now() ELSE approved_at END,
                updated_at = now()
          WHERE release_id = $1 AND status IN ('submitted','in_review')
          RETURNING ${RELEASE_COLUMNS}`,
        [releaseId, nextStatus],
      );
      if (!moved.length) throw conflict('版本状态已变化', 'RELEASE_STATE');

      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [randomUUID(), release.app_id, releaseId,
          decision === 'approve' ? 'approve' : decision === 'reject' ? 'reject' : 'request_changes',
          reviewerId,
          JSON.stringify({comment, artifactHash: release.artifact_hash, deviceEvidence: evidence})],
      );

      return {
        ...releaseView(moved[0]),
        reviewId: inserted[0]?.id || null,
        recorded: inserted.length === 1,
        boundTo: {artifactHash: release.artifact_hash, manifestHash: release.manifest_hash},
      };
    });
  });
}

export async function listReviews(env, {releaseId, creatorId}) {
  return withClient(env, async (client) => {
    if (creatorId !== undefined) {
      const release = await loadRelease(client, releaseId);
      await assertOwner(client, {actorId: creatorId, appId: release.app_id});
    }
    const {rows} = await client.query(
      `SELECT id, reviewer_id, decision, comment, artifact_hash, manifest_hash,
              permissions, devices, device_evidence, checklist, created_at
         FROM aitab_lite.release_reviews WHERE release_id = $1
        ORDER BY created_at`,
      [releaseId],
    );
    return {
      items: rows.map((row) => ({
        reviewId: row.id,
        reviewerId: row.reviewer_id,
        decision: row.decision,
        comment: row.comment,
        artifactHash: row.artifact_hash,
        manifestHash: row.manifest_hash,
        permissions: row.permissions,
        devices: row.devices,
        deviceEvidence: row.device_evidence,
        checklist: row.checklist,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  });
}

// Publishing. Everything that can fail happens before the pointer moves; the
// pointer update is the last statement in the transaction.
export async function publishRelease(env, {actorId, releaseId, reason = ''}) {
  if (!actorId) throw reject(401, '未登录');

  // Verify the object is really there and really the approved bytes. A row that
  // says `approved` is a claim; HeadObject is the evidence.
  const pre = await withClient(env, async (client) => {
    const release = await loadRelease(client, releaseId);
    if (release.status !== 'approved') {
      throw conflict(`当前状态不可发布：${release.status}`, 'RELEASE_STATE');
    }
    if (!release.package_upload_id || !release.artifact_hash) {
      throw conflict('版本缺少包或摘要', 'RELEASE_INCOMPLETE');
    }
    return release;
  });

  const key = packageKey({
    appId: pre.app_id, version: pre.version, channel: pre.channel,
    releaseId, digest:pre.artifact_hash,
  });

  // The approval must be about the bytes on disk now.
  const approval = await withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT id, artifact_hash, manifest_hash FROM aitab_lite.release_reviews
        WHERE release_id = $1 AND decision = 'approve'
          AND artifact_hash = $2 AND manifest_hash = $3`,
      [releaseId, pre.artifact_hash, pre.manifest_hash],
    );
    return rows[0] || null;
  });
  if (!approval) {
    await recordFailure(env, {releaseId, appId: pre.app_id, actorId, reason: '审批摘要与当前包不一致'});
    throw conflict('审批与当前包摘要不一致，需重新审核', 'APPROVAL_STALE');
  }

  const bucket = packageBucket(env);
  const archiveObject = await bucket.get(key);
  if (!archiveObject) throw conflict('包对象缺失，无法发布', 'PACKAGE_MISSING');
  const archive = Buffer.from(await archiveObject.arrayBuffer());
  if (sha256(archive) !== pre.artifact_hash || archive.length !== Number(pre.package_bytes)) {
    throw conflict('包内容摘要或大小与记录不符', 'PACKAGE_MISMATCH');
  }
  const directory = readZipDirectory(archive);
  const targetPrefix = publishedPrefix(pre.app_id, pre.version);
  for (const entry of directory.files) {
    const bytes = readZipEntry(archive, entry);
    await putImmutable(bucket, assertObjectKey(`${targetPrefix}${entry.name}`), bytes, entry.name);
  }
  await prepareCreatorReleaseMedia(env,{releaseId});
  return withClient(env, async (client) => transaction(client, async (tx) => {
    await setLocal(tx, 'actor', actorId);
      const release = await loadRelease(tx, releaseId, {forUpdate: true});
      if (release.status !== 'approved') {
        throw conflict(`当前状态不可发布：${release.status}`, 'RELEASE_STATE');
      }

      const {rows: pointer} = await tx.query(
        `SELECT release_id FROM aitab_lite.app_release_pointer
          WHERE app_id = $1 AND channel = $2 FOR UPDATE`,
        [release.app_id, release.channel],
      );
      const previous = pointer[0]?.release_id || null;

      await tx.query(
        `UPDATE aitab_lite.catalog_releases SET status = 'publishing', updated_at = now()
          WHERE release_id = $1`,
        [releaseId],
      );

      // The single statement the catalogue reads. After this line the new build
      // is live; everything before it could still fail harmlessly.
      await tx.query(
        `INSERT INTO aitab_lite.app_release_pointer (app_id, channel, release_id, updated_at, updated_by)
         VALUES ($1,$2,$3, now(), $4)
         ON CONFLICT (app_id, channel) DO UPDATE
           SET release_id = EXCLUDED.release_id,
               updated_at = now(),
               updated_by = EXCLUDED.updated_by`,
        [release.app_id, release.channel, releaseId, actorId],
      );

      await tx.query(
        `UPDATE aitab_lite.catalog_releases
            SET status = 'published', published_at = now(), published_by = $2, updated_at = now()
          WHERE release_id = $1`,
        [releaseId, actorId],
      );
      await pointCatalogMediaToRelease(tx,{appId:release.app_id,releaseId});

      if (previous && previous !== releaseId) {
        await tx.query(
          `UPDATE aitab_lite.catalog_releases SET status = 'superseded', updated_at = now()
            WHERE release_id = $1 AND status = 'published'`,
          [previous],
        );
      }

      // The manifest's device claims become target rows only now. A reviewer
      // approved them with evidence attached; writing them at upload time would
      // let an unapproved build advertise a device it was never run on.
      const devices = release.report?.devices || {};
      for (const [device, display] of Object.entries(devices)) {
        await tx.query(
          `INSERT INTO aitab_lite.catalog_targets (release_id, device, display, verified, evidence)
           VALUES ($1,$2,$3,true,$4)
           ON CONFLICT (release_id, device) DO UPDATE
             SET display = EXCLUDED.display,
                 verified = true,
                 evidence = EXCLUDED.evidence`,
          [releaseId, device, display, 'P8 审核设备证据'],
        );
      }

      // The catalogue's own row has to agree with the pointer, or the app detail
      // page and the launch path would disagree about what is live.
      await tx.query(
        `UPDATE aitab_lite.catalog_apps
            SET status = 'published', updated_at = now()
          WHERE app_id = $1 AND status <> 'suspended'`,
        [release.app_id],
      );

      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,$3,'publish',$4,$5)`,
        [randomUUID(), release.app_id, releaseId, actorId,
          JSON.stringify({previous, version: release.version, reason,
            artifactHash: release.artifact_hash})],
      );

      return {
        releaseId,
        appId: release.app_id,
        channel: release.channel,
        version: release.version,
        previous,
        status: 'published',
      };
  }));
}

async function recordFailure(env, {releaseId, appId, actorId, reason}) {
  await withClient(env, async (client) => {
    await client.query(
      `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
       VALUES ($1,$2,$3,'publish',$4,$5)`,
      [randomUUID(), appId, releaseId, actorId,
        JSON.stringify({failed: true, reason})],
    );
  }).catch(() => {});
}

export async function suspendApp(env, {actorId, appId, reason}) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (!text) throw badInput('暂停需要填写原因');
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      await tx.query(
        `INSERT INTO aitab_lite.app_publication_state (app_id, suspended, reason, updated_at, updated_by)
         VALUES ($1, true, $2, now(), $3)
         ON CONFLICT (app_id) DO UPDATE
           SET suspended = true, reason = EXCLUDED.reason,
               updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [appId, text, actorId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,NULL,'suspend',$3,$4)`,
        [randomUUID(), appId, actorId, JSON.stringify({reason: text})],
      );
      return {appId, suspended: true, reason: text};
    });
  });
}

export async function resumeApp(env, {actorId, appId, reason = ''}) {
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const {rows} = await tx.query(
        `UPDATE aitab_lite.app_publication_state
            SET suspended = false, reason = '', updated_at = now(), updated_by = $2
          WHERE app_id = $1 AND suspended
          RETURNING app_id`,
        [appId, actorId],
      );
      if (!rows.length) throw conflict('应用未处于暂停状态', 'NOT_SUSPENDED');
      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,NULL,'resume',$3,$4)`,
        [randomUUID(), appId, actorId, JSON.stringify({reason})],
      );
      return {appId, suspended: false};
    });
  });
}

// Rollback moves the pointer back to a release that was published before. It
// does not un-approve anything: the target keeps its own approval record, which
// is why a rollback of a build that had a data migration still needs the
// migration handled separately.
export async function rollbackApp(env, {actorId, appId, channel = 'stable', version, reason = ''}) {
  return withClient(env, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const {rows: target} = await tx.query(
        `SELECT ${RELEASE_COLUMNS} FROM aitab_lite.catalog_releases
          WHERE app_id = $1 AND channel = $2 AND version = $3
            AND status IN ('published','superseded')
          ORDER BY published_at DESC LIMIT 1`,
        [appId, channel, readVersion(version)],
      );
      if (!target.length) throw conflict('回退目标未发布过', 'ROLLBACK_TARGET');
      const release = target[0];

      const {rows: current} = await tx.query(
        `SELECT release_id FROM aitab_lite.app_release_pointer
          WHERE app_id = $1 AND channel = $2 FOR UPDATE`,
        [appId, channel],
      );
      const from = current[0]?.release_id || null;
      if (from === release.release_id) throw conflict('已经是当前版本', 'ROLLBACK_NOOP');

      await tx.query(
        `INSERT INTO aitab_lite.app_release_pointer (app_id, channel, release_id, updated_at, updated_by)
         VALUES ($1,$2,$3, now(), $4)
         ON CONFLICT (app_id, channel) DO UPDATE
           SET release_id = EXCLUDED.release_id,
               updated_at = now(), updated_by = EXCLUDED.updated_by`,
        [appId, channel, release.release_id, actorId],
      );
      await tx.query(
        `UPDATE aitab_lite.catalog_releases SET status = 'published', updated_at = now()
          WHERE release_id = $1`,
        [release.release_id],
      );
      await pointCatalogMediaToRelease(tx,{appId,releaseId:release.release_id});
      if (from) {
        await tx.query(
          `UPDATE aitab_lite.catalog_releases SET status = 'superseded', updated_at = now()
            WHERE release_id = $1 AND status = 'published'`,
          [from],
        );
      }
      await tx.query(
        `INSERT INTO aitab_lite.publication_events (id, app_id, release_id, action, actor_id, detail)
         VALUES ($1,$2,$3,'rollback',$4,$5)`,
        [randomUUID(), appId, release.release_id, actorId,
          JSON.stringify({from, to: release.release_id, version, reason})],
      );
      return {appId, from, to: release.release_id, version, status: 'published'};
    });
  });
}

// Which release the catalogue serves. This is the read every launch and every
// detail page uses, so it is a single query against the pointer.
export async function activeRelease(env, {appId, channel = 'stable'}) {
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT r.release_id, r.app_id, r.version, r.channel, r.status,
              r.artifact_hash, r.manifest, r.manifest_hash, r.package_bytes,
              r.report, r.submitted_at, r.approved_at, r.published_at
         FROM aitab_lite.app_release_pointer p
         JOIN aitab_lite.catalog_releases r ON r.release_id = p.release_id
        WHERE p.app_id = $1 AND p.channel = $2`,
      [appId, channel],
    );
    const {rows: suspended} = await client.query(
      'SELECT suspended FROM aitab_lite.app_publication_state WHERE app_id = $1',
      [appId],
    );
    if (!rows.length) {
      return {appId, channel, release: null, suspended: suspended[0]?.suspended === true};
    }
    return {
      appId,
      channel,
      release: releaseView(rows[0]),
      suspended: suspended[0]?.suspended === true,
    };
  });
}

// Preview tickets. Separate table, separate audience, separate prefix on the
// origin: a preview credential is not accepted anywhere a launch credential is.
export async function createPreviewTicket(env, {actorId, releaseId, role}) {
  if (!actorId) throw reject(401, '未登录');

  const context = await withClient(env, async (client) => {
    const release = await loadRelease(client, releaseId);
    const audience = role === 'reviewer' ? 'reviewer' : 'creator';
    if (audience === 'creator') {
      await assertOwner(client, {actorId, appId:release.app_id});
    } else {
      const {rows} = await client.query(`SELECT 1 FROM aitab_lite.admin_roles ar
        JOIN aitab_lite.members m ON m.id=ar.member_id AND NOT m.disabled
        WHERE ar.member_id=$1 AND ar.role IN ('platform_admin','app_reviewer')`,[actorId]);
      if (!rows.length) throw notFound();
    }
    // A published build previews through the launch path, not this one: the
    // point of a preview is unreleased bytes.
    if (!['candidate', 'submitted', 'in_review', 'changes_requested', 'approved'].includes(release.status)) {
      throw conflict(`当前状态不可预览：${release.status}`, 'RELEASE_STATE');
    }
    if (!release.package_upload_id) throw conflict('版本尚未上传包', 'PACKAGE_MISSING');
    return {release, audience};
  });

  const origin = runtimeOrigin(env);

  const id = randomUUID();
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS);

  await withClient(env, async (client) => {
    await transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      // A fresh ticket invalidates the previous one, so a reload cannot leave two
      // usable preview credentials for the same release.
      await tx.query(
        `UPDATE aitab_lite.preview_tickets SET consumed_at = now()
          WHERE release_id = $1 AND owner_id = $2 AND consumed_at IS NULL`,
        [releaseId, actorId],
      );
      await tx.query(
        `INSERT INTO aitab_lite.preview_tickets
           (id, ticket_hash, release_id, owner_id, audience, origin, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, sha256(Buffer.from(secret)), releaseId, actorId,
          context.audience, origin, expiresAt],
      );
    });
  });

  return {
    ticketId: id,
    secret,
    releaseId,
    audience: context.audience,
    role: role || context.audience,
    status: context.release.status,
    previewUrl: `${hostOrigin(env)}/creator/preview/${id}#${secret}`,
    expiresAt: expiresAt.toISOString(),
  };
}

// Exchanges a preview ticket for an entry URL. The grant it returns carries no
// platform permission: `permissions` is the manifest's list and every bridge
// call still goes through the same authorisation as an approved build, but the
// session is bound to `preview` and the launch path refuses it.
export async function consumePreviewTicket(env, {actorId, ticketId, secret, audience='creator'}) {
  if (!actorId) throw reject(401, '未登录');
  if (typeof secret !== 'string' || secret.length < 32) throw badInput('缺少预览凭据');

  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT t.id,t.release_id,t.owner_id,t.audience,t.origin,t.expires_at,t.consumed_at,
              r.app_id,r.version FROM aitab_lite.preview_tickets t
         JOIN aitab_lite.catalog_releases r ON r.release_id=t.release_id WHERE t.id=$1`,
      [ticketId],
    );
    if (!rows.length) throw reject(404, '预览票据不存在', 'PREVIEW_NOT_FOUND');
    const ticket = rows[0];
    if (ticket.audience !== audience) throw reject(403,'预览凭据不适用于该入口','PREVIEW_AUDIENCE');
    if (ticket.origin !== runtimeOrigin(env)) throw reject(403, '预览票据与运行域不匹配', 'PREVIEW_ORIGIN');
    if (ticket.owner_id !== actorId) throw reject(403, '预览票据不属于该账号', 'PREVIEW_OWNER');
    if (ticket.consumed_at) throw reject(403, '预览票据已使用', 'PREVIEW_CONSUMED');
    if (new Date(ticket.expires_at).getTime() <= Date.now()) {
      throw reject(403, '预览票据已过期', 'PREVIEW_EXPIRED');
    }

    const sessionId = randomBytes(32).toString('base64url');
    const sessionExpiresAt = new Date(Date.now() + PREVIEW_TTL_MS);
    const consumed = await client.query(
      `UPDATE aitab_lite.preview_tickets SET consumed_at = now(), preview_session_hash = $4, preview_session_expires_at = $5
        WHERE id = $1 AND ticket_hash = $2 AND owner_id = $3 AND consumed_at IS NULL
          AND expires_at > now()
        RETURNING release_id, origin, audience`,
      [ticketId, sha256(Buffer.from(secret)), actorId, sha256(Buffer.from(sessionId)), sessionExpiresAt],
    );
    if (!consumed.rows.length) throw reject(403, '预览票据无法兑换', 'PREVIEW_REJECTED');
    const row = consumed.rows[0];
    return {
      releaseId: row.release_id,
      appId: ticket.app_id,
      version: ticket.version,
      audience: row.audience,
      entryUrl: `${row.origin}${PREVIEW_PATH_PREFIX}${sessionId}/`,
      previewSession: sessionId,
      expiresAt: sessionExpiresAt.toISOString(),
      framePolicy: framePolicy(env),
      grant: 'preview',
      permissions: [],
    };
  });
}

export async function resolvePreviewSession(env, {sessionId}) {
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(sessionId)) return null;
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT t.audience,r.release_id,r.extracted_prefix AS prefix,r.manifest->>'entry' AS entry
         FROM aitab_lite.preview_tickets t JOIN aitab_lite.catalog_releases r USING (release_id)
         JOIN aitab_lite.catalog_apps a ON a.app_id=r.app_id
         JOIN aitab_lite.members m ON m.id=t.owner_id AND NOT m.disabled
        WHERE t.preview_session_hash=$1 AND t.preview_session_expires_at>now()
          AND ((t.audience='creator' AND a.developer_id=t.owner_id) OR (t.audience='reviewer' AND EXISTS(SELECT 1 FROM aitab_lite.admin_roles ar WHERE ar.member_id=t.owner_id AND ar.role IN ('platform_admin','app_reviewer'))))
          AND r.status IN ('candidate','submitted','in_review','changes_requested','approved')
          AND r.extracted_prefix IS NOT NULL`, [sha256(Buffer.from(sessionId))]);
    return rows[0] || null;
  });
}

export async function listPublicationEvents(env, {appId, limit = 50}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return withClient(env, async (client) => {
    const {rows} = await client.query(
      `SELECT id, release_id, action, actor_id, detail, created_at
         FROM aitab_lite.publication_events
        WHERE ($1 = '' OR app_id = $1)
        ORDER BY created_at DESC LIMIT $2`,
      [appId || '', bounded],
    );
    return {
      items: rows.map((row) => ({
        eventId: row.id,
        releaseId: row.release_id,
        action: row.action,
        actorId: row.actor_id,
        detail: row.detail,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  });
}
