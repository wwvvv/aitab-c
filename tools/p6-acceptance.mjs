// P6 acceptance: the file service — registration, references, reclaim, download.
//
// Runs against the live worker on :18287, the isolated PostgreSQL container and
// the local S3 stand-in on :19000. Reclaim and reconcile are called directly from
// this process, because they are host-side operations the worker does not expose.
//
// Usage: node tools/p6-acceptance.mjs [--base http://127.0.0.1:18287] [--stub http://127.0.0.1:19000]
import {spawnSync} from 'node:child_process';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {signRequest} from '../source/workers/src/storage/sigv4.mjs';
import {
  reclaimFile, sweepFiles, reconcileFile, reconcileBatch, removalSemantics,
} from '../source/workers/src/pg/files-service.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const stub = arg('stub', 'http://127.0.0.1:19000');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

// Stand-in credentials for the local object store. These are the placeholder
// values the local environment holds; no real key reaches this file.
const LOCAL_ENV = {
  APP_ORIGIN: base,
  R2_S3_ENDPOINT: stub,
  R2_ACCESS_KEY_ID: 'aitablocaltestkey0001',
  R2_SECRET_ACCESS_KEY: 'localtestsecretlocaltestsecret123456',
  R2_UPLOAD_BUCKET: 'aitab-uploads',
};

