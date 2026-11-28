import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {withClient, transaction} from '../db/pg.mjs';

export const PG_SMOKE_PATH = '/__diag/pg-smoke';
export const PG_SMOKE_HEADER = 'X-Pg-Smoke-Secret';

const TABLE = 'aitab_lite.smoke_test';

const json = (status, body) =>
  Response.json(body, {
    status,
    headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
  });

const digest = (value) => createHash('sha256').update(value).digest();

function matchesSecret(provided, secret) {
  if (typeof provided !== 'string' || typeof secret !== 'string' || secret.length < 16) return false;
  return timingSafeEqual(digest(provided), digest(secret));
}

export function pgSmokeEnabled(env) {
  return env?.PG_SMOKE_ENABLED === 'true' && typeof env?.PG_SMOKE_TOKEN === 'string' && env.PG_SMOKE_TOKEN.length >= 16;
}

// Runs the probe and throws unless the read-back value matches and the row is
// gone afterwards. The caller decides how much of that reaches the response.
export async function runPgSmoke(env, {withClientImpl = withClient} = {}) {
  const started = Date.now();
  const id = randomUUID();
  const value = randomBytes(16).toString('hex');
  await withClientImpl(env, client => transaction(client, async () => {
    await client.query(`INSERT INTO ${TABLE}(id,value) VALUES ($1,$2)`, [id, value]);
    const read = await client.query(`SELECT value FROM ${TABLE} WHERE id=$1`, [id]);
    const stored = read.rows[0]?.value;
    await client.query(`DELETE FROM ${TABLE} WHERE id=$1`, [id]);
    const remaining = await client.query(`SELECT count(*)::int AS remaining FROM ${TABLE} WHERE id=$1`, [id]);
    if (stored !== value) throw Object.assign(new Error('read-back mismatch'), {code: 'SMOKE_MISMATCH'});
    if (remaining.rows[0]?.remaining !== 0) throw Object.assign(new Error('row not deleted'), {code: 'SMOKE_DELETE_FAILED'});
  }));
  return {ok: true, id, ms: Date.now() - started};
}

// Disabled unless explicitly configured on a test entry point.
export async function pgSmokeResponse(request, env, options = {}) {
  if (!pgSmokeEnabled(env)) return json(404, {code: 404});
  if (request.method !== 'POST') return json(405, {code: 405, msg: '请求方式不支持'});
  if (!matchesSecret(request.headers.get(PG_SMOKE_HEADER), env.PG_SMOKE_TOKEN)) {
    return json(403, {code: 403, msg: '请求来源不正确'});
  }
  try {
    return json(200, {code: 200, data: await runPgSmoke(env, options)});
  } catch (error) {
    // Only the classified code is logged: driver messages can carry host names.
    console.error('PG_SMOKE_FAILED', error?.code || 'UNKNOWN');
    return json(503, {code: 503, msg: '服务暂不可用'});
  }
}
