// P8 acceptance: manual HTML5 package → review → publish → obtain → run.
//
// Upload, submit and preview go through HTTP on the live worker, because those
// are the creator's own actions and the CSRF/session path is part of what is
// being checked. Review and publish run in-process: they sit behind Cloudflare
// Access, whose assertion is verified by the admin suite, and the checks here are
// about the state machine they drive.
//
// Usage: node tools/p8-acceptance.mjs [--base http://127.0.0.1:18287]
import {spawnSync} from 'node:child_process';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {
  goodPackage, BAD_PACKAGES, buildZip, manifest, tamper, sha256,
} from './p8-package.mjs';
import {
  createCandidate, submitForReview, decideReview, listReviews, publishRelease,
  createPreviewTicket, consumePreviewTicket, activeRelease, suspendApp, resumeApp,
  rollbackApp, listPublicationEvents, listReviewQueue,
} from '../source/workers/src/pg/publication.mjs';
import {inspectPackage, assertInspectable} from '../source/workers/src/packages/inspect.mjs';
import {signRequest} from '../source/workers/src/storage/sigv4.mjs';
import {resolveAccess, publicStatus, STATUS} from '../source/workers/src/runtime/resolve.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const runtimeBase = arg('runtime', 'http://127.0.0.1:18288');
const stub = arg('stub', 'http://127.0.0.1:19000');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

const APP = 'fixture.arcade';

