// Upload intent, finalize and orphan collection.
//
// The browser never names an object key and never supplies a signature. It says
// what it intends to upload (size, type, hash), receives short-lived PUT URLs for
// a key this module generated, and calls finalize afterwards. Finalize asks the
// object store what actually arrived and compares that with the record; the
// client's claim is never the evidence.
//
// Nothing here trusts a second finalize: the transition to `verifying` is a
// conditional UPDATE, so concurrent callers cannot both run the verification, and
// a repeat call on a `ready` record answers with that record instead of failing.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {
  presign, signRequest, assertObjectKey, UPLOAD_TTL_SECONDS,
} from '../storage/sigv4.mjs';

// A single PUT carries this much; anything larger is split. Both numbers are from
// STORAGE.md 4.1 and are part of the contract, not tuning knobs.
export const SINGLE_PUT_MAX = 100 * 1024 * 1024;
export const PART_SIZE = 8 * 1024 * 1024;
export const MAX_OBJECT = 5 * 1024 * 1024 * 1024;
export const MAX_PARTS = 10000;

// Types an uploader may declare. HTML and SVG are absent: both execute script if
// a later step ever serves them back under the storage origin. Fonts and WebAssembly
// are present because a reader and a player ship them as assets; neither is
// interpreted by the platform, only stored and streamed back.
const ALLOWED_TYPES = new Set([
  'application/epub+zip',
  'application/json',
  'application/octet-stream',
  'application/pdf',
  'application/wasm',
  'application/zip',
  'font/otf',
  'font/ttf',
  'font/woff',
  'font/woff2',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/css',
  'text/plain',
  'video/mp4',
]);

const PURPOSES = new Set(['artifact', 'asset', 'export', 'package']);

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const badInput = (message = '上传参数不正确') => reject(400, message, 'UPLOAD_INPUT');
const notFound = () => reject(404, '上传记录不存在', 'UPLOAD_NOT_FOUND');

const hexToBase64 = (hex) => Buffer.from(hex, 'hex').toString('base64');
const base64ToHex = (value) => Buffer.from(String(value), 'base64').toString('hex');

export function normaliseType(value) {
  if (typeof value !== 'string') throw badInput('缺少文件类型');
  const type = value.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_TYPES.has(type)) throw badInput('文件类型不受支持');
  return type;
}

// Size and hash are the whole basis of the later check, so both are validated
// before a record exists.
function readIntent(input = {}) {
  const size = Number(input.size);
  if (!Number.isSafeInteger(size) || size < 1 || size > MAX_OBJECT) {
    throw badInput('文件大小超出范围');
  }
  const sha256 = String(input.sha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw badInput('摘要格式不正确');
  const contentType = normaliseType(input.contentType);
  const purpose = String(input.purpose || 'artifact');
  if (!PURPOSES.has(purpose)) throw badInput('上传用途不正确');
  const appId = String(input.appId || '');
  if (appId && !/^[a-z][a-z0-9.-]{2,95}$/.test(appId)) throw badInput('应用标识不正确');
  return {size, sha256, contentType, purpose, appId};
}

// Keys are built from server-side identifiers only. The prefix groups by owner so
// a lifecycle rule can act per account, but the prefix is not the access control:
// every read still resolves a record.
function objectKey({ownerId, appId, uploadId}) {
  return assertObjectKey(`u/${ownerId}/${appId || '_'}/${uploadId}`);
}

function partsFor(size) {
  return Math.ceil(size / PART_SIZE);
}

async function s3(env, {method, key, query = {}, headers = {}, body}) {
  const signed = signRequest(env, {method, key, query, headers});
  const response = await fetch(signed.url, {
    method: signed.method,
    headers: signed.headers,
    body,
  }).catch(() => {
    throw reject(503, '对象存储不可达', 'S3_UNREACHABLE');
  });
  return response;
}

// HeadObject is the only thing finalize believes.
export async function headObject(env, key) {
  const response = await s3(env, {method: 'HEAD', key});
  if (response.status === 404) return null;
  if (response.status !== 200) {
    throw reject(503, '对象存储校验失败', 'S3_HEAD');
  }
  const checksum = response.headers.get('x-amz-checksum-sha256');
  const length = Number(response.headers.get('content-length'));
  return {
    size: Number.isSafeInteger(length) ? length : null,
    contentType: (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(),
    etag: (response.headers.get('etag') || '').replace(/"/g, ''),
    sha256: checksum ? base64ToHex(checksum) : '',
  };
}

export async function createUpload(env, {actorId, input = {}, requestId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  const intent = readIntent(input);
  const id = randomUUID();
  const key = objectKey({ownerId: actorId, appId: intent.appId, uploadId: id});
  const multipart = intent.size > SINGLE_PUT_MAX;
  const partsTotal = multipart ? partsFor(intent.size) : 1;
  if (partsTotal > MAX_PARTS) throw badInput('分片数量超出上限');

  const expiresAt = new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000);
  let multipartUploadId = null;

  if (multipart) {
    const response = await s3(env, {
      method: 'POST',
      key,
      query: {uploads: ''},
      headers: {'content-type': intent.contentType},
    });
    const text = await response.text();
    const match = /<UploadId>([^<]+)<\/UploadId>/.exec(text);
    if (response.status !== 200 || !match) {
      throw reject(503, '分片上传初始化失败', 'S3_MULTIPART');
    }
    multipartUploadId = match[1];
  }

  const put = multipart ? null : presign(env, {
    method: 'PUT',
    key,
    headers: {
      'content-type': intent.contentType,
      'x-amz-checksum-sha256': hexToBase64(intent.sha256),
    },
    expires: UPLOAD_TTL_SECONDS,
  });

  await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    await transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      await tx.query(
        `INSERT INTO aitab_lite.upload_records
           (id, owner_id, app_id, purpose, object_key, content_type, declared_size,
            declared_sha256, mode, multipart_upload_id, parts_total, status, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'registered',$12)`,
        [id, actorId, intent.appId, intent.purpose, key, intent.contentType,
          intent.size, intent.sha256, multipart ? 'multipart' : 'single',
          multipartUploadId, partsTotal, expiresAt],
      );
    });
  });

  return {
    uploadId: id,
    objectKey: key,
    mode: multipart ? 'multipart' : 'single',
    contentType: intent.contentType,
    size: intent.size,
    sha256: intent.sha256,
    partsTotal,
    partSize: multipart ? PART_SIZE : null,
    multipartUploadId,
    expiresAt: expiresAt.toISOString(),
    put,
    requestId,
  };
}

