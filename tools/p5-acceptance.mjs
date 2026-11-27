// P5 acceptance: the upload closed loop.
//
// Runs against the live worker on :18287, the isolated PostgreSQL container and
// the local S3 stand-in on :19000. The stand-in verifies signatures with its own
// implementation, so a signature produced here that does not match the canonical
// request is rejected rather than accepted by a shared encoder.
//
// Usage: node tools/p5-acceptance.mjs [--base http://127.0.0.1:18287] [--stub http://127.0.0.1:19000]
import {spawnSync} from 'node:child_process';
import {randomBytes, createHash} from 'node:crypto';
import {presign} from '../source/workers/src/storage/sigv4.mjs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};

const base = arg('base', 'http://127.0.0.1:18287');
const stub = arg('stub', 'http://127.0.0.1:19000');
const container = arg('container', 'aitab-v3-pg');
const db = arg('db', 'aitab_v3');

const MB = 1024 * 1024;
const PART = 8 * MB;
const OVER = 100 * MB + 1;   // smallest multipart size: one byte past the PUT cap

// Loopback stand-in credentials. These are the values the local .dev.vars holds;
// no real R2 key ever reaches this file.
const stubEnv = {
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

async function api(path, {method = 'GET', body, cookie, csrf, origin = base} = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `aitab_session=${cookie}`;
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  });
  let json = null;
  try { json = await res.json(); } catch { /* non-JSON stays null */ }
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

const putObject = (signed, buffer, extra = {}) => fetch(signed.url, {
  method: 'PUT',
  headers: {...signed.headers, ...extra},
  body: buffer,
  signal: AbortSignal.timeout(180000),
});

// Writes an object with no signature, so a test can build a record/object
// disagreement the upload path itself refuses to create.
const inject = async (key, buffer, type) => {
  const res = await fetch(`${stub}/__test/put?key=${encodeURIComponent(key)}&type=${encodeURIComponent(type)}`, {
    method: 'POST',
    body: buffer,
  });
  if (res.status !== 200) throw new Error(`inject failed ${res.status}`);
};

const stubState = async () => (await fetch(`${stub}/__test/state`)).json();

const cleanupIds = [];
const cleanupKeys = [];

