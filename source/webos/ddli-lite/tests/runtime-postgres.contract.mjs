import test from 'node:test'
import assert from 'node:assert/strict'
import { get } from 'node:http'
import { createRuntime } from '../src/runtime.mjs'
import { startLocalServer } from '../src/local-server.mjs'

// This file does not start Docker, load .env, run DDL, or provision test accounts.
// The parent runner creates a fresh database and supplies only its local URL.
if (!process.env.DDLI_LITE_TEST_DB) throw Error('Use npm run test:postgres')
const url = new URL(process.env.DDLI_LITE_TEST_DB)
if (url.hostname !== '127.0.0.1' || url.pathname !== '/ddli_lite_fixture') throw Error('Isolated loopback fixture required')

test('real PG18 schema2 runtime and local HTTP compose with existing native contract', async () => {
  const env = {
    DDLI_LITE_MODE: 'local',
    DDLI_LITE_ORIGIN: 'http://127.0.0.1:18138',
    DDLI_LITE_DATABASE_URL: process.env.DDLI_LITE_TEST_DB,
    DDLI_LITE_CSRF_SECRET: 'runtime-fixture-only-not-deployment-secret-1234567890',
  }
  const initialDesktop = { schemaVersion: 1, navConfig: [], baseConfig: {} }
  const runtime = await createRuntime({ env, initialDesktop })
  let local
  try {
    // These reads exercise real runtime's readiness pool, not a mock.
    const schema = await runtime.pool.query('SELECT version FROM aitab_lite.schema_version')
    assert.equal(schema.rows[0].version, 2)
    const retired = await runtime.pool.query(`SELECT table_name FROM information_schema.tables
      WHERE table_schema='aitab_lite' AND table_name LIKE 'billing\\_%' ESCAPE '\\'`)
    assert.deepEqual(retired.rows, [])
    const legacy = await runtime.pool.query("SELECT to_regclass('aitab_lite.ai_accounts') AS accounts, to_regclass('aitab_lite.ai_runs') AS runs")
    assert.equal(legacy.rows[0].accounts, 'aitab_lite.ai_accounts')
    assert.equal(legacy.rows[0].runs, 'aitab_lite.ai_runs')
    const preserved = await runtime.pool.query("SELECT used FROM aitab_lite.ai_accounts WHERE owner_id='points-retirement-fixture'")
    assert.equal(Number(preserved.rows[0].used), 17)
    assert.equal(runtime.config.poolOptions.max, 2)
    local = await startLocalServer({ runtime, port: 0,
      nativeHandler: async () => new Response('native-injection-fixture', { headers: { 'content-type': 'text/html' } }) })
    const session = await fetch(local.url + '/dtab/auth/session')
    assert.equal(session.status, 401)
    assert.equal(session.headers.get('cache-control'), 'private, no-store')
    await session.arrayBuffer()
    const desktop = await fetch(local.url + '/dtab/desktop')
    assert.equal(desktop.status, 401)
    await desktop.arrayBuffer()
    const wrongHost = await new Promise((resolve, reject) => {
      get(local.url + '/dtab/auth/session', { headers: { host: 'attacker.invalid' } }, response => {
        response.resume(); response.on('end', () => resolve(response.statusCode))
      }).on('error', reject)
    })
    assert.equal(wrongHost, 403)
    assert.equal(await (await fetch(local.url + '/')).text(), 'native-injection-fixture')
  } finally {
    if (local) await local.close()
    await runtime.close()
  }
})
