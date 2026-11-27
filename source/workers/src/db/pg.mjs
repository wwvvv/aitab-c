// PostgreSQL access for the platform baseline.
//
// One binding only: HYPERDRIVE_DIRECT, caching disabled. Every path - reads
// included - must observe the value just committed, so no call site chooses a
// binding and no query result is cached or memoized in this module.
//
// `getDb(env)` creates a fresh client; `withClient(env, fn)` owns its lifecycle
// and always closes it. No module-level singleton, no connection reuse.
import {Client} from 'pg';

export const CONNECT_TIMEOUT_MS = 15_000;
export const IDLE_TIMEOUT_MS = 600_000;
export const QUERY_TIMEOUT_MS = 60_000;
export const STATEMENT_TIMEOUT_MS = 60_000;
export const LOCK_TIMEOUT_MS = 5_000;
export const IDLE_TX_TIMEOUT_MS = 30_000;

export const HYPERDRIVE_DIRECT = 'HYPERDRIVE_DIRECT';

// Every user-visible failure from this layer is the same message: the platform
// must never show success when the authority database is unreachable.
export const serviceUnavailable = () =>
  Object.assign(new Error('服务暂不可用'), {status: 503, retryable: true, code: 'DB_UNAVAILABLE'});

// Only Hyperdrive supplies the Worker's authority database connection.
function resolveConnectionString(env) {
  const binding = env?.[HYPERDRIVE_DIRECT];
  if (binding && typeof binding.connectionString === 'string' && binding.connectionString) {
    return binding.connectionString;
  }
  throw serviceUnavailable();
}

function createClientConfig(env) {
  return {
    connectionString: resolveConnectionString(env),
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

// A new client per call. Callers never hold one across requests.
export function getDb(env) {
  return new Client(createClientConfig(env));
}

// Opens a client, runs `fn`, always closes. Connection failures surface as the
// single service-unavailable error rather than a driver stack.
export async function withClient(env, fn) {
  const client = getDb(env);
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
