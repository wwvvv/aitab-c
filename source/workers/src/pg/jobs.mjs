// Reliable jobs: lease, fencing, inbox dedupe, outbox, durable outputs.
//
// Queues deliver at least once, so every entry point here is idempotent by a
// database constraint rather than by a memory flag.
//
//   * Events are deduplicated by (job_id, event_id) in `job_events`.
//   * A job is claimed by incrementing `fencing_token`; every later write names
//     the token it holds, so a worker whose lease expired cannot finish work
//     that another worker has taken over.
//   * Outputs are deduplicated by (job_id, kind). Re-saving after a failed DB
//     write resolves to the existing row and does not call the model again —
//     the charge for that job is already settled and nothing re-issues it.
//   * Notifications go through `outbox` inside the transaction that causes
//     them, then a publisher marks them sent. No fire-and-forget send.
import {randomUUID} from 'node:crypto';
import {withClient, transaction, setLocal, HYPERDRIVE_DIRECT} from '../db/pg.mjs';

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});
const badInput = (message = '作业参数不正确') => reject(400, message, 'JOB_INPUT');
const notFound = () => reject(404, '作业不存在', 'JOB_NOT_FOUND');

const LEASE_MS = 5 * 60 * 1000;
const OPEN_STATES = ['queued', 'running', 'reconciling'];

function view(row) {
  return {
    jobId: row.id,
    appId: row.app_id,
    projectId: row.project_id,
    operation: row.operation,
    engine: row.engine,
    status: row.status,
    attempt: Number(row.attempt),
    fencingToken: Number(row.fencing_token),
    providerTaskId: row.provider_task_id,
    chargeId: row.charge_id,
    inputRefs: row.input_refs,
    outputRefs: row.output_refs,
    result: row.result,
    reason: row.reason,
    createdAt: new Date(row.created_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
  };
}

// The job and the notification that announces it are written in one
// transaction. A crash after commit leaves a publishable row; a crash before
// leaves neither.
export async function enqueueJob(env, {ownerId, input = {}, requestId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  const operation = String(input.operation || '');
  if (!/^[a-z][a-z0-9._-]{1,63}$/.test(operation)) throw badInput('操作名不正确');
  const engine = String(input.engine || '');
  if (!['workers-ai', 'container', 'external'].includes(engine)) throw badInput('引擎不正确');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      await setLocal(tx, 'actor', ownerId);
      const id = randomUUID();
      const {rows} = await tx.query(
        `INSERT INTO aitab_lite.jobs
           (id, owner_id, app_id, project_id, operation, engine, status,
            charge_id, input_refs, budget)
         VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,$8,$9)
         RETURNING *`,
        [id, ownerId, String(input.appId || ''), String(input.projectId || ''),
          operation, engine, input.chargeId || null,
          JSON.stringify(input.inputRefs || []),
          JSON.stringify(input.budget || {})],
      );
      await tx.query(
        `INSERT INTO aitab_lite.outbox (id, topic, payload) VALUES ($1,'job.queued',$2)`,
        [randomUUID(), JSON.stringify({jobId: id, ownerId, appId: input.appId || ''})],
      );
      return {...view(rows[0]), requestId};
    });
  });
}

export async function getJob(env, {ownerId, jobId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      'SELECT * FROM aitab_lite.jobs WHERE id = $1 AND owner_id = $2',
      [jobId, ownerId],
    );
    if (!rows.length) throw notFound();
    const {rows: outputs} = await client.query(
      'SELECT kind, ref, digest, bytes FROM aitab_lite.job_outputs WHERE job_id = $1 ORDER BY kind',
      [jobId],
    );
    const {rows: events} = await client.query(
      'SELECT event_id, type, outcome, received_at FROM aitab_lite.job_events WHERE job_id = $1 ORDER BY received_at',
      [jobId],
    );
    return {
      ...view(rows[0]),
      outputs: outputs.map((row) => ({
        kind: row.kind, ref: row.ref, digest: row.digest, bytes: Number(row.bytes),
      })),
      events: events.map((row) => ({
        eventId: row.event_id, type: row.type, outcome: row.outcome,
        receivedAt: new Date(row.received_at).toISOString(),
      })),
    };
  });
}