async function loadRecord(client, {actorId, uploadId}) {
  const {rows} = await client.query(
    `SELECT * FROM aitab_lite.upload_records WHERE id = $1 AND owner_id = $2`,
    [uploadId, actorId],
  );
  if (!rows.length) throw notFound();
  return rows[0];
}

function view(row) {
  return {
    uploadId: row.id,
    objectKey: row.object_key,
    status: row.status,
    mode: row.mode,
    contentType: row.content_type,
    size: Number(row.declared_size),
    sha256: row.declared_sha256,
    actualSize: row.actual_size === null ? null : Number(row.actual_size),
    actualContentType: row.actual_content_type,
    actualSha256: row.actual_sha256,
    etag: row.actual_etag,
    partsTotal: row.parts_total,
    expiresAt: new Date(row.expires_at).toISOString(),
    finalizedAt: row.finalized_at ? new Date(row.finalized_at).toISOString() : null,
    failureReason: row.failure_reason,
  };
}

// Signs the requested slice of parts. A caller cannot skip ahead: the slice is
// bounded and every part number is checked against the record's part count.
export async function presignParts(env, {actorId, uploadId, from = 1, count = 20}) {
  const start = Number(from);
  const take = Number(count);
  if (!Number.isInteger(start) || start < 1) throw badInput('分片起始值不正确');
  if (!Number.isInteger(take) || take < 1 || take > 100) throw badInput('分片数量不正确');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const row = await loadRecord(client, {actorId, uploadId});
    if (row.mode !== 'multipart') throw badInput('该上传不是分片模式');
    if (row.status !== 'registered' && row.status !== 'uploading') {
      throw reject(409, '上传记录已结束', 'UPLOAD_CLOSED');
    }
    const end = Math.min(start + take - 1, row.parts_total);
    if (start > row.parts_total) throw badInput('分片序号超出范围');

    const parts = [];
    for (let number = start; number <= end; number += 1) {
      const last = number === row.parts_total;
      const size = last
        ? Number(row.declared_size) - PART_SIZE * (row.parts_total - 1)
        : PART_SIZE;
      // Only `host` is signed for a part: the runtime sets the length header
      // itself and a value signed here would be rejected when it differs.
      const signed = presign(env, {
        method: 'PUT',
        key: row.object_key,
        query: {partNumber: String(number), uploadId: row.multipart_upload_id},
        expires: UPLOAD_TTL_SECONDS,
      });
      parts.push({partNumber: number, size, put: signed});
    }

    await client.query(
      `UPDATE aitab_lite.upload_records SET status = 'uploading', updated_at = now()
        WHERE id = $1 AND status = 'registered'`,
      [uploadId],
    );
    for (const part of parts) {
      await client.query(
        `INSERT INTO aitab_lite.upload_parts (upload_id, part_number, declared_size)
         VALUES ($1,$2,$3) ON CONFLICT (upload_id, part_number) DO NOTHING`,
        [uploadId, part.partNumber, part.size],
      );
    }
    return {uploadId, mode: 'multipart', parts, partsTotal: row.parts_total};
  });
}

