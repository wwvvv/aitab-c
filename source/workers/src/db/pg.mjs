// PostgreSQL access for the platform baseline.
//
// Two Hyperdrive bindings exist and are chosen by purpose, never by call site:
//   HYPERDRIVE_CACHED  caching enabled  - read-only, cacheable catalogue queries
//   HYPERDRIVE_DIRECT  caching disabled - writes, transactions, auth, grants,
//                                          payments, quota, sync versions
//
// A write never invalidates an entry the cached binding already holds, so any
// read that must observe a just-committed value goes through the direct binding.
//
// One client per request, released in `finally`. No module-level singleton.
import {Client} from 'pg';

export const CONNECT_TIMEOUT_MS = 15_000;
export const IDLE_TIMEOUT_MS = 600_000;
export const QUERY_TIMEOUT_MS = 60_000;
export const STATEMENT_TIMEOUT_MS = 60_000;
export const LOCK_TIMEOUT_MS = 5_000;
export const IDLE_TX_TIMEOUT_MS = 30_000;

export const HYPERDRIVE_CACHED = 'HYPERDRIVE_CACHED';
export const HYPERDRIVE_DIRECT = 'HYPERDRIVE_DIRECT';

// Every user-visible failure from this layer is the same message: the platform
// must never show success when the authority database is unreachable.
export const serviceUnavailable = () =>
  Object.assign(new Error('服务暂不可用'), {status: 503, retryable: true, code: 'DB_UNAVAILABLE'});

function bindingFor(env, mode) {
  return mode === HYPERDRIVE_CACHED ? env?.HYPERDRIVE_CACHED : env?.HYPERDRIVE_DIRECT;
}

// Hyperdrive bindings expose `connectionString`. Local development without a
// Hyperdrive config falls back to an explicit URL variable so the same code path
// is exercised against the isolated PostgreSQL container.
export function connectionString(env, mode) {
  const binding = bindingFor(env, mode);
  if (binding && typeof binding.connectionString === 'string' && binding.connectionString) {
    return binding.connectionString;
  }
  const fallback = mode === HYPERDRIVE_CACHED ? env?.DATABASE_URL_CACHED : env?.DATABASE_URL_DIRECT;
  if (typeof fallback === 'string' && fallback) return fallback;
  throw serviceUnavailable();
}

export function createClientConfig(env, mode) {
  return {
    connectionString: connectionString(env, mode),
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    lock_timeout: LOCK_TIMEOUT_MS,
    idle_in_transaction_session_timeout: IDLE_TX_TIMEOUT_MS,
    application_name: 'aitab-v3',
    // Short transactions only; never let a worker hold an idle transaction open.
    keepAlive: true,
  };
}

export function createClient(env, mode) {
  return new Client(createClientConfig(env, mode));
}

// Opens a client, runs `fn`, always closes. Connection failures surface as the
// single service-unavailable error rather than a driver stack.
export async function withClient(env, mode, fn) {
  const client = createClient(env, mode);
  try {
    try {
      await client.connect();
    } catch {
      throw serviceUnavailable();
    }
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

// Request-scoped context. `set_config(..., true)` is SET LOCAL: it expires with
// the transaction and can never leak into a later request on a reused connection.
export async function setLocal(client, name, value) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('INVALID_SETTING_NAME');
  await client.query('SELECT set_config($1, $2, true)', [`aitab.${name}`, String(value)]);
}

// Short transaction. No external calls inside: no model, storage, or payment
// request belongs between BEGIN and COMMIT.
//
// Advisory locks are limited to the transaction-scoped form so a crashed request
// cannot leave a session lock behind.
export async function transaction(client, fn, {actor} = {}) {
  await client.query('BEGIN');
  try {
    if (actor) await setLocal(client, 'actor', actor);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

// Transaction-scoped advisory lock. The session form (pg_advisory_lock) is
// forbidden: it survives the transaction and blocks the next request.
export async function advisoryXactLock(client, key) {
  await client.query('SELECT pg_advisory_xact_lock($1)', [key]);
}

export const DEFAULT_DB_MODE = HYPERDRIVE_DIRECT;
export const READ_CACHE_MODE = HYPERDRIVE_CACHED;