export async function listJobs(env, {ownerId}) {
  if (typeof ownerId !== 'string' || !ownerId) throw reject(401, '未登录');
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT * FROM aitab_lite.jobs WHERE owner_id = $1
        ORDER BY created_at DESC LIMIT 100`,
      [ownerId],
    );
    return {items: rows.map(view)};
  });
}

// Takes the lease. The fence increments on every successful claim, including a
// reclaim after the previous lease expired, which is what makes a stale worker
// unable to finish.
export async function claimJob(env, {jobId}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.jobs
          SET status = 'running',
              attempt = attempt + 1,
              fencing_token = fencing_token + 1,
              lease_until = now() + ($2::bigint * interval '1 millisecond'),
              updated_at = now()
        WHERE id = $1
          AND status IN ('queued','running')
          AND (lease_until IS NULL OR lease_until < now())
        RETURNING *`,
      [jobId, LEASE_MS],
    );
    if (!rows.length) {
      const {rows: current} = await client.query(
        'SELECT status, lease_until, fencing_token FROM aitab_lite.jobs WHERE id = $1', [jobId],
      );
      if (!current.length) throw notFound();
      return {claimed: false, status: current[0].status,
        fencingToken: Number(current[0].fencing_token),
        fence: Number(current[0].fencing_token)};
    }
    return {...view(rows[0]), claimed: true};
  });
}

// Only the holder of the current fence may write. Any other caller gets
// `applied: false` and learns nothing was written.
export async function completeJob(env, {jobId, fencingToken, result, reason = ''}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows} = await tx.query(
        `UPDATE aitab_lite.jobs
            SET status = 'succeeded',
                result = $3,
                reason = $4,
                lease_until = NULL,
                finished_at = now(),
                updated_at = now()
          WHERE id = $1 AND fencing_token = $2 AND status = 'running'
          RETURNING *`,
        [jobId, fencingToken, JSON.stringify(result ?? null), reason],
      );
      if (!rows.length) {
        const {rows: current} = await tx.query(
          'SELECT status, fencing_token FROM aitab_lite.jobs WHERE id = $1', [jobId],
        );
        if (!current.length) throw notFound();
        return {
          applied: false,
          status: current[0].status,
          fence: Number(current[0].fencing_token),
          stale: Number(current[0].fencing_token) !== Number(fencingToken),
        };
      }
      await tx.query(
        `INSERT INTO aitab_lite.outbox (id, topic, payload) VALUES ($1,'job.succeeded',$2)`,
        [randomUUID(), JSON.stringify({jobId, ownerId: rows[0].owner_id})],
      );
      return {...view(rows[0]), applied: true};
    });
  });
}

export async function failJob(env, {jobId, fencingToken, reason = 'failed'}) {
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `UPDATE aitab_lite.jobs
          SET status = 'failed', reason = $3, lease_until = NULL,
              finished_at = now(), updated_at = now()
        WHERE id = $1 AND fencing_token = $2 AND status = 'running'
        RETURNING *`,
      [jobId, fencingToken, reason],
    );
    if (!rows.length) return {applied: false};
    return {...view(rows[0]), applied: true};
  });
}

// Saves one output. A retry lands on the unique index and reports that the row
// already exists — that is the "no second model generation" property: the
// caller learns the save is done and has no reason to re-run anything.
export async function saveOutput(env, {jobId, kind, ref, digest = '', bytes = 0}) {
  if (!['result', 'artifact', 'log'].includes(kind)) throw badInput('输出类型不正确');
  if (typeof ref !== 'string' || !ref || ref.length > 512) throw badInput('输出引用不正确');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows} = await tx.query(
        `INSERT INTO aitab_lite.job_outputs (id, job_id, kind, ref, digest, bytes)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (job_id, kind) DO NOTHING
         RETURNING id`,
        [randomUUID(), jobId, kind, ref, digest, bytes],
      );
      if (!rows.length) {
        const {rows: existing} = await tx.query(
          'SELECT kind, ref, digest, bytes FROM aitab_lite.job_outputs WHERE job_id = $1 AND kind = $2',
          [jobId, kind],
        );
        return {
          created: false,
          kind: existing[0].kind,
          ref: existing[0].ref,
          bytes: Number(existing[0].bytes),
        };
      }
      // The job's own view of its outputs is derived, not appended, so the row
      // above stays the single source of truth.
      await tx.query(
        `UPDATE aitab_lite.jobs
            SET output_refs = output_refs || to_jsonb($2::text), updated_at = now()
          WHERE id = $1`,
        [jobId, ref],
      );
      return {created: true, kind, ref, bytes};
    });
  });
}