// Closes a multipart upload. The part list is read back from the store rather
// than taken from the caller, so the completed object is the one that was signed.
export async function completeMultipart(env, {actorId, uploadId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const row = await loadRecord(client, {actorId, uploadId});
    if (row.mode !== 'multipart') throw badInput('该上传不是分片模式');
    if (row.status === 'ready') return {...view(row), alreadyFinalized: true};
    if (row.status !== 'uploading' && row.status !== 'registered') {
      throw reject(409, '上传记录已结束', 'UPLOAD_CLOSED');
    }

    const listed = await s3(env, {
      method: 'GET',
      key: row.object_key,
      query: {uploadId: row.multipart_upload_id},
    });
    const listing = listed.status === 200 ? await listed.text() : '';
    if (listed.status !== 200) throw reject(503, '分片状态不可读', 'S3_LIST_PARTS');

    const etags = [...listing.matchAll(/<PartNumber>(\d+)<\/PartNumber>[\s\S]*?<ETag>&quot;([^&]+)&quot;<\/ETag>/g)]
      .map((m) => ({number: Number(m[1]), etag: m[2]}))
      .sort((a, b) => a.number - b.number);
    if (etags.length !== row.parts_total) {
      throw reject(409, `分片不完整：${etags.length}/${row.parts_total}`, 'UPLOAD_PARTS_INCOMPLETE');
    }

    const body = `<CompleteMultipartUpload>${etags.map((p) =>
      `<Part><PartNumber>${p.number}</PartNumber><ETag>"${p.etag}"</ETag></Part>`).join('')}</CompleteMultipartUpload>`;
    const completed = await s3(env, {
      method: 'POST',
      key: row.object_key,
      query: {uploadId: row.multipart_upload_id},
      headers: {
        'content-type': 'application/xml',
        'x-amz-checksum-sha256': hexToBase64(row.declared_sha256),
      },
      body,
    });
    if (completed.status !== 200) {
      const detail = (await completed.text()).slice(0, 200);
      throw reject(502, `分片合并失败：${detail}`, 'S3_COMPLETE');
    }

    await client.query(
      `UPDATE aitab_lite.upload_parts p SET etag = v.etag, uploaded_at = now()
         FROM (SELECT unnest($2::int[]) AS number, unnest($3::text[]) AS etag) v
        WHERE p.upload_id = $1 AND p.part_number = v.number`,
      [uploadId, etags.map((p) => p.number), etags.map((p) => p.etag)],
    );
    return {...view(row), parts: etags.length};
  });
}

