// File service: a confirmed object becomes a file that records may reference.
//
// Three invariants hold this module together.
//
//   1. One live row per object. A unique partial index on (provider, object_key)
//      makes a repeated registration resolve to the row that already exists
//      instead of creating a second owner of the same bytes.
//
//   2. A file is collected only when a locked read reports zero live references.
//      Both `addReference` and `removeReference` take `SELECT ... FOR UPDATE` on
//      the same files row, so "count is zero" and "mark for collection" cannot
//      interleave with a reference being added.
//
//   3. Collection never deletes inline. `removeReference` stamps `gc_candidate`
//      with a lease; the sweep re-locks the row, recounts, and only then deletes.
//      A reference that lost the race is refused explicitly rather than silently
//      dropped, so a caller always learns which way it went.
//
// `project_id` is a namespace inside one account, never a grant. Two projects of
// the same owner may share one object; no other account may read it.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';
import {signRequest} from '../storage/sigv4.mjs';

const GC_LEASE_MS = 5 * 60 * 1000;
const SWEEP_LIMIT_MAX = 200;

const REFERENCE_PURPOSES = new Set([
  'cover', 'asset', 'book', 'export', 'package', 'avatar', 'attachment',
]);

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const notFound = () => reject(404, '文件不存在', 'FILE_NOT_FOUND');
const badInput = (message = '请求参数不正确') => reject(400, message, 'FILE_INPUT');

// Extension for a Content-Disposition filename. Only a short list, because the
// name is cosmetic: the type is carried by Content-Type and the object is served
// with nosniff.
const EXTENSIONS = {
  'application/epub+zip': '.epub',
  'application/json': '.json',
  'application/pdf': '.pdf',
  'application/wasm': '.wasm',
  'application/zip': '.zip',
  'font/otf': '.otf',
  'font/ttf': '.ttf',
  'font/woff': '.woff',
  'font/woff2': '.woff2',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'text/css': '.css',
  'text/plain': '.txt',
  'video/mp4': '.mp4',
};

function extensionFor(contentType) {
  return EXTENSIONS[contentType] || '.bin';
}

function readScope(value, max = 96) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > max) throw badInput('范围参数不正确');
  if (!/^[A-Za-z0-9._-]+$/.test(value)) throw badInput('范围参数不正确');
  return value;
}

function readPurpose(value) {
  const purpose = String(value || 'asset');
  if (!REFERENCE_PURPOSES.has(purpose)) throw badInput('引用用途不正确');
  return purpose;
}

function view(row, liveReferences) {
  return {
    fileId: row.id,
    ownerId: row.owner_id,
    appId: row.app_id,
    projectId: row.project_id,
    provider: row.provider,
    contentType: row.content_type,
    size: Number(row.size),
    sha256: row.sha256,
    etag: row.etag,
    status: row.status,
    liveReferences: liveReferences === undefined ? null : Number(liveReferences),
    createdAt: new Date(row.created_at).toISOString(),
    ...(row.gc_lease_until ? {gcLeaseUntil: new Date(row.gc_lease_until).toISOString()} : {}),
  };
}

const FILE_COLUMNS = `id, owner_id, app_id, project_id, provider, object_key,
  content_type, size, sha256, etag, status, gc_lease_until, created_at`;