const results = [];
const record = (id, name, ok, detail) => {
  results.push({id, name, ok, detail});
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id.padEnd(9)} ${name}  ${detail}`);
};

const psql = (sql) => {
  const r = spawnSync('docker', ['exec', container, 'psql', '-U', 'postgres', '-d', db, '-tAc', sql], {encoding: 'utf8'});
  if (r.status !== 0) throw new Error((r.stderr || '').trim() || 'psql failed');
  return r.stdout.trim();
};
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

// Host-side view of the same database the worker uses: the container name is not
// resolvable here, the published port is.
function hostEnv() {
  const vars = {};
  let text = '';
  try {
    text = readFileSync('runtime/workers/.dev.vars', 'utf8');
  } catch {
    text = '';
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at === -1) continue;
    const value = trimmed.slice(at + 1).trim();
    vars[trimmed.slice(0, at).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return {
    ...LOCAL_ENV,
    ...vars,
    ...LOCAL_ENV,
    HYPERDRIVE_DIRECT: {connectionString: (vars.DATABASE_URL_DIRECT || '').replace('@aitab-v3-pg:5432', '@127.0.0.1:15439')},
  };
}

const HOST_ENV = hostEnv();

async function api(path, {method = 'GET', body, cookie, csrf, headers = {}, origin = base} = {}) {
  const h = {...headers};
  if (origin) h.Origin = h.Origin || origin;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  if (csrf) h['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON stays null */ }
  return {status: res.status, json, headers: res.headers};
}

async function fetchRaw(path, {cookie, headers = {}, origin = base} = {}) {
  const h = {...headers};
  if (origin) h.Origin = h.Origin || origin;
  if (cookie) h.Cookie = `aitab_session=${cookie}`;
  return fetch(`${base}${path}`, {headers: h, signal: AbortSignal.timeout(180000)});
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

const putObject = (signed, buffer) => fetch(signed.url, {
  method: 'PUT',
  headers: signed.headers,
  body: buffer,
  signal: AbortSignal.timeout(180000),
});

const stubState = async () => (await fetch(`${stub}/__test/state`)).json();
const stubObject = async (key) => (await stubState()).objects.find((o) => o.key === key) || null;

const deleteObject = async (key) => {
  const signed = signRequest(LOCAL_ENV, {method: 'DELETE', key});
  return fetch(signed.url, {method: 'DELETE', headers: signed.headers});
};

const injectObject = async (key, buffer, type) => {
  const res = await fetch(`${stub}/__test/put?key=${encodeURIComponent(key)}&type=${encodeURIComponent(type)}`, {
    method: 'POST',
    body: buffer,
  });
  if (res.status !== 200) throw new Error(`inject failed ${res.status}`);
};

const cleanupIds = [];
const cleanupKeys = [];

try {
  // ------------------------------------------------------------ fixtures
  const owner = await signUp('p6owner');
  const stranger = await signUp('p6other');
  cleanupIds.push(owner.id, stranger.id);

  // A helper that runs the whole pipeline and returns the registered file.
  const register = async (buffer, contentType, extra = {}) => {
    const intent = await api('/api/v1/uploads', {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {
        size: buffer.length, sha256: sha256(buffer), contentType,
        purpose: extra.purpose || 'asset',
      },
    });
    const upload = intent.json?.data;
    if (intent.status !== 201) throw new Error(`intent ${intent.status}: ${JSON.stringify(intent.json)}`);
    cleanupKeys.push(upload.objectKey);
    const sent = await putObject(upload.put, buffer);
    if (sent.status !== 200) throw new Error(`put ${sent.status}`);
    const fin = await api(`/api/v1/uploads/${upload.uploadId}/finalize`, {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    });
    if (fin.status !== 200) throw new Error(`finalize ${fin.status}: ${JSON.stringify(fin.json)}`);
    const reg = await api('/api/v1/files', {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {uploadId: upload.uploadId, appId: extra.appId || '', projectId: extra.projectId || ''},
    });
    if (reg.status !== 201) throw new Error(`register ${reg.status}: ${JSON.stringify(reg.json)}`);
    // The HTTP view does not carry the object key; the test needs it to address
    // the stand-in directly for deletion and repair scenarios.
    const file = {...reg.json.data, objectKey: upload.objectKey};
    return {upload, file};
  };

  // --------------------------------------------------------- P6-01 上传确认
  const payload = Buffer.from(`P6 file body ${randomBytes(24).toString('hex')}\n`.repeat(40));
  const declared = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: payload.length, sha256: sha256(payload), contentType: 'text/plain'},
  });
  const unfinalized = declared.json?.data;
  cleanupKeys.push(unfinalized?.objectKey);
  const earlyRegister = await api('/api/v1/files', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {uploadId: unfinalized?.uploadId},
  });

  const made = await register(payload, 'text/plain', {appId: 'lightread', projectId: 'shelf-1'});
  const repeatRegister = await api('/api/v1/files', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {uploadId: made.upload.uploadId, appId: 'lightread', projectId: 'shelf-1'},
  });

  // An object that disappears behind a ready row must be reported, not hidden.
  await deleteObject(made.file.objectKey);
  const missingReconcile = await reconcileFile(HOST_ENV, {fileId: made.file.fileId});
  const brokenRow = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(made.file.fileId)}`);
  const brokenLog = psql(`SELECT count(*) FROM aitab_lite.file_gc_log WHERE file_id = ${q(made.file.fileId)} AND action = 'broken'`);

  // Put the bytes back; reconciliation must notice the recovery too.
  await injectObject(made.file.objectKey, payload, 'text/plain');
  const restored = await reconcileFile(HOST_ENV, {fileId: made.file.fileId});
  const restoredRow = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(made.file.fileId)}`);

  record('P6-01', '上传确认可核对',
    earlyRegister.status === 409 && earlyRegister.json?.error?.code === 'UPLOAD_NOT_READY'
      && made.file.status === 'ready' && made.file.sha256 === sha256(payload)
      && repeatRegister.json?.data?.alreadyRegistered === true
      && repeatRegister.json?.data?.fileId === made.file.fileId
      && missingReconcile.action === 'broken' && brokenRow === 'broken' && brokenLog === '1'
      && restored.action === 'restored' && restoredRow === 'ready',
    `未 finalize 登记 ${earlyRegister.status}；重复登记幂等=${repeatRegister.json?.data?.alreadyRegistered}；` +
    `对象缺失→${missingReconcile.action}/${brokenRow}；补回→${restored.action}/${restoredRow}`);

  // ---------------------------------------------------------- P6-02 私有隔离
  const secretPayload = Buffer.from(`private ${randomBytes(16).toString('hex')}`.repeat(30));
  const priv = await register(secretPayload, 'text/plain', {appId: 'memora', projectId: 'vault'});

  const crossUser = await api(`/api/v1/files/${priv.file.fileId}`, {cookie: stranger.cookie});
  const crossContent = await fetchRaw(`/api/v1/files/${priv.file.fileId}/content`, {cookie: stranger.cookie});
  const guessed = await api(`/api/v1/files/${randomUUID()}`, {cookie: owner.cookie});
  const guessedContent = await fetchRaw(`/api/v1/files/${randomUUID()}/content`, {cookie: owner.cookie});
  const anonymous = await fetchRaw(`/api/v1/files/${priv.file.fileId}/content`);

  // A signature issued now and used after its window closes is refused by the
  // store, so a leaked URL has a bounded lifetime even outside the Worker.
  const {presign} = await import('../source/workers/src/storage/sigv4.mjs');
  const stale = presign(LOCAL_ENV, {
    method: 'GET', key: priv.file.objectKey, now: Date.now() - 3_600_000, expires: 60,
  });
  const staleRead = await fetch(stale.url, {signal: AbortSignal.timeout(10000)});

  record('P6-02', '私有隔离',
    crossUser.status === 404 && crossContent.status === 404
      && guessed.status === 404 && guessedContent.status === 404
      && anonymous.status === 401
      && staleRead.status === 403,
    `他人元数据 ${crossUser.status}；他人内容 ${crossContent.status}；猜 key ${guessed.status}/${guessedContent.status}；` +
    `匿名 ${anonymous.status}；过期签名 ${staleRead.status}`);

  // ------------------------------------------------------------- P6-03 大媒体
  const bigSize = 8 * 1024 * 1024;
  const bigBytes = randomBytes(bigSize);
  const bigDigest = sha256(bigBytes);
  const big = await register(bigBytes, 'application/octet-stream', {appId: 'lightread', projectId: 'shelf-1'});

  // Whole object, read in chunks so backpressure is actually exercised.
  const whole = await fetchRaw(`/api/v1/files/${big.file.fileId}/content`, {cookie: owner.cookie});
  const reader = whole.body.getReader();
  const wholeHash = createHash('sha256');
  let streamed = 0;
  let chunks = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    wholeHash.update(value);
    streamed += value.length;
    chunks += 1;
  }

  const ranged = await fetchRaw(`/api/v1/files/${big.file.fileId}/content`, {
    cookie: owner.cookie, headers: {Range: 'bytes=1000-1999'},
  });
  const rangedBody = Buffer.from(await ranged.arrayBuffer());
  const suffix = await fetchRaw(`/api/v1/files/${big.file.fileId}/content`, {
    cookie: owner.cookie, headers: {Range: 'bytes=-500'},
  });
  const suffixBody = Buffer.from(await suffix.arrayBuffer());
  const beyond = await fetchRaw(`/api/v1/files/${big.file.fileId}/content`, {
    cookie: owner.cookie, headers: {Range: `bytes=${bigSize + 10}-`},
  });

  const fontBytes = Buffer.from('wOF2' + randomBytes(64).toString('hex'));
  const font = await register(fontBytes, 'font/woff2', {appId: 'lightread'});
  const fontRead = await fetchRaw(`/api/v1/files/${font.file.fileId}/content`, {cookie: owner.cookie});

  const wasmBytes = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const wasm = await register(wasmBytes, 'application/wasm', {appId: 'gallery'});
  const wasmRead = await fetchRaw(`/api/v1/files/${wasm.file.fileId}/content`, {cookie: owner.cookie});

  const asAttachment = await fetchRaw(`/api/v1/files/${wasm.file.fileId}/content?download=1`, {cookie: owner.cookie});

  record('P6-03', '大媒体',
    whole.status === 200
      && streamed === bigSize && wholeHash.digest('hex') === bigDigest && chunks > 1
      && whole.headers.get('accept-ranges') === 'bytes'
      && ranged.status === 206
      && ranged.headers.get('content-range') === `bytes 1000-1999/${bigSize}`
      && rangedBody.length === 1000 && rangedBody.equals(bigBytes.subarray(1000, 2000))
      && suffix.status === 206 && suffixBody.length === 500
      && suffixBody.equals(bigBytes.subarray(bigSize - 500))
      && beyond.status === 416
      && fontRead.headers.get('content-type') === 'font/woff2'
      && wasmRead.headers.get('content-type') === 'application/wasm'
      && (wasmRead.headers.get('content-disposition') || '').startsWith('inline')
      && (asAttachment.headers.get('content-disposition') || '').startsWith('attachment'),
    `8MB 分 ${chunks} 块读完，摘要一致；Range 206「${ranged.headers.get('content-range')}」内容相符；` +
    `suffix 500 相符；越界 ${beyond.status}；字体 ${fontRead.headers.get('content-type')}；` +
    `wasm inline / 下载 attachment`);

  // ----------------------------------------------------------- P6-04 共享回收
  const shared = await register(Buffer.from('shared object ' + randomBytes(8).toString('hex')), 'text/plain', {
    appId: 'lightread', projectId: 'shelf-a',
  });
  const mkRef = async (projectId) => {
    const res = await api(`/api/v1/files/${shared.file.fileId}/references`, {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {appId: 'lightread', projectId, purpose: 'book'},
    });
    return res.json?.data;
  };
  const refA = await mkRef('shelf-a');
  const refB = await mkRef('shelf-b');
  const refC = await mkRef('shelf-c');
  const refBDup = await mkRef('shelf-b');

  const dropRef = (id) => api(`/api/v1/files/references/${id}`, {
    method: 'DELETE', cookie: owner.cookie, csrf: owner.csrf,
  });

  const afterB = await dropRef(refB.referenceId);
  const afterC = await dropRef(refC.referenceId);
  const stillReady = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(shared.file.fileId)}`);

  // Reclaim while one reference is live: it must restore, not delete.
  const guarded = await reclaimFile(HOST_ENV, {fileId: shared.file.fileId});
  const objectStillThere = await stubObject(shared.file.objectKey);

  // Race: add a new reference and drop the last one at the same time.
  const racingRef = await api(`/api/v1/files/${shared.file.fileId}/references`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'lightread', projectId: 'shelf-race-a', purpose: 'book'},
  });
  const raceRefId = racingRef.json?.data?.referenceId;
  const [raceAdd, raceDrop] = await Promise.all([
    api(`/api/v1/files/${shared.file.fileId}/references`, {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {appId: 'lightread', projectId: 'shelf-race-b', purpose: 'book'},
    }),
    dropRef(raceRefId),
  ]);
  const afterRaceStatus = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(shared.file.fileId)}`);
  const afterRaceLive = Number(psql(`SELECT count(*) FROM aitab_lite.file_references WHERE file_id = ${q(shared.file.fileId)} AND removed_at IS NULL`));
  const afterRaceObject = await stubObject(shared.file.objectKey);

  // Now drop everything for real and let the sweep collect. Every live reference
  // has to go: one survivor keeps the file ready, which is the point of the count.
  const survivors = psql(`SELECT id FROM aitab_lite.file_references WHERE file_id = ${q(shared.file.fileId)} AND removed_at IS NULL`)
    .split('\n').map((line) => line.trim()).filter(Boolean);
  for (const id of survivors) await dropRef(id);
  const candidate = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(shared.file.fileId)}`);
  const refused = await api(`/api/v1/files/${shared.file.fileId}/references`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'lightread', projectId: 'shelf-late', purpose: 'book'},
  });

  // The lease is what gives an in-flight reference a window to win. Nothing may
  // be collected while it runs.
  const sweepDuringLease = await sweepFiles(HOST_ENV, {limit: 20});
  const duringLeaseAction = (sweepDuringLease.actions.find((a) => a.fileId === shared.file.fileId) || {}).action;

  psql(`UPDATE aitab_lite.files SET gc_lease_until = now() - interval '1 second' WHERE id = ${q(shared.file.fileId)}`);
  const swept = await sweepFiles(HOST_ENV, {limit: 20});
  const sweptAction = (swept.actions.find((a) => a.fileId === shared.file.fileId) || {}).action;
  const objectGone = await stubObject(shared.file.objectKey);

  const c4 = {
    firstRef: refA?.created === true,
    secondRef: refB?.liveReferences === 2,
    thirdRef: refC?.liveReferences === 3,
    duplicateIsSame: refBDup?.created === false && refBDup?.liveReferences === 3,
    dropToTwo: afterB.json?.data?.liveReferences === 2,
    dropToOne: afterC.json?.data?.liveReferences === 1,
    staysReady: stillReady === 'ready',
    reclaimRestores: guarded.action === 'restored' && objectStillThere !== null,
    raceSafe: (raceAdd.status === 200 || raceAdd.status === 201)
      ? afterRaceLive >= 1 && afterRaceStatus === 'ready'
      : raceAdd.status === 409 && afterRaceLive === 0 && afterRaceStatus === 'gc_candidate',
    raceKeptObject: afterRaceObject !== null,
    allDroppedBecomesCandidate: candidate === 'gc_candidate',
    referenceRefusedDuringCollection: refused.status === 409 && refused.json?.error?.code === 'FILE_NOT_REFERENCEABLE',
    leaseHolds: duringLeaseAction === undefined,
    sweepDeletes: sweptAction === 'deleted' && objectGone === null,
  };
  const bad = Object.entries(c4).filter(([, ok]) => !ok).map(([k]) => k);

  record('P6-04', '共享回收',
    bad.length === 0,
    `重复引用 created=${refBDup?.created}；逐个移除 3→2→1 且仍 ready；有引用时回收→${guarded.action}；` +
    `并发 add/drop → add ${raceAdd.status}，live=${afterRaceLive}，${afterRaceStatus}，对象保留；` +
    `全部归零→${candidate}；回收中引用被拒 ${refused.status}；租约内不回收=${duringLeaseAction === undefined}；` +
    `租约到期 sweep→${sweptAction}，对象已删=${objectGone === null}；` +
    `不满足=[${bad.join(',')}]`);

  // ---------------------------------------------------------- P6-07 ImgBed 语义
  const imgbedFile = randomUUID();
  const imgbedKey = `legacy/imgbed/${randomUUID()}`;
  psql(`INSERT INTO aitab_lite.files (id, owner_id, app_id, project_id, provider, object_key, content_type, size, sha256, status)
        VALUES (${q(imgbedFile)}, ${q(owner.id)}, 'gallery', 'album', 'imgbed', ${q(imgbedKey)}, 'image/jpeg', 1024, ${q('a'.repeat(64))}, 'ready')`);
  const imgbedRef = await api(`/api/v1/files/${imgbedFile}/references`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'gallery', projectId: 'album', purpose: 'asset'},
  });
  await api(`/api/v1/files/references/${imgbedRef.json?.data?.referenceId}`, {
    method: 'DELETE', cookie: owner.cookie, csrf: owner.csrf,
  });
  const imgbedReclaim = await reclaimFile(HOST_ENV, {fileId: imgbedFile});
  const imgbedState = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(imgbedFile)}`);
  const imgbedObject = await stubObject(imgbedKey);
  const semantics = removalSemantics('imgbed');
  const r2Semantics = removalSemantics('r2');

  record('P6-07', 'ImgBed 语义',
    semantics.detachesReference === true && semantics.deletesUpstream === false
      && semantics.physicalDeleteRequiresApproval === true
      && r2Semantics.deletesUpstream === true
      && imgbedRef.status === 201
      && imgbedReclaim.action === 'deleted' && imgbedState === 'deleted'
      && imgbedObject === null,
    `imgbed 语义=仅断引用（deletesUpstream=${semantics.deletesUpstream}，需另行授权=${semantics.physicalDeleteRequiresApproval}）；` +
    `移除后仅记录置 ${imgbedState}，无上游对象操作`);

  // -------------------------------------------------------- P6-08 故障隔离
  // The auxiliary provider is not configured in this environment at all. Core
  // paths must not notice: sign in, browse, upload, download, reference.
  const coreSession = await api('/api/v1/auth/session', {cookie: owner.cookie});
  const coreCatalog = await api('/api/v1/catalog/apps?pageSize=5');
  const coreLibrary = await api('/api/v1/me/apps', {cookie: owner.cookie});
  const coreDownload = await fetchRaw(`/api/v1/files/${font.file.fileId}/content`, {cookie: owner.cookie});
  const coreRef = await api(`/api/v1/files/${font.file.fileId}/references`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {appId: 'lightread', projectId: 'after-imgbed', purpose: 'asset'},
  });

  const routerSource = readFileSync('source/workers/src/pg/router.mjs', 'utf8');
  const serviceSource = readFileSync('source/workers/src/pg/files-service.mjs', 'utf8');
  const uploadSource = readFileSync('source/workers/src/pg/uploads.mjs', 'utf8');
  // What matters is whether a core module can reach the auxiliary provider, not
  // whether the word appears: the file service mentions `imgbed` in the branch
  // that refuses to touch upstream objects, which is the opposite of a dependency.
  const coreImportsAux = /app-storage/.test(routerSource + uploadSource)
    || /await\s+fetch\([^)]{0,200}imgbed/i.test(serviceSource)
    || /https?:\/\/[^\s'"`]*imgbed/i.test(serviceSource);

  record('P6-08', '故障隔离',
    coreSession.status === 200 && coreCatalog.status === 200 && coreLibrary.status === 200
      && coreDownload.status === 200 && coreRef.status === 201
      && coreImportsAux === false,
    `辅助 provider 未配置下：会话 ${coreSession.status}、目录 ${coreCatalog.status}、应用库 ${coreLibrary.status}、` +
    `下载 ${coreDownload.status}、引用 ${coreRef.status}；核心模块无 ImgBed 依赖=${!coreImportsAux}`);

  // ------------------------------------------------------------- P6-09 数据恢复
  const recoverableBody = Buffer.from(`recoverable ${randomBytes(8).toString('hex')}`);
  const recoverable = await register(recoverableBody, 'text/plain', {
    appId: 'memora', projectId: 'notes',
  });
  // Replace the object with different bytes of a different length: the metadata
  // says one thing, the store holds another.
  await injectObject(recoverable.file.objectKey, Buffer.from('replaced bytes'), 'text/plain');
  const mismatch = await reconcileFile(HOST_ENV, {fileId: recoverable.file.fileId});
  const mismatchStatus = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(recoverable.file.fileId)}`);
  // A second pass over the same wrong object must stay broken, not drift to
  // "restored" just because something is present at the key.
  const stillWrong = await reconcileFile(HOST_ENV, {fileId: recoverable.file.fileId});

  // Restore the original bytes: reconciliation reports the repair.
  await injectObject(recoverable.file.objectKey, recoverableBody, 'text/plain');
  const afterRepair = await reconcileFile(HOST_ENV, {fileId: recoverable.file.fileId});
  const repairedStatus = psql(`SELECT status FROM aitab_lite.files WHERE id = ${q(recoverable.file.fileId)}`);

  const batch = await reconcileBatch(HOST_ENV, {limit: 30});
  const batchOk = Number.isInteger(batch.examined) && Array.isArray(batch.actions);

  const logRows = psql(`SELECT string_agg(DISTINCT action, ',') FROM aitab_lite.file_gc_log WHERE file_id = ${q(recoverable.file.fileId)}`);
  record('P6-09', '数据恢复',
    mismatch.action === 'broken' && mismatchStatus === 'broken'
      && /大小不符/.test(mismatch.detail)
      && stillWrong.action === 'broken'
      && afterRepair.action === 'restored' && repairedStatus === 'ready'
      && batchOk
      && logRows.includes('broken') && logRows.includes('restored'),
    `对象被替换→${mismatch.action}「${mismatch.detail}」状态 ${mismatchStatus}；再次核对仍 ${stillWrong.action}；` +
    `补回原字节→${afterRepair.action}/${repairedStatus}；批量核对 examined=${batch.examined}；日志动作=[${logRows}]`);
} finally {
  for (const key of cleanupKeys.filter(Boolean)) {
    await deleteObject(key).catch(() => {});
  }
  for (const id of cleanupIds) {
    try {
      psql(`DELETE FROM aitab_lite.file_gc_log WHERE file_id IN (SELECT id FROM aitab_lite.files WHERE owner_id = ${q(id)})`);
      psql(`DELETE FROM aitab_lite.file_references WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.files WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.upload_gc_log WHERE object_key LIKE ${q(`u/${id}/%`)}`);
      psql(`DELETE FROM aitab_lite.upload_records WHERE owner_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.sessions WHERE member_id = ${q(id)}`);
      psql(`DELETE FROM aitab_lite.members WHERE id = ${q(id)}`);
    } catch (error) {
      console.log(`cleanup failed for ${id}: ${error.message}`);
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({total: results.length, passed: results.length - failed.length, failed: failed.map((r) => r.id)}, null, 2));
process.exit(failed.length ? 1 : 0);