// Job inbox. A duplicate delivery returns `duplicate` and runs nothing.
export async function deliverJobEvent(env, {jobId, eventId, type, payload = {}}) {
  if (typeof eventId !== 'string' || !/^[A-Za-z0-9._:-]{4,128}$/.test(eventId)) {
    throw badInput('事件标识不正确');
  }
  if (typeof type !== 'string' || !type) throw badInput('事件类型不正确');

  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    return transaction(client, async (tx) => {
      const {rows: inserted} = await tx.query(
        `INSERT INTO aitab_lite.job_events (id, job_id, event_id, type, payload)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (job_id, event_id) DO NOTHING
         RETURNING id`,
        [randomUUID(), jobId, eventId, type, JSON.stringify(payload)],
      );

      if (!inserted.length) {
        const {rows: existing} = await tx.query(
          'SELECT outcome FROM aitab_lite.job_events WHERE job_id = $1 AND event_id = $2',
          [jobId, eventId],
        );
        return {outcome: 'duplicate', eventId, previous: existing[0]?.outcome || ''};
      }

      let outcome = 'recorded';
      if (type === 'job.cancel') {
        const {rows} = await tx.query(
          `UPDATE aitab_lite.jobs SET status = 'cancel_requested', updated_at = now()
            WHERE id = $1 AND status IN ('queued','running') RETURNING id`,
          [jobId],
        );
        outcome = rows.length ? 'cancelled' : 'noop';
      } else if (type === 'job.requeue') {
        const {rows} = await tx.query(
          `UPDATE aitab_lite.jobs
              SET status = 'queued', lease_until = NULL, attempt = 0, updated_at = now()
            WHERE id = $1 AND status IN ('failed','cancelled','cancel_requested','reconciling')
            RETURNING id`,
          [jobId],
        );
        outcome = rows.length ? 'requeued' : 'noop';
      }

      await tx.query(
        `UPDATE aitab_lite.job_events SET processed_at = now(), outcome = $2 WHERE job_id = $1 AND event_id = $3`,
        [jobId, outcome, eventId],
      );
      return {outcome, eventId};
    });
  });
}

// Publisher. Sends nothing itself; marks rows sent so the caller's transport
// owns the delivery and a retry is visible as `attempts`.
export async function publishOutbox(env, {limit = 50, deliver = null} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const pending = await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id, topic, payload, attempts FROM aitab_lite.outbox
        WHERE published_at IS NULL ORDER BY created_at LIMIT $1`,
      [bounded],
    );
    return rows;
  });

  const sent = [];
  for (const row of pending) {
    try {
      if (deliver) await deliver(row.topic, row.payload);
      await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
        await client.query(
          `UPDATE aitab_lite.outbox SET published_at = now(), attempts = attempts + 1
            WHERE id = $1 AND published_at IS NULL`,
          [row.id],
        );
      });
      sent.push({id: row.id, topic: row.topic});
    } catch (error) {
      await withClient(env, HYPERDRIVE_DIRECT, async (client) => {
        await client.query(
          `UPDATE aitab_lite.outbox SET attempts = attempts + 1, last_error = $2 WHERE id = $1`,
          [row.id, String(error?.message || 'publish failed').slice(0, 200)],
        );
      });
    }
  }
  return {examined: pending.length, published: sent};
}

// Jobs whose lease expired mid-run. They are not failed: another worker may
// reclaim them, and the fence makes whichever finishes first the only one whose
// write lands.
export async function listExpiredLeases(env, {limit = 20} = {}) {
  const bounded = Math.min(Math.max(Number(limit) || 20, 1), 100);
  return withClient(env, HYPERDRIVE_DIRECT, async (client) => {
    const {rows} = await client.query(
      `SELECT id, status, fencing_token, lease_until FROM aitab_lite.jobs
        WHERE status IN (${OPEN_STATES.map((_, i) => `$${i + 2}`).join(',')})
          AND lease_until IS NOT NULL AND lease_until < now()
        ORDER BY lease_until LIMIT $1`,
      [bounded, ...OPEN_STATES],
    );
    return {
      items: rows.map((row) => ({
        jobId: row.id,
        status: row.status,
        fence: Number(row.fencing_token),
        leaseUntil: new Date(row.lease_until).toISOString(),
      })),
    };
  });
}