// The verification itself. `status = 'verifying'` is taken by a conditional
// UPDATE: a concurrent second caller sees zero rows and falls through to the
// `ready` branch instead of running a second HeadObject.
export async function finalizeUpload(env, {actorId, uploadId}) {
  if (typeof uploadId !== 'string' || !uploadId) throw badInput('缺少上传标识');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const row = await loadRecord(client, {actorId, uploadId});
    if (row.status === 'ready') {
      return {...view(row), alreadyFinalized: true, verified: true};
    }
    if (['failed', 'expired', 'deleted', 'gc_candidate'].includes(row.status)) {
      throw reject(409, '上传记录已结束', 'UPLOAD_CLOSED');
    }
    if (row.mode === 'multipart' && row.multipart_upload_id && row.status !== 'verifying') {
      // A multipart upload must be completed before its object exists.
      const completed = await client.query(
        `SELECT 1 FROM aitab_lite.upload_parts WHERE upload_id = $1 AND etag IS NOT NULL`,
        [uploadId],
      );
      if (!completed.rows.length) {
        throw reject(409, '分片尚未合并', 'UPLOAD_NOT_COMPLETED');
      }
    }

    const claimed = await client.query(
      `UPDATE aitab_lite.upload_records SET status = 'verifying', updated_at = now()
        WHERE id = $1 AND owner_id = $2 AND status IN ('registered','uploading')
        RETURNING *`,
      [uploadId, actorId],
    );
    if (!claimed.rows.length) {
      const again = await loadRecord(client, {actorId, uploadId});
      if (again.status === 'ready') return {...view(again), alreadyFinalized: true, verified: true};
      throw reject(409, '校验正在进行', 'FINALIZE_IN_PROGRESS');
    }

    const record = claimed.rows[0];
    const actual = await headObject(env, record.object_key);
    // Marks the record failed and throws: a refusal must reach the caller as a
    // 409, never as a successful body that happens to describe a failure.
    const fail = async (reason) => {
      await client.query(
        `UPDATE aitab_lite.upload_records
            SET status = 'failed', failure_reason = $2, updated_at = now()
          WHERE id = $1 AND status = 'verifying'`,
        [uploadId, reason],
      );
      throw reject(409, reason, 'UPLOAD_MISMATCH');
    };

    if (!actual) return await fail('对象不存在');
    if (actual.size !== Number(record.declared_size)) {
      return await fail(`大小不符：声明 ${record.declared_size}，实际 ${actual.size}`);
    }
    if (actual.contentType !== record.content_type) {
      return await fail(`类型不符：声明 ${record.content_type}，实际 ${actual.contentType}`);
    }
    if (!actual.sha256) return await fail('对象未携带摘要');
    if (actual.sha256 !== record.declared_sha256) {
      return await fail('摘要不符');
    }

    const {rows} = await client.query(
      `UPDATE aitab_lite.upload_records
          SET status = 'ready', actual_size = $2, actual_content_type = $3,
              actual_sha256 = $4, actual_etag = $5, finalized_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'verifying'
        RETURNING *`,
      [uploadId, actual.size, actual.contentType, actual.sha256, actual.etag],
    );
    if (!rows.length) throw reject(409, '校验状态已变化', 'FINALIZE_RACE');
    return {...view(rows[0]), alreadyFinalized: false, verified: true};
  });
}

export async function getUpload(env, {actorId, uploadId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return view(await loadRecord(client, {actorId, uploadId}));
  });
}

// Orphan collection. Every candidate comes from a record, never from a prefix
// listing, so a sweep cannot reach an object that no upload created. A record is
// only collected after its expiry plus a grace window, and a `ready` record is
// never a candidate.
export async function gcSweep(env, {graceMs = 60_000, limit = 50, dryRun = false} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows: candidates} = await client.query(
      `SELECT id, object_key, mode, multipart_upload_id, status, expires_at
         FROM aitab_lite.upload_records
        WHERE status IN ('registered','uploading')
          AND expires_at < now() - ($1::bigint * interval '1 millisecond')
        ORDER BY expires_at
        LIMIT $2`,
      [Math.max(Number(graceMs) || 0, 0), bounded],
    );

    const actions = [];
    for (const row of candidates) {
      let action = 'kept';
      let detail = '';
      if (dryRun) {
        detail = 'dry run';
      } else if (row.mode === 'multipart' && row.multipart_upload_id) {
        const aborted = await s3(env, {
          method: 'DELETE',
          key: row.object_key,
          query: {uploadId: row.multipart_upload_id},
        }).catch(() => null);
        action = aborted && (aborted.status === 204 || aborted.status === 200) ? 'aborted' : 'failed';
        detail = aborted ? `status ${aborted.status}` : '对象存储不可达';
        if (action === 'failed') action = 'kept';
      } else {
        const actual = await headObject(env, row.object_key).catch(() => undefined);
        if (actual === null) {
          action = 'absent';
          detail = '对象从未写入';
        } else if (actual) {
          // A single PUT that landed but was never finalized still belongs to
          // this record, so it is removed by key, not by prefix.
          const removed = await s3(env, {method: 'DELETE', key: row.object_key}).catch(() => null);
          action = removed && (removed.status === 204 || removed.status === 200) ? 'aborted' : 'kept';
          detail = removed ? `status ${removed.status}` : '对象存储不可达';
        }
      }

      if (action !== 'kept' && !dryRun) {
        await client.query(
          `UPDATE aitab_lite.upload_records SET status = 'expired', updated_at = now()
            WHERE id = $1 AND status IN ('registered','uploading')`,
          [row.id],
        );
      }
      await client.query(
        `INSERT INTO aitab_lite.upload_gc_log (id, upload_id, object_key, action, detail)
         VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), row.id, row.object_key, action, detail],
      );
      actions.push({uploadId: row.id, objectKey: row.object_key, action, detail});
    }

    return {examined: candidates.length, actions};
  });
}