// Turns a finalized upload into a file. The upload must already be `ready`: this
// step trusts the verification P5 performed and does not repeat it, but it does
// refuse an upload the caller never finalized.
export async function registerFile(env, {actorId, input = {}, requestId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  const uploadId = String(input.uploadId || '');
  if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw badInput('缺少上传标识');
  const appId = readScope(input.appId);
  const projectId = readScope(input.projectId);

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows: uploads} = await client.query(
      `SELECT id, owner_id, app_id, object_key, content_type, declared_size,
              declared_sha256, actual_size, actual_content_type, actual_sha256,
              actual_etag, status
         FROM aitab_lite.upload_records WHERE id = $1 AND owner_id = $2`,
      [uploadId, actorId],
    );
    if (!uploads.length) throw reject(404, '上传记录不存在', 'UPLOAD_NOT_FOUND');
    const upload = uploads[0];
    if (upload.status !== 'ready') {
      throw reject(409, `上传尚未确认：${upload.status}`, 'UPLOAD_NOT_READY');
    }

    // Re-registering the same upload returns the existing file rather than
    // failing: a client retry after a dropped response must be harmless.
    const {rows: existing} = await client.query(
      `SELECT ${FILE_COLUMNS} FROM aitab_lite.files
        WHERE provider = 'r2' AND object_key = $1 AND status <> 'deleted'`,
      [upload.object_key],
    );
    if (existing.length) {
      return {...view(existing[0]), alreadyRegistered: true, requestId};
    }

    const id = randomUUID();
    const size = Number(upload.actual_size ?? upload.declared_size);
    const contentType = upload.actual_content_type || upload.content_type;
    const sha256 = upload.actual_sha256 || upload.declared_sha256;

    const {rows} = await client.query(
      `INSERT INTO aitab_lite.files
         (id, upload_id, owner_id, app_id, project_id, provider, object_key,
          content_type, size, sha256, etag, status)
       VALUES ($1,$2,$3,$4,$5,'r2',$6,$7,$8,$9,$10,'ready')
       ON CONFLICT (provider, object_key) WHERE status <> 'deleted' DO NOTHING
       RETURNING ${FILE_COLUMNS}`,
      [id, uploadId, actorId, appId || upload.app_id || '', projectId,
        upload.object_key, contentType, size, sha256, upload.actual_etag || ''],
    );
    // The insert lost to a concurrent registration of the same object; answer
    // with the row that won.
    if (!rows.length) {
      const {rows: raced} = await client.query(
        `SELECT ${FILE_COLUMNS} FROM aitab_lite.files
          WHERE provider = 'r2' AND object_key = $1 AND status <> 'deleted'`,
        [upload.object_key],
      );
      return {...view(raced[0]), alreadyRegistered: true, requestId};
    }
    return {...view(rows[0], 0), alreadyRegistered: false, requestId};
  });
}

export async function listFiles(env, {actorId, appId, projectId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  const app = readScope(appId);
  const project = readScope(projectId);
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT ${FILE_COLUMNS.split(',').map((c) => `f.${c.trim()}`).join(', ')},
              (SELECT count(*) FROM aitab_lite.file_references r
                WHERE r.file_id = f.id AND r.removed_at IS NULL) AS live_references
         FROM aitab_lite.files f
        WHERE f.owner_id = $1 AND f.status <> 'deleted'
          AND ($2 = '' OR f.app_id = $2) AND ($3 = '' OR f.project_id = $3)
        ORDER BY f.created_at DESC
        LIMIT 200`,
      [actorId, app, project],
    );
    return {items: rows.map((row) => view(row, row.live_references))};
  });
}

export async function getFile(env, {actorId, fileId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT f.${FILE_COLUMNS.split(',').map((c) => c.trim()).join(', f.')},
              (SELECT count(*) FROM aitab_lite.file_references r
                WHERE r.file_id = f.id AND r.removed_at IS NULL) AS live_references
         FROM aitab_lite.files f WHERE f.id = $1 AND f.owner_id = $2`,
      [fileId, actorId],
    );
    if (!rows.length) throw notFound();
    return view(rows[0], rows[0].live_references);
  });
}