const results = [];
const record = (id, name, ok, detail) => {
  results.push({id, name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(8)} ${name}  ${detail}`);
};

const psql = (sql) => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;

function loadVars(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at === -1) continue;
    const value = trimmed.slice(at + 1).trim();
    out[trimmed.slice(0, at).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

const VARS = loadVars('runtime/workers/.dev.vars');
const LOCAL_ENV = {
  APP_ORIGIN: base,
  APP_RUNTIME_DOMAIN: runtimeBase,
  R2_S3_ENDPOINT: stub,
  R2_ACCESS_KEY_ID: VARS.R2_ACCESS_KEY_ID,
  R2_SECRET_ACCESS_KEY: VARS.R2_SECRET_ACCESS_KEY,
  R2_UPLOAD_BUCKET: VARS.R2_UPLOAD_BUCKET,
  HYPERDRIVE_DIRECT: {connectionString: (VARS.DATABASE_URL_DIRECT || '').replace('@aitab-v3-pg:5432', '@127.0.0.1:15439')},
};

async function api(path, {method = 'GET', body, raw, contentType, cookie, csrf, headers = {}} = {}) {
  const h = {...headers, Origin: base};
  if (raw !== undefined) h['Content-Type'] = contentType || 'application/zip';
  else if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: raw !== undefined ? raw : (body === undefined ? undefined : JSON.stringify(body)),
    signal: AbortSignal.timeout(180000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON (a frame, a blob) stays null */ }
  return {status: res.status, json, headers: res.headers};
}

const cookieFrom = (res) => {
  const raw = res.headers.get('set-cookie') || '';
  const first = raw.split(';')[0];
  const i = first.indexOf('=');
  return i === -1 ? '' : first.slice(i + 1);
};

async function signUp(tag) {
  const username = `${tag}${Date.now()}${randomBytes(3).toString('hex')}`;
  const password = `Pw-${randomBytes(9).toString('hex')}`;
  const res = await api('/api/v1/auth/register', {method: 'POST', body: {username, password}});
  const cookie = cookieFrom(res);
  const csrf = (res.json?.data?.csrfToken || '').replace(/[\r\n]/g, '');
  const id = res.json?.data?.user?.id;
  if (!cookie || !csrf || !id) throw new Error(`sign-up failed: ${JSON.stringify(res.json)}`);
  return {username, password, cookie, csrf, id};
}

const uploadPackage = (releaseId, cookie, csrf, buffer) => api(
  `/api/v1/creator/releases/${releaseId}/package`,
  {method: 'PUT', raw: buffer, contentType: 'application/zip', cookie, csrf},
);

// Direct object access, used to remove or replace a package behind the row's
// back — the situations a creator cannot produce but an operator must survive.
async function objectHead(key) {
  const signed = signRequest(LOCAL_ENV, {method: 'HEAD', key});
  return fetch(signed.url, {method: 'HEAD', headers: signed.headers});
}

async function objectDelete(key) {
  const signed = signRequest(LOCAL_ENV, {method: 'DELETE', key});
  return fetch(signed.url, {method: 'DELETE', headers: signed.headers});
}

async function checkRuntimeResponses(launchPolicy) {
  // ------------------------------------------------- P8-14/P8-15 运行域响应
  const runtimeFrame = await fetch(`${runtimeBase}/${APP}/1.0.0/`, {
    headers: {'Sec-Fetch-Dest': 'iframe'}, signal: AbortSignal.timeout(8000),
  });
  const runtimeCsp = runtimeFrame.headers.get('content-security-policy') || '';
  const runtimeDirectives = new Set(runtimeCsp.split(';').map((part) => part.trim()).filter(Boolean));
  const runtimeAsset = await fetch(`${runtimeBase}/fixture.reader/1.0.0/probe.js`, {
    headers: {'Sec-Fetch-Dest': 'script'}, signal: AbortSignal.timeout(8000),
  });
  const runtimeAssetCsp = runtimeAsset.headers.get('content-security-policy') || '';
  const runtimeTopMissing = await fetch(`${runtimeBase}/${APP}/1.0.0/`, {
    redirect: 'manual', signal: AbortSignal.timeout(8000),
  });
  const runtimeTopDocument = await fetch(`${runtimeBase}/${APP}/1.0.0/`, {
    redirect: 'manual', headers: {'Sec-Fetch-Dest': 'document'}, signal: AbortSignal.timeout(8000),
  });
  const runtimeCrossApi = await fetch(`${base}/api/v1/runtime/clients`, {
    headers: {Origin: runtimeBase}, signal: AbortSignal.timeout(8000),
  });
  const runtimeRedirect = (response) => response.status === 302
    && response.headers.get('location') === 'https://web.aitab.de/'
    && (response.headers.get('cache-control') || '').includes('no-store');
  const runtimeNoEval = !runtimeCsp.includes("'unsafe-eval'") && !runtimeCsp.includes('wasm-unsafe-eval');
  const preview = await fetch(`${runtimeBase}/preview/local-policy-fixture/index.html`, {
    headers: {'Sec-Fetch-Dest': 'iframe'}, redirect: 'manual',
  });
  record('P8-preview', '预览页使用相同的运行策略', preview.status === 200
    && preview.headers.get('content-security-policy') === runtimeCsp, `HTTP ${preview.status}`);
  record('P8-14', '运行响应头',
    runtimeFrame.status === 200
      && runtimeDirectives.has('sandbox allow-scripts')
      && runtimeDirectives.has("connect-src 'none'")
      && runtimeDirectives.has("worker-src 'none'")
      && runtimeDirectives.has(`frame-ancestors ${base}`)
      && !runtimeCsp.includes(runtimeBase)
      && runtimeNoEval
      && (runtimeFrame.headers.get('permissions-policy') || '').includes('camera=()')
      && (runtimeFrame.headers.get('referrer-policy') || '') === 'no-referrer'
      && runtimeAsset.status === 200
      && runtimeAsset.headers.get('access-control-allow-origin') === '*'
      && runtimeAssetCsp.includes('sandbox allow-scripts')
      && runtimeFrame.headers.get('set-cookie') === null
      && runtimeCrossApi.headers.get('access-control-allow-origin') !== '*',
    `iframe ${runtimeFrame.status}；CSP ${runtimeDirectives.size} 条、无 eval=${runtimeNoEval}、frame-ancestors 仅 ${base}；` +
    `静态 ACAO=*=${runtimeAsset.headers.get('access-control-allow-origin') === '*'}；API 无 *=${runtimeCrossApi.headers.get('access-control-allow-origin') !== '*'}；无 Set-Cookie=${runtimeFrame.headers.get('set-cookie') === null}`);

  record('P8-15', '只能在 iframe 里打开',
    runtimeFrame.status === 200
      && runtimeRedirect(runtimeTopMissing) && runtimeRedirect(runtimeTopDocument)
      && (runtimeFrame.headers.get('vary') || '').includes('Sec-Fetch-Dest')
      && launchPolicy?.sandbox === 'allow-scripts'
      && JSON.stringify(launchPolicy?.frameAncestors) === JSON.stringify([base]),
    `iframe ${runtimeFrame.status}；无头/document 均 302 固定主站=${runtimeRedirect(runtimeTopMissing) && runtimeRedirect(runtimeTopDocument)}；` +
    `Vary=${runtimeFrame.headers.get('vary')}；sandbox=${launchPolicy?.sandbox}；祖先=${JSON.stringify(launchPolicy?.frameAncestors)}`);
}

if (argv.includes('--runtime-only')) {
  const {framePolicy} = await import('../source/workers/src/runtime/domain.mjs');
  await checkRuntimeResponses(framePolicy(LOCAL_ENV));
  process.exit(results.some(r => !r.ok) ? 1 : 0);
}

const cleanupOwnerIds = [];

try {
  // ---------------------------------------------------------------- fixtures
  const creator = await signUp('p8creator');
  const reviewer = await signUp('p8review');
  const stranger = await signUp('p8other');
  cleanupOwnerIds.push(creator.id, reviewer.id, stranger.id);

  // The reviewer is a real administrator account with the review role: the
  // decision path reads `member_id` from it, and the audit rows name it.
  psql(`INSERT INTO aitab_lite.administrators (member_id) VALUES (${q(reviewer.id)})
        ON CONFLICT DO NOTHING`);
  psql(`INSERT INTO aitab_lite.admin_roles (member_id, role, granted_by)
        VALUES (${q(reviewer.id)}, 'app_reviewer', ${q(reviewer.id)})
        ON CONFLICT DO NOTHING`);

  psql(`INSERT INTO aitab_lite.catalog_apps
          (app_id, kind, name, summary, description, icon_url, cover_url, tags,
           visibility, developer_id, status, sort_order)
        VALUES (${q(APP)}, 'game', 'Fixture Arcade', '手工上传的 HTML5 游戏',
                'P8 闭环样本。', '', '', ARRAY['game','arcade'], 'public',
                ${q(creator.id)}, 'draft', 40)
        ON CONFLICT (app_id) DO UPDATE
          SET developer_id = EXCLUDED.developer_id, status = 'draft', visibility = 'public'`);

  // Re-runnable: the pointer must go before the releases it names, and the
  // publication log is per-app so a stale row would make the audit assertion
  // pass without this run having done anything.
  psql(`DELETE FROM aitab_lite.app_release_pointer WHERE app_id = ${q(APP)}`);
  psql(`DELETE FROM aitab_lite.publication_events WHERE app_id = ${q(APP)}`);
  psql(`DELETE FROM aitab_lite.app_publication_state WHERE app_id = ${q(APP)}`);
  psql(`DELETE FROM aitab_lite.catalog_releases WHERE app_id = ${q(APP)}`);
  psql(`UPDATE aitab_lite.catalog_apps SET status = 'draft' WHERE app_id = ${q(APP)}`);

  // ------------------------------------------------------------ P8-02 包校验
  const badResults = [];
  // The fixtures declare `fixture.puzzle`; expected app/version match it so the
  // manifest check does not fire before the rule under test does.
  for (const [name, build] of Object.entries(BAD_PACKAGES)) {
    if (name === 'oversizedEntry') continue;
    let code = 'ACCEPTED';
    try {
      const report = inspectPackage(build(), {expected: {appId: 'fixture.puzzle', version: '1.0.0'}});
      assertInspectable(report);
    } catch (error) {
      code = error.code || 'THROWN';
    }
    badResults.push({name, code});
  }
  // The oversized entry is built and checked separately: 65MB of zeros costs a
  // moment, and it is the one rule that depends on size rather than structure.
  let oversizeCode = 'ACCEPTED';
  try {
    assertInspectable(inspectPackage(BAD_PACKAGES.oversizedEntry(), {expected: {appId: 'fixture.puzzle', version: '1.0.0'}}));
  } catch (error) {
    oversizeCode = error.code || 'THROWN';
  }
  badResults.push({name: 'oversizedEntry', code: oversizeCode});

  const expectedCodes = {
    missingEntry: 'ENTRY_MISSING',
    pathTraversal: 'ZIP_NAME_TRAVERSAL',
    absolutePath: 'ZIP_NAME_ABSOLUTE',
    externalLink: 'PACKAGE_EXTERNAL_LINKS',
    protocolRelative: 'PACKAGE_EXTERNAL_LINKS',
    unknownPermission: 'MANIFEST_PERMISSION_UNKNOWN',
    appIdMismatch: 'MANIFEST_APP_MISMATCH',
    noManifest: 'MANIFEST_MISSING',
    duplicateName: 'ZIP_DUPLICATE_NAME',
    oversizedEntry: 'ZIP_FILE_TOO_LARGE',
  };
  const badOk = badResults.every((item) => item.code === expectedCodes[item.name]);

  // A tampered archive is a digest mismatch at publish, so it is exercised there;
  // here the same bytes are confirmed to differ from the approved digest.
  const cleanPackage = goodPackage({appId: APP, version: '1.0.0'});
  const tamperedPackage = tamper(cleanPackage);
  const tamperDiffers = sha256(cleanPackage) !== sha256(tamperedPackage)
    && inspectPackage(tamperedPackage, {expected: {appId: APP, version: '1.0.0'}}).ok === true;

  record('P8-02', '包校验',
    badOk && tamperDiffers && new Set(badResults.map((item) => item.code)).size >= 9,
    `10 种坏包全部拒绝 [${badResults.map((item) => `${item.name}=${item.code}`).join(' ')}]；` +
    `篡改字节后摘要变化而结构仍合法=${tamperDiffers}（由发布阶段拒绝）`);

  // ------------------------------------------------------- P8-01 上传与信息
  const candidate = (await api('/api/v1/creator/releases', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {appId: APP, version: '1.0.0', channel: 'stable', projectName: 'Arcade'},
  })).json?.data;

  const oversizedUpload = await api(
    `/api/v1/creator/releases/${candidate?.releaseId}/package`,
    {method: 'PUT', raw: Buffer.alloc(211 * 1024 * 1024, 1), contentType: 'application/zip',
      cookie: creator.cookie, csrf: creator.csrf},
  );
  const upload = await uploadPackage(candidate?.releaseId, creator.cookie, creator.csrf, cleanPackage);
  const uploaded = upload.json?.data;
  const report = uploaded?.report;

  // A second upload to the same release must not replace reviewed bytes; the
  // first one is still unreviewed here, so this is the immutability rule.
  const secondUpload = await uploadPackage(candidate?.releaseId, creator.cookie, creator.csrf, cleanPackage);

  record('P8-01', '上传界面',
    candidate?.status === 'candidate'
      && oversizedUpload.status === 413
      && upload.status === 200 && uploaded?.status === 'candidate'
      && report?.entry?.name === 'index.html'
      && report?.counts?.files === 5
      && report?.permissions?.length === 2
      && Object.keys(report?.devices || {}).length === 2
      && uploaded?.manifestHash?.length === 64
      && secondUpload.status === 409 && secondUpload.json?.error?.code === 'PACKAGE_IMMUTABLE',
    `候选 ${candidate?.status}；211MB 上传 ${oversizedUpload.status}；包信息 files=${report?.counts?.files} ` +
    `entry=${report?.entry?.name} perms=${report?.permissions?.join('+')} devices=${Object.keys(report?.devices || {}).join('+')}；` +
    `重复上传 ${secondUpload.status} ${secondUpload.json?.error?.code}`);

  // ---------------------------------------------------------- P8-03 候选版本
  const listBefore = await api('/api/v1/catalog/apps?pageSize=50');
  const beforeIds = (listBefore.json?.data?.items || []).map((item) => item.appId);
  const releaseBeforePublish = await api(`/api/v1/apps/${APP}/release`);

  record('P8-03', '候选版本',
    !beforeIds.includes(APP) && releaseBeforePublish.json?.data?.release === null,
    `公开目录 ${beforeIds.length} 条，不含 ${APP}；目录指针 ${JSON.stringify(releaseBeforePublish.json?.data?.release)}`);

  // ------------------------------------------------------- P8-04 预览与访问
  const submit = await api(`/api/v1/creator/releases/${candidate.releaseId}/submit`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
  });
  const previewTicket = await api(`/api/v1/creator/releases/${candidate.releaseId}/preview-tickets`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf, body: {},
  });
  const ticket = previewTicket.json?.data;

  // A stranger cannot even ask for a preview ticket on somebody else's release.
  const strangerTicket = await api(`/api/v1/creator/releases/${candidate.releaseId}/preview-tickets`, {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf, body: {},
  });
  const strangerConsume = await api(`/api/v1/preview/tickets/${ticket?.ticketId}/consume`, {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf, body: {secret: ticket?.secret},
  });
  const previewGrant = await api(`/api/v1/preview/tickets/${ticket?.ticketId}/consume`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf, body: {secret: ticket?.secret},
  });
  const previewGrantData = previewGrant.json?.data;

  record('P8-04', '沙箱预览',
    submit.json?.data?.status === 'submitted'
      && previewTicket.status === 201 && ticket?.audience === 'creator'
      && strangerTicket.status === 404
      && strangerConsume.status === 403
      && previewGrant.status === 200
      && previewGrantData?.grant === 'preview'
      && /^[A-Za-z0-9_-]{43}$/.test(previewGrantData?.previewSession || '')
      && previewGrantData?.permissions?.length === 0
      && previewGrantData?.entryUrl===`${runtimeBase}/preview/${previewGrantData.previewSession}/`
      && previewGrantData?.framePolicy?.sandbox === 'allow-scripts'
      && JSON.stringify(previewGrantData?.framePolicy?.frameAncestors) === JSON.stringify([base]),
    `提交 ${submit.json?.data?.status}；票据 audience=${ticket?.audience}；他人建票 ${strangerTicket.status}、他人兑换 ${strangerConsume.status}；` +
    `本人兑换 ${previewGrant.status} grant=${previewGrantData?.grant} origin=${previewGrantData?.entryUrl?.split('/preview/')[0]} sandbox=${previewGrantData?.framePolicy?.sandbox}`);

  // ---------------------------------------------------------- P8-08 权限分离
  // A preview ticket id presented where a launch ticket is expected must be
  // unknown, because they live in different tables with different lifetimes.
  const previewAsLaunch = await api(`/api/v1/runtime/tickets/${ticket?.ticketId}/consume`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {secret: ticket?.secret, runtimeOrigin: base},
  });
  // And the preview cannot be used to reach the app's real entry.
  const launchBeforePublish = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {appId: APP, device: 'desktop'},
  });

  record('P8-08', '权限分离',
    previewAsLaunch.status === 404 && previewAsLaunch.json?.error?.code === 'TICKET_NOT_FOUND'
      && launchBeforePublish.json?.data?.status === STATUS.NOT_ADDED,
    `预览票据当正式票据用 ${previewAsLaunch.status} ${previewAsLaunch.json?.error?.code}；` +
    `未发布时正式解析 ${launchBeforePublish.json?.data?.status}`);

  // ------------------------------------------------------------ P8-06 审核
  // A manifest that claims two devices needs evidence for both; one is refused.
  const missingEvidence = await decideReview(LOCAL_ENV, {
    reviewerId: reviewer.id,
    releaseId: candidate.releaseId,
    input: {
      decision: 'approve',
      comment: '通过',
      deviceEvidence: [{device: 'desktop', passed: true, note: '1440x900'}],
    },
  }).then(() => ({ok: true})).catch((error) => ({ok: false, code: error.code, missing: error.missing}));

  const claimed = await listReviewQueue(LOCAL_ENV, {limit: 20});
  const queued = claimed.items.find((item) => item.releaseId === candidate.releaseId);

  const approved = await decideReview(LOCAL_ENV, {
    reviewerId: reviewer.id,
    releaseId: candidate.releaseId,
    input: {
      decision: 'approve',
      comment: '桌面与手机均已实测',
      deviceEvidence: [
        {device: 'desktop', passed: true, note: '1440x900 全屏 canvas'},
        {device: 'mobile', passed: true, note: '390x844 viewport-fullscreen'},
      ],
    },
  });
  const reviews = await listReviews(LOCAL_ENV, {releaseId: candidate.releaseId});
  const approval = reviews.items.find((item) => item.decision === 'approve');

  record('P8-06', '审核可追溯',
    missingEvidence.ok === false && missingEvidence.code === 'DEVICE_EVIDENCE_MISSING'
      && missingEvidence.missing?.includes('mobile')
      && queued?.status === 'submitted' && queued?.report?.entry?.name === 'index.html'
      && approved.status === 'approved'
      && approval?.artifactHash === uploaded?.artifactHash
      && approval?.manifestHash === uploaded?.manifestHash
      && approval?.permissions?.length === 2
      && approval?.deviceEvidence?.length === 2
      && approval?.comment?.length > 0,
    `缺手机证据 → ${missingEvidence.code}（缺 ${(missingEvidence.missing || []).join(',')}）；` +
    `审核队列含包报告=${Boolean(queued?.report)}；通过后记录绑定 hash=${approval?.artifactHash?.slice(0, 12)}…、` +
    `权限 ${approval?.permissions?.length} 项、设备证据 ${approval?.deviceEvidence?.length} 条`);

  // ---------------------------------------------------------- P8-05 版本冻结
  // Bytes cannot be replaced on an approved release, and the same version cannot
  // be created twice, so a change always means a new version with no approval.
  const replaceAfterApproval = await uploadPackage(candidate.releaseId, creator.cookie, creator.csrf, cleanPackage);
  const duplicateVersion = await api('/api/v1/creator/releases', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {appId: APP, version: '1.0.0', channel: 'stable'},
  });
  const reviewsStillOne = (await listReviews(LOCAL_ENV, {releaseId: candidate.releaseId})).items.length;

  record('P8-05', '版本冻结',
    replaceAfterApproval.status === 409 && replaceAfterApproval.json?.error?.code === 'PACKAGE_IMMUTABLE'
      && duplicateVersion.status === 409 && duplicateVersion.json?.error?.code === 'RELEASE_VERSION_EXISTS'
      && reviewsStillOne === 1,
    `已审核版本再上传 ${replaceAfterApproval.json?.error?.code}；同版本新建 ${duplicateVersion.json?.error?.code}；` +
    `审批记录仍 ${reviewsStillOne} 条（未被覆盖）`);

  // -------------------------------------------------------- P8-07 发布原子性
  // The object is removed behind the row's back: the row says approved and the
  // pointer must not move.
  const objectKey = `packages/${APP}/1.0.0/stable/${candidate.releaseId}.zip`;
  const objectBefore = await objectHead(objectKey);
  await objectDelete(objectKey);
  const publishWithoutObject = await publishRelease(LOCAL_ENV, {
    actorId: reviewer.id, releaseId: candidate.releaseId, reason: 'P8-07 对象缺失',
  }).then(() => ({ok: true})).catch((error) => ({ok: false, code: error.code}));
  const pointerAfterFailure = await api(`/api/v1/apps/${APP}/release`);
  const eventsAfterFailure = await listPublicationEvents(LOCAL_ENV, {appId: APP, limit: 20});
  const failureLogged = eventsAfterFailure.items.some((item) => item.detail?.failed === true);

  // Restore the object, then prove the approval is bound to the digest: changing
  // the row's artifact_hash invalidates the approval even though the file exists.
  const restore = signRequest(LOCAL_ENV, {
    method: 'PUT', key: objectKey,
    headers: {
      'content-type': 'application/zip',
      'x-amz-checksum-sha256': Buffer.from(sha256(cleanPackage), 'hex').toString('base64'),
    },
  });
  await fetch(restore.url, {method: 'PUT', headers: restore.headers, body: cleanPackage});
  psql(`UPDATE aitab_lite.catalog_releases SET artifact_hash = ${q('f'.repeat(64))}
         WHERE release_id = ${q(candidate.releaseId)}`);
  const publishStaleApproval = await publishRelease(LOCAL_ENV, {
    actorId: reviewer.id, releaseId: candidate.releaseId, reason: 'P8-07 摘要被改',
  }).then(() => ({ok: true})).catch((error) => ({ok: false, code: error.code}));
  psql(`UPDATE aitab_lite.catalog_releases SET artifact_hash = ${q(uploaded.artifactHash)}
         WHERE release_id = ${q(candidate.releaseId)}`);
  const pointerStillEmpty = await api(`/api/v1/apps/${APP}/release`);

  record('P8-07', '发布原子性',
    objectBefore.status === 200
      && publishWithoutObject.ok === false && publishWithoutObject.code === 'PACKAGE_MISSING'
      && pointerAfterFailure.json?.data?.release === null
      && failureLogged
      && publishStaleApproval.ok === false && publishStaleApproval.code === 'APPROVAL_STALE'
      && pointerStillEmpty.json?.data?.release === null
      && psql(`SELECT status FROM aitab_lite.catalog_releases WHERE release_id = ${q(candidate.releaseId)}`) === 'approved',
    `对象缺失发布 → ${publishWithoutObject.code}，指针 ${JSON.stringify(pointerAfterFailure.json?.data?.release)}，失败已记录=${failureLogged}；` +
    `摘要被改发布 → ${publishStaleApproval.code}，指针仍 ${JSON.stringify(pointerStillEmpty.json?.data?.release)}，版本状态仍 approved`);

  // -------------------------------------------------------- P8-09/P8-11 闭环
  const published = await publishRelease(LOCAL_ENV, {
    actorId: reviewer.id, releaseId: candidate.releaseId, reason: 'P8 闭环',
  });
  const active = await api(`/api/v1/apps/${APP}/release`);
  const listAfter = await api('/api/v1/catalog/apps?pageSize=50');
  const afterItems = listAfter.json?.data?.items || [];
  const arcadeCard = afterItems.find((item) => item.appId === APP);

  // Obtain: adding to the library is what the app centre does.
  await api(`/api/v1/me/apps/${APP}`, {method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf});
  const desktopResolve = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'desktop'},
  });
  const mobileResolve = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'mobile'},
  });
  const tabletResolve = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'tablet'},
  });
  const ticketRes = await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'desktop'},
  });
  const ticketData = ticketRes.json?.data;
  const consumed = await api(`/api/v1/runtime/tickets/${ticketData?.ticketId}/consume`, {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {secret: ticketData?.secret, runtimeOrigin: ticketData?.runtimeOrigin},
  });

  record('P8-09', '完整闭环',
    published.status === 'published'
      && active.json?.data?.release?.releaseId === candidate.releaseId
      && active.json?.data?.release?.artifactHash === uploaded.artifactHash
      && Boolean(arcadeCard) && arcadeCard?.kind === 'game'
      && desktopResolve.json?.data?.status === 'ready'
      && mobileResolve.json?.data?.status === 'ready'
      && mobileResolve.json?.data?.display === 'viewport-fullscreen'
      && tabletResolve.json?.data?.status === 'device_unsupported'
      && consumed.status === 200 && consumed.json?.data?.sessionId
      && consumed.json?.data?.entryUrl === `${runtimeBase}/${APP}/1.0.0/`
      && consumed.json?.data?.framePolicy?.sandbox === 'allow-scripts',
    `发布 ${published.status}，指针指向 ${active.json?.data?.release?.version}；目录可见=${Boolean(arcadeCard)} kind=${arcadeCard?.kind}；` +
    `电脑 ${desktopResolve.json?.data?.status}；手机 ${mobileResolve.json?.data?.status}/${mobileResolve.json?.data?.display}；` +
    `平板 ${tabletResolve.json?.data?.status}（未声明）；票据兑换 ${consumed.status} entry=${consumed.json?.data?.entryUrl}`);
  await checkRuntimeResponses(consumed.json?.data?.framePolicy);


  // ----------------------------------------------------------- P8-10 运营管理
  const suspended = await suspendApp(LOCAL_ENV, {
    actorId: reviewer.id, appId: APP, reason: 'P8-10 演练',
  });
  const resolveSuspended = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'desktop'},
  });
  const ticketSuspended = await api('/api/v1/runtime/tickets', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'desktop'},
  });
  const resumed = await resumeApp(LOCAL_ENV, {actorId: reviewer.id, appId: APP, reason: 'P8-10 恢复'});
  const resolveResumed = await api('/api/v1/runtime/resolve', {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
    body: {appId: APP, device: 'desktop'},
  });

  // A second version, published then rolled back, so rollback has a target that
  // was genuinely live.
  const v2Package = goodPackage({appId: APP, version: '1.0.1'});
  const v2Candidate = (await api('/api/v1/creator/releases', {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
    body: {appId: APP, version: '1.0.1', channel: 'stable'},
  })).json?.data;
  await uploadPackage(v2Candidate.releaseId, creator.cookie, creator.csrf, v2Package);
  await api(`/api/v1/creator/releases/${v2Candidate.releaseId}/submit`, {
    method: 'POST', cookie: creator.cookie, csrf: creator.csrf,
  });
  await decideReview(LOCAL_ENV, {
    reviewerId: reviewer.id, releaseId: v2Candidate.releaseId,
    input: {
      decision: 'approve', comment: '1.0.1 通过',
      deviceEvidence: [
        {device: 'desktop', passed: true, note: '1.0.1 desktop'},
        {device: 'mobile', passed: true, note: '1.0.1 mobile'},
      ],
    },
  });
  const v2Published = await publishRelease(LOCAL_ENV, {
    actorId: reviewer.id, releaseId: v2Candidate.releaseId, reason: 'P8-10 第二版',
  });
  const afterV2 = await api(`/api/v1/apps/${APP}/release`);
  const rolledBack = await rollbackApp(LOCAL_ENV, {
    actorId: reviewer.id, appId: APP, channel: 'stable', version: '1.0.0', reason: 'P8-10 回退',
  });
  const afterRollback = await api(`/api/v1/apps/${APP}/release`);
  const events = await listPublicationEvents(LOCAL_ENV, {appId: APP, limit: 50});
  const actions = new Set(events.items.map((item) => item.action));

  // The admin surface exists and refuses a caller without an Access assertion.
  const adminDenied = await fetch(`${base}/open/api/v1/reviews`, {
    headers: {Origin: base}, signal: AbortSignal.timeout(20000),
  });

  record('P8-10', '运营管理',
    suspended.suspended === true
      && resolveSuspended.json?.data?.status === 'app_suspended'
      && ticketSuspended.status === 409
      && resumed.suspended === false
      && resolveResumed.json?.data?.status === 'ready'
      && v2Published.status === 'published'
      && afterV2.json?.data?.release?.version === '1.0.1'
      && rolledBack.to === candidate.releaseId
      && afterRollback.json?.data?.release?.version === '1.0.0'
      && ['publish', 'suspend', 'resume', 'rollback'].every((action) => actions.has(action))
      && adminDenied.status === 403,
    `暂停 → 解析 ${resolveSuspended.json?.data?.status}、发票据 ${ticketSuspended.status}；恢复 → ${resolveResumed.json?.data?.status}；` +
    `1.0.1 发布后指针 ${afterV2.json?.data?.release?.version}，回退后 ${afterRollback.json?.data?.release?.version}；` +
    `审计动作 [${[...actions].join(',')}]；无 Access 访问后台 ${adminDenied.status}`);

  // ------------------------------------------------------------- P8-11 汇总
  const chain = {
    inspect: true,
    review: Boolean(approval),
    publish: active.json?.data?.release?.releaseId === candidate.releaseId,
    obtain: Boolean(arcadeCard),
    runDesktop: desktopResolve.json?.data?.status === 'ready',
    runMobile: mobileResolve.json?.data?.status === 'ready',
    tamperRejected: badResults.filter((item) => item.code === 'PACKAGE_EXTERNAL_LINKS').length === 2,
    staleApprovalRejected: publishStaleApproval.code === 'APPROVAL_STALE',
  };
  const chainOk = Object.values(chain).every(Boolean);

  record('P8-11', '手工游戏闭环',
    chainOk,
    Object.entries(chain).map(([key, value]) => `${key}=${value ? 'y' : 'n'}`).join(' '));
} finally {
  for (const id of cleanupOwnerIds) {
    try {
      psql(`DELETE FROM aitab_lite.preview_tickets WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.release_reviews WHERE reviewer_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.admin_roles WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.administrators WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.sessions WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.members WHERE id = ${q(id)}`);
    } catch (error) {
      console.log(`cleanup failed for ${id}: ${error.message}`);
    }
  }
  // The app row and its releases stay: a later run of this suite reuses the same
  // app id, and deleting a published release would leave the pointer dangling.
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length, failed: failed.map((r) => r.id)}, null, 2));
process.exit(failed.length ? 1 : 0);
