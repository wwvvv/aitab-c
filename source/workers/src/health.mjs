// Four-layer health check: Worker alive, Hyperdrive reachable, PostgreSQL
// queryable, tunnel alive (only when the private-link option is in use).
//
// Any failing layer marks the whole platform unavailable. A partial "ok" is not
// reported, because a caller that sees healthy would treat a dead database as fine.
import {withClient, HYPERDRIVE_DIRECT} from './db/pg.mjs';

const PROBE_TIMEOUT_MS = 5000;

async function probePostgres(env) {
  const started = Date.now();
  try {
    const row = await withClient(env, async (client) => {
      const result = await client.query('SELECT 1 AS ready');
      return result.rows[0]?.ready;
    });
    return {ok: row === 1, ms: Date.now() - started};
  } catch (error) {
    return {ok: false, ms: Date.now() - started, error: error?.code || 'DB_UNAVAILABLE'};
  }
}

// Only relevant for the Workers VPC + Tunnel option. When the platform is on the
// IP-allowlist option the probe reports `not_applicable` rather than a false pass.
async function probeTunnel(env, fetcher = fetch) {
  if (!env?.TUNNEL_HEALTH_URL) return {ok: true, status: 'not_applicable'};
  try {
    const response = await fetcher(env.TUNNEL_HEALTH_URL, {signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)});
    return {ok: response.ok, status: response.status};
  } catch {
    return {ok: false, status: 'unreachable'};
  }
}

export async function healthReport({env, fetcher = fetch}) {
  const postgres = await probePostgres(env);
  const tunnel = await probeTunnel(env, fetcher);
  const hyperdrive = {
    // The direct binding is the only path; without a connection string there is
    // no edge route to the origin database.
    binding: HYPERDRIVE_DIRECT,
    ok: Boolean(env?.HYPERDRIVE_DIRECT?.connectionString),
  };
  const ok = hyperdrive.ok && postgres.ok && tunnel.ok;
  return {
    ok,
    worker: {ok: true},
    hyperdrive,
    postgres,
    tunnel,
  };
}

export function healthResponse(report) {
  const body = JSON.stringify({code: report.ok ? 200 : 503, data: report});
  return new Response(body, {
    status: report.ok ? 200 : 503,
    headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
  });
}