export async function listReferences(env, {actorId, fileId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows: files} = await client.query(
      'SELECT id FROM aitab_lite.files WHERE id = $1 AND owner_id = $2',
      [fileId, actorId],
    );
    if (!files.length) throw notFound();
    const {rows} = await client.query(
      `SELECT id, app_id, project_id, purpose, removed_at, created_at
         FROM aitab_lite.file_references WHERE file_id = $1
        ORDER BY created_at DESC`,
      [fileId],
    );
    return {
      items: rows.map((row) => ({
        referenceId: row.id,
        appId: row.app_id,
        projectId: row.project_id,
        purpose: row.purpose,
        removedAt: row.removed_at ? new Date(row.removed_at).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  });
}

// Adds a reference under the files-row lock. A file that has already been marked
// for collection refuses the reference: the object may be deleted at the end of
// its lease, so accepting it would create a reference to nothing.
export async function addReference(env, {actorId, fileId, input = {}}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');
  const appId = readScope(input.appId);
  const projectId = readScope(input.projectId);
  const purpose = readPurpose(input.purpose);

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);
      const {rows: locked} = await tx.query(
        `SELECT id, status FROM aitab_lite.files
          WHERE id = $1 AND owner_id = $2 FOR UPDATE`,
        [fileId, actorId],
      );
      if (!locked.length) throw notFound();
      if (locked[0].status !== 'ready') {
        throw reject(409, `文件当前不可引用：${locked[0].status}`, 'FILE_NOT_REFERENCEABLE');
      }

      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.file_references
           (id, file_id, owner_id, app_id, project_id, purpose)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (file_id, owner_id, app_id, project_id, purpose)
           WHERE removed_at IS NULL
         DO NOTHING
         RETURNING id, app_id, project_id, purpose, created_at`,
        [randomUUID(), fileId, actorId, appId, projectId, purpose],
      );

      const {rows: live} = await tx.query(
        `SELECT count(*) AS n FROM aitab_lite.file_references
          WHERE file_id = $1 AND removed_at IS NULL`,
        [fileId],
      );

      if (!inserted.length) {
        const {rows: current} = await tx.query(
          `SELECT id, app_id, project_id, purpose, created_at
             FROM aitab_lite.file_references
            WHERE file_id = $1 AND owner_id = $2 AND app_id = $3 AND project_id = $4
              AND purpose = $5 AND removed_at IS NULL`,
          [fileId, actorId, appId, projectId, purpose],
        );
        return {
          referenceId: current[0].id,
          fileId,
          appId: current[0].app_id,
          projectId: current[0].project_id,
          purpose: current[0].purpose,
          created: false,
          liveReferences: Number(live[0].n),
        };
      }

      return {
        referenceId: inserted[0].id,
        fileId,
        appId: inserted[0].app_id,
        projectId: inserted[0].project_id,
        purpose: inserted[0].purpose,
        created: true,
        liveReferences: Number(live[0].n),
      };
    });
  });
}

// Removes one reference and, in the same transaction and under the same lock,
// decides whether the file has anything left. Zero live references only marks a
// candidate: the object outlives this call by at least the lease.
export async function removeReference(env, {actorId, referenceId}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', actorId);

      const {rows: found} = await tx.query(
        `SELECT id, file_id FROM aitab_lite.file_references
          WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL`,
        [referenceId, actorId],
      );
      if (!found.length) throw reject(404, '引用不存在', 'REFERENCE_NOT_FOUND');
      const fileId = found[0].file_id;

      // Lock the file row first, in the same order `addReference` takes it, so
      // the two paths cannot deadlock and cannot both decide.
      const {rows: locked} = await tx.query(
        'SELECT id, status FROM aitab_lite.files WHERE id = $1 FOR UPDATE',
        [fileId],
      );
      if (!locked.length) throw notFound();

      await tx.query(
        `UPDATE aitab_lite.file_references SET removed_at = now()
          WHERE id = $1 AND removed_at IS NULL`,
        [referenceId],
      );

      const {rows: live} = await tx.query(
        `SELECT count(*) AS n FROM aitab_lite.file_references
          WHERE file_id = $1 AND removed_at IS NULL`,
        [fileId],
      );
      const liveCount = Number(live[0].n);

      let status = locked[0].status;
      if (liveCount === 0 && status === 'ready') {
        const lease = new Date(Date.now() + GC_LEASE_MS);
        await tx.query(
          `UPDATE aitab_lite.files
              SET status = 'gc_candidate', gc_lease_until = $2, updated_at = now()
            WHERE id = $1 AND status = 'ready'`,
          [fileId, lease],
        );
        status = 'gc_candidate';
      }

      return {referenceId, fileId, removed: true, liveReferences: liveCount, fileStatus: status};
    });
  });
}

// Serves the object through this Worker rather than handing out a presigned URL.
// A presigned URL cannot be range-limited, leaks the object key, and outlives the
// session that asked for it. The upstream body is passed through untouched, so
// backpressure is the runtime's own.
export async function openFile(env, {actorId, fileId, range, download = false}) {
  if (typeof actorId !== 'string' || !actorId) throw reject(401, '未登录');

  const file = await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT ${FILE_COLUMNS} FROM aitab_lite.files WHERE id = $1`,
      [fileId],
    );
    // A file belonging to somebody else answers exactly like one that does not
    // exist: a distinguishable 403 would confirm an object key to a prober.
    if (!rows.length || rows[0].owner_id !== actorId) throw notFound();
    if (rows[0].status !== 'ready') {
      throw reject(410, '文件已回收', 'FILE_RECLAIMED');
    }
    return rows[0];
  });

  const headers = {};
  if (range) headers.range = range;
  const signed = signRequest(env, {method: 'GET', key: file.object_key, headers});

  const upstream = await fetch(signed.url, {method: 'GET', headers: signed.headers})
    .catch(() => {
      throw reject(503, '文件读取失败', 'S3_READ');
    });

  if (upstream.status === 404) {
    // The row says ready but the object is missing. Report the storage fault, not
    // a 404 for the caller's own file, and leave the row for reconciliation.
    throw reject(503, '文件内容缺失', 'OBJECT_MISSING');
  }
  // A range past the end is a legitimate answer, not a storage failure: the
  // client learns the real size from Content-Range and seeks again.
  if (upstream.status === 416) {
    return {
      status: 416,
      headers: new Headers({
        'Content-Range': upstream.headers.get('content-range') || `bytes */${file.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      }),
      body: null,
      file,
    };
  }
  if (upstream.status !== 200 && upstream.status !== 206) {
    throw reject(503, '文件读取失败', 'S3_READ');
  }

  const out = new Headers({
    'Content-Type': file.content_type,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ETag: `"${file.etag || ''}"`,
  });
  const name = `${file.id}${extensionFor(file.content_type)}`;
  out.set('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${name}"`);
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) out.set('Content-Range', contentRange);
  out.set('Content-Length', upstream.headers.get('content-length') || String(file.size));

  return {status: upstream.status, headers: out, body: upstream.body, file};
}

// Deletes one file's object. Takes the row lock and recounts before deleting: the
// count that qualified the row for collection is not trusted across the lease.
export async function reclaimFile(env, {fileId, dryRun = false}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows: locked} = await client.query(
      `SELECT ${FILE_COLUMNS} FROM aitab_lite.files WHERE id = $1 FOR UPDATE`,
      [fileId],
    );
    if (!locked.length) throw notFound();
    const file = locked[0];

    if (file.status === 'deleted') {
      return {fileId, action: 'kept', detail: '已删除', liveReferences: 0};
    }

    const {rows: live} = await client.query(
      `SELECT count(*) AS n FROM aitab_lite.file_references
        WHERE file_id = $1 AND removed_at IS NULL`,
      [fileId],
    );
    const liveCount = Number(live[0].n);

    if (liveCount > 0) {
      // A reference appeared after the candidate mark. Put the file back rather
      // than deleting bytes something still points at.
      if (file.status === 'gc_candidate' && !dryRun) {
        await client.query(
          `UPDATE aitab_lite.files SET status = 'ready', gc_lease_until = NULL, updated_at = now()
            WHERE id = $1 AND status = 'gc_candidate'`,
          [fileId],
        );
      }
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'restored',$4,'回收前发现仍然被引用')`,
        [randomUUID(), fileId, file.object_key, liveCount],
      );
      return {fileId, action: 'restored', detail: '仍然被引用', liveReferences: liveCount};
    }

    if (dryRun) {
      return {fileId, action: 'kept', detail: 'dry run', liveReferences: 0};
    }

    if (file.provider !== 'r2') {
      // Historical ImgBed rows are never deleted from here: the object lives
      // upstream and removal is a reference operation, not an object operation.
      await client.query(
        `UPDATE aitab_lite.files SET status = 'deleted', updated_at = now()
          WHERE id = $1 AND status <> 'deleted'`,
        [fileId],
      );
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'deleted',0,'历史 provider，仅解除记录')`,
        [randomUUID(), fileId, file.object_key],
      );
      return {fileId, action: 'deleted', detail: '历史 provider 仅解记录', liveReferences: 0};
    }

    const signed = signRequest(env, {method: 'DELETE', key: file.object_key});
    const removed = await fetch(signed.url, {method: 'DELETE', headers: signed.headers})
      .catch(() => null);
    const ok = removed && (removed.status === 204 || removed.status === 200);

    if (!ok && removed && removed.status !== 404) {
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'failed',0,$4)`,
        [randomUUID(), fileId, file.object_key, `status ${removed.status}`],
      );
      throw reject(502, '文件回收未完成', 'FILE_GC_FAILED');
    }

    await client.query(
      `UPDATE aitab_lite.files SET status = 'deleted', gc_lease_until = NULL, updated_at = now()
        WHERE id = $1`,
      [fileId],
    );
    await client.query(
      `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
       VALUES ($1,$2,$3,$4,0,$5)`,
      [randomUUID(), fileId, file.object_key, ok ? 'deleted' : 'absent', ok ? '对象已删除' : '对象本就不存在'],
    );
    return {fileId, action: ok ? 'deleted' : 'absent', detail: ok ? '对象已删除' : '对象本就不存在', liveReferences: 0};
  });
}

// Sweeps expired candidates. Each row is re-locked and recounted by `reclaimFile`,
// so a reference added between selection and deletion still wins.
export async function sweepFiles(env, {limit = 50, dryRun = false} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), SWEEP_LIMIT_MAX);
  const candidates = await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id FROM aitab_lite.files
        WHERE status = 'gc_candidate'
          AND (gc_lease_until IS NULL OR gc_lease_until < now())
        ORDER BY updated_at
        LIMIT $1`,
      [bounded],
    );
    return rows.map((row) => row.id);
  });

  const actions = [];
  for (const fileId of candidates) {
    try {
      actions.push(await reclaimFile(env, {fileId, dryRun}));
    } catch (error) {
      actions.push({fileId, action: 'failed', detail: error.code || error.message, liveReferences: 0});
    }
  }
  return {examined: candidates.length, actions};
}