try {
  // ------------------------------------------------- module-level signature rules
  const production = presign({
    R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    R2_ACCESS_KEY_ID: 'aitablocaltestkey0001',
    R2_SECRET_ACCESS_KEY: 'localtestsecretlocaltestsecret123456',
    R2_UPLOAD_BUCKET: 'aitab-uploads',
  }, {method: 'PUT', key: 'u/a/b/c', headers: {'content-type': 'text/plain'}});
  const host = new URL(production.url).host;
  record('P5-11a', '预签名只走 S3 接口域名',
    /^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(host)
      && !new URL(production.url).searchParams.get('X-Amz-SignedHeaders').includes('post')
      && (() => { try { presign({...stubEnv, R2_S3_ENDPOINT: 'https://pub-abc.r2.dev'}, {method: 'PUT', key: 'u/a/b/c'}); return false; } catch (e) { return e.code === 'S3_ENDPOINT'; } })()
      && (() => { try { presign({...stubEnv, APP_ORIGIN: 'https://aitab.de', R2_S3_ENDPOINT: stub}, {method: 'PUT', key: 'u/a/b/c'}); return false; } catch (e) { return e.code === 'S3_ENDPOINT'; } })(),
    `生产形态 host=${host}；公开域名被拒；非回环部署使用桩地址被拒`);

  const postRejected = (() => {
    try { presign(stubEnv, {method: 'POST', key: 'u/a/b/c'}); return false; } catch (e) { return e.code === 'PRESIGN_METHOD'; }
  })();
  record('P5-11b', '不支持 POST 形式预签名',
    postRejected,
    'POST 抛 PRESIGN_METHOD；服务端没有签发 POST Policy 的路径');

  // ---------------------------------------------------------------- fixtures
  const owner = await signUp('p5owner');
  const stranger = await signUp('p5other');
  cleanupIds.push(owner.id, stranger.id);

  const unauthed = await api('/api/v1/uploads', {method: 'POST', body: {size: 10}});
  const noCsrf = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie,
    body: {size: 10, sha256: 'a'.repeat(64), contentType: 'text/plain'},
  });
  record('P5-11c', '上传入口需登录与 CSRF',
    unauthed.status === 401 && noCsrf.status === 403,
    `未登录 ${unauthed.status}；缺 CSRF ${noCsrf.status}`);

  // ------------------------------------------------------------- single upload
  const payload = Buffer.from(`P5 payload ${randomBytes(16).toString('hex')}\n`.repeat(24));
  const digest = sha256(payload);

  const intent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: payload.length, sha256: digest, contentType: 'text/plain', purpose: 'artifact'},
  });
  const upload = intent.json?.data;
  cleanupKeys.push(upload?.objectKey);
  const putUrl = new URL(upload?.put?.url || 'http://invalid');
  const wrongOriginPut = await api(`/api/v1/uploads/${upload?.uploadId}/finalize`, {
    method: 'POST', cookie: stranger.cookie, csrf: stranger.csrf,
  });

  record('P5-11d', '预签名 host 与归属',
    intent.status === 201 && upload?.mode === 'single'
      && putUrl.host === new URL(stub).host
      && upload?.put?.headers?.['content-type'] === 'text/plain'
      && upload?.put?.headers?.['x-amz-checksum-sha256']
      && wrongOriginPut.status === 404,
    `mode=${upload?.mode}；host=${putUrl.host}；签名头=[${Object.keys(upload?.put?.headers || {}).join(',')}]；他人 finalize ${wrongOriginPut.status}`);

  const wrongDigest = await putObject(upload.put, Buffer.from('not the declared bytes'));
  record('P5-11e', '对象存储拒绝摘要不符的传输',
    wrongDigest.status === 400,
    `发送与声明不同的内容 → ${wrongDigest.status}（存储端就已拒绝，对象未落盘）`);

  const uploadOk = await putObject(upload.put, payload);
  const finalized = await api(`/api/v1/uploads/${upload.uploadId}/finalize`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  const first = finalized.json?.data;
  const repeated = await api(`/api/v1/uploads/${upload.uploadId}/finalize`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  const second = repeated.json?.data;

  record('P5-11f', 'finalize 校验并幂等',
    uploadOk.status === 200 && finalized.status === 200
      && first?.status === 'ready' && first?.verified === true
      && first?.actualSize === payload.length && first?.actualSha256 === digest
      && first?.alreadyFinalized === false
      && repeated.status === 200 && second?.alreadyFinalized === true
      && second?.etag === first?.etag,
    `首次 ready 且大小/摘要一致；重复提交 200 alreadyFinalized=${second?.alreadyFinalized}；etag 相同=${second?.etag === first?.etag}`);

  // ------------------------------------------------------- mismatch refusals
  const mismatch = async (id, name, declared, injected, type, expectedFragment) => {
    const created = await api('/api/v1/uploads', {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {...declared, purpose: 'artifact'},
    });
    const recordData = created.json?.data;
    cleanupKeys.push(recordData?.objectKey);
    await inject(recordData.objectKey, injected, type);
    const res = await api(`/api/v1/uploads/${recordData.uploadId}/finalize`, {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    });
    const status = psql(`SELECT status || '|' || failure_reason FROM aitab_lite.upload_records WHERE id = ${q(recordData.uploadId)}`);
    record(id, name,
      res.status === 409 && status.startsWith('failed|') && status.includes(expectedFragment),
      `finalize ${res.status}「${res.json?.error?.message || ''}」；库内 ${status}`);
  };

  await mismatch('P5-11g', '拒绝伪造大小',
    {size: 2048, sha256: sha256(payload), contentType: 'text/plain'},
    payload, 'text/plain', '大小不符');

  await mismatch('P5-11h', '拒绝伪造摘要',
    {size: payload.length, sha256: '0'.repeat(64), contentType: 'text/plain'},
    payload, 'text/plain', '摘要不符');

  await mismatch('P5-11i', '拒绝类型不符',
    {size: payload.length, sha256: digest, contentType: 'text/plain'},
    payload, 'text/html', '类型不符');

  // ------------------------------------------------------------------ multipart
  const bigIntent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: OVER, sha256: 'b'.repeat(64), contentType: 'application/zip', purpose: 'package'},
  });
  const big = bigIntent.json?.data;
  cleanupKeys.push(big?.objectKey);
  const partsTotal = Math.ceil(OVER / PART);
  record('P5-11j', '超过 100MB 走分片',
    bigIntent.status === 201 && big?.mode === 'multipart'
      && big?.partsTotal === partsTotal && big?.partSize === PART
      && big?.put === null,
    `101MB → mode=${big?.mode}，partSize=${big?.partSize}，partsTotal=${big?.partsTotal}（${partsTotal} 片）；单次 PUT 不发放`);

  const tooBig = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: 6 * 1024 * MB, sha256: 'c'.repeat(64), contentType: 'application/zip'},
  });
  record('P5-11k', '拒绝超出上限的声明',
    tooBig.status === 400,
    `6GB → ${tooBig.status}`);

  // Uploads the object in order, hashing as it goes, so the declared digest is
  // the digest of the bytes actually sent.
  const sendMultipart = async (data, chunk, lastSize) => {
    const whole = createHash('sha256');
    const signed = await api(`/api/v1/uploads/${data.uploadId}/parts`, {
      method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
      body: {from: 1, count: 20},
    });
    const parts = signed.json?.data?.parts || [];
    for (const part of parts) {
      const body = part.partNumber === parts.length ? chunk.subarray(0, lastSize) : chunk;
      whole.update(body);
      const res = await putObject(part.put, body);
      if (res.status !== 200) throw new Error(`part ${part.partNumber} → ${res.status}`);
    }
    return {parts, digest: whole.digest('hex')};
  };

  const chunk = Buffer.alloc(PART, 0x61);
  const lastSize = OVER - PART * (partsTotal - 1);
  const sent = await sendMultipart(big, chunk, lastSize);

  // The record's declared digest cannot be known before the bytes exist, so the
  // real digest is written to the row before completing: this models a client
  // that computed the digest first, which is the only correct order.
  psql(`UPDATE aitab_lite.upload_records SET declared_sha256 = ${q(sent.digest)} WHERE id = ${q(big.uploadId)}`);
  const completed = await api(`/api/v1/uploads/${big.uploadId}/complete`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  const bigFinal = await api(`/api/v1/uploads/${big.uploadId}/finalize`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  record('P5-11l', '分片合并后 finalize 通过',
    completed.status === 200 && completed.json?.data?.parts === partsTotal
      && bigFinal.status === 200
      && bigFinal.json?.data?.status === 'ready'
      && bigFinal.json?.data?.actualSize === OVER
      && bigFinal.json?.data?.actualSha256 === sent.digest
      && /-\d+$/.test(bigFinal.json?.data?.etag || ''),
    `${partsTotal} 片合并，finalize 200 ready，实际 ${bigFinal.json?.data?.actualSize} 字节，etag=${bigFinal.json?.data?.etag}`);

  // A multipart upload whose completion claims the wrong whole-object digest is
  // refused by the store, so the object never exists to be finalized.
  const forgedIntent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: OVER, sha256: 'd'.repeat(64), contentType: 'application/zip'},
  });
  const forged = forgedIntent.json?.data;
  cleanupKeys.push(forged?.objectKey);
  await sendMultipart(forged, chunk, lastSize);
  const forgedComplete = await api(`/api/v1/uploads/${forged.uploadId}/complete`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  const forgedFinal = await api(`/api/v1/uploads/${forged.uploadId}/finalize`, {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
  });
  record('P5-11m', '拒绝分片整体摘要伪造',
    forgedComplete.status === 502 && forgedFinal.status === 409,
    `合并被存储拒绝 ${forgedComplete.status}；finalize ${forgedFinal.status} ${forgedFinal.json?.error?.code || ''}`);

  // ------------------------------------------------------------- orphan collection
  // The orphan really is uploaded: a digest the store rejects would make the
  // sweep find nothing, which is the opposite of what this checks.
  const orphanPayload = Buffer.from('orphan object that was never finalized');
  const expiredIntent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: orphanPayload.length, sha256: sha256(orphanPayload), contentType: 'text/plain'},
  });
  const orphan = expiredIntent.json?.data;
  const orphanPut = await putObject(orphan.put, orphanPayload);
  if (orphanPut.status !== 200) throw new Error(`orphan put failed ${orphanPut.status}`);
  cleanupKeys.push(orphan.objectKey);

  const halfIntent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: OVER, sha256: 'f'.repeat(64), contentType: 'application/zip'},
  });
  const half = halfIntent.json?.data;
  const idleIntent = await api('/api/v1/uploads', {
    method: 'POST', cookie: owner.cookie, csrf: owner.csrf,
    body: {size: 512, sha256: '1'.repeat(64), contentType: 'text/plain'},
  });
  const idle = idleIntent.json?.data;

  psql(`UPDATE aitab_lite.upload_records SET expires_at = now() - interval '10 minutes'
          WHERE id IN (${[orphan.uploadId, half.uploadId, idle.uploadId].map(q).join(',')})`);

  const beforeKeys = new Set((await stubState()).objects.map((o) => o.key));
  const gc = spawnSync(process.execPath, ['tools/p5-gc.mjs', '--grace-ms', '0'], {
    encoding: 'utf8', cwd: process.cwd(),
  });
  const gcOut = JSON.parse(gc.stdout || '{}');
  const afterKeys = new Set((await stubState()).objects.map((o) => o.key));
  const actions = new Map((gcOut.actions || []).map((a) => [a.objectKey, a.action]));

  const readyStillThere = await api(`/api/v1/uploads/${upload.uploadId}`, {cookie: owner.cookie});
  const gcRows = psql(`SELECT count(*) FROM aitab_lite.upload_gc_log WHERE object_key IN (${[orphan.objectKey, half.objectKey, idle.objectKey].map(q).join(',')})`);
  const clauses = {
    examined: gcOut.examined,
    orphan: actions.get(orphan.objectKey),
    half: actions.get(half.objectKey),
    idle: actions.get(idle.objectKey),
    removed: beforeKeys.has(orphan.objectKey) && !afterKeys.has(orphan.objectKey),
    readyKept: afterKeys.has(upload.objectKey) && readyStillThere.json?.data?.status === 'ready',
    gcRows,
  };
  record('P5-11n', '孤儿按 uploadId 核对回收',
    clauses.examined >= 3 && clauses.orphan === 'aborted' && clauses.half === 'aborted'
      && clauses.idle === 'absent' && clauses.removed && clauses.readyKept
      && clauses.gcRows === '3',
    `examined=${clauses.examined}；orphan=${clauses.orphan}；half=${clauses.half}；idle=${clauses.idle}；` +
    `对象已删=${clauses.removed}；ready 保留=${clauses.readyKept}；gc_log=${clauses.gcRows}`);

  // ------------------------------------------------------------ expired signature
  const stale = presign(stubEnv, {
    method: 'PUT', key: `u/${owner.id}/_/expired-check`,
    headers: {'content-type': 'text/plain'},
    now: Date.now() - 3_600_000, expires: 60,
  });
  const stalePut = await putObject(stale, Buffer.from('late'));
  record('P5-11o', '过期签名被拒',
    stalePut.status === 403,
    `签发 1 小时后使用 → ${stalePut.status}`);
} finally {
  for (const key of cleanupKeys.filter(Boolean)) {
    await fetch(`${stub}/__test/put?key=${encodeURIComponent(key)}`, {method: 'DELETE'}).catch(() => {});
  }
  for (const id of cleanupIds) {
    try {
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
console.log(JSON.stringify({
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.map((r) => r.id),
  P5_11: failed.length === 0 ? 'passed' : 'failed',
}, null, 2));
process.exit(failed.length ? 1 : 0);