// Compares a file row against the object store. A ready row with no object is
// `broken`, not deleted: the metadata is the only remaining copy of what the file
// was, and throwing it away would erase the evidence needed to restore it.
export async function reconcileFile(env, {fileId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT ${FILE_COLUMNS} FROM aitab_lite.files WHERE id = $1`,
      [fileId],
    );
    if (!rows.length) throw notFound();
    const file = rows[0];

    const signed = signRequest(env, {method: 'HEAD', key: file.object_key});
    const head = await fetch(signed.url, {method: 'HEAD', headers: signed.headers})
      .catch(() => null);

    if (!head) {
      return {fileId, action: 'kept', detail: '对象存储不可达', status: file.status};
    }

    const present = head.status === 200;
    const actualSize = present ? Number(head.headers.get('content-length')) : null;

    // Order matters: an object that came back with the wrong length is still
    // wrong. Only a byte-count match may turn `broken` back into `ready`.
    if (!present) {
      if (file.status !== 'ready') {
        return {fileId, action: 'kept', detail: '对象缺失，记录已非 ready', status: file.status};
      }
      await client.query(
        `UPDATE aitab_lite.files SET status = 'broken', updated_at = now() WHERE id = $1`,
        [fileId],
      );
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'broken',0,'元数据为 ready，对象缺失')`,
        [randomUUID(), fileId, file.object_key],
      );
      return {fileId, action: 'broken', detail: '对象缺失', status: 'broken'};
    }

    if (actualSize !== Number(file.size)) {
      await client.query(
        `UPDATE aitab_lite.files SET status = 'broken', updated_at = now() WHERE id = $1`,
        [fileId],
      );
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'broken',0,$4)`,
        [randomUUID(), fileId, file.object_key, `大小不符：记录 ${file.size}，实际 ${actualSize}`],
      );
      return {
        fileId, action: 'broken', detail: `大小不符：记录 ${file.size}，实际 ${actualSize}`,
        status: 'broken',
      };
    }

    if (file.status === 'broken') {
      await client.query(
        `UPDATE aitab_lite.files SET status = 'ready', updated_at = now() WHERE id = $1`,
        [fileId],
      );
      await client.query(
        `INSERT INTO aitab_lite.file_gc_log (id, file_id, object_key, action, live_references, detail)
         VALUES ($1,$2,$3,'restored',0,'对象已恢复')`,
        [randomUUID(), fileId, file.object_key],
      );
      return {fileId, action: 'restored', detail: '对象已恢复', status: 'ready'};
    }

    return {fileId, action: 'kept', detail: '一致', status: file.status};
  });
}

export async function reconcileBatch(env, {limit = 50} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), SWEEP_LIMIT_MAX);
  const ids = await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id FROM aitab_lite.files WHERE status IN ('ready','broken')
        ORDER BY updated_at LIMIT $1`,
      [bounded],
    );
    return rows.map((row) => row.id);
  });
  const actions = [];
  for (const id of ids) {
    try {
      actions.push(await reconcileFile(env, {fileId: id}));
    } catch (error) {
      actions.push({fileId: id, action: 'failed', detail: error.code || error.message});
    }
  }
  return {examined: ids.length, actions};
}

// ImgBed removal semantics: a normal removal drops the reference and leaves the
// upstream object alone. There is no upstream delete path in this module at all,
// which is what keeps an optional auxiliary provider from becoming a dependency.
export function removalSemantics(provider) {
  return provider === 'imgbed'
    ? {detachesReference: true, deletesUpstream: false, physicalDeleteRequiresApproval: true}
    : {detachesReference: true, deletesUpstream: true, physicalDeleteRequiresApproval: false};
}
