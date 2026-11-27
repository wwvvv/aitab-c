import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { createRuntime } from '../src/runtime.mjs'
import { startLocalServer } from '../src/local-server.mjs'
import { loadNativeDelivery, loadInitialDesktop } from '../src/native.mjs'
import { verifyFunctionalBrowser } from '../scripts/verify-functional-browser.mjs'

const stage = process.env.DDLI_LITE_FUNCTIONAL_NATIVE_STAGE
const database = process.env.DDLI_LITE_TEST_DB
const adminDatabase = process.env.DDLI_LITE_TEST_ADMIN
const origin = 'http://127.0.0.1:18139'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

test('PG18, complete native HTTP delivery, real password form and native document conversion', {
  skip: !stage || !database || !adminDatabase, timeout: 330000,
}, async () => {
  // Only the existing disposable PG runner can supply these URLs. No .env loads.
  for (const value of [database, adminDatabase]) {
    const url = new URL(value)
    assert.equal(url.hostname, '127.0.0.1')
    assert.equal(url.pathname, '/ddli_lite_fixture')
  }
  const native = JSON.parse(await readFile(path.join(stage, 'native-delivery.json'), 'utf8'))
  assert.equal(native.origin, origin)
  assert.equal(native.passed, true)
  const password = randomBytes(24).toString('base64url')
  const username = 'functional-fixture'
  const admin = new pg.Pool({connectionString:adminDatabase, max:1})
  const output = fileURLToPath(new URL('../.artifacts/functional-browser-'+Date.now()+'-'+randomBytes(4).toString('hex'), import.meta.url))
  let runtime, server
  try {
    await admin.query('INSERT INTO aitab_lite.members(id,username,password_hash) VALUES($1,$1,$2)', [username, await bcrypt.hash(password, 12)])
    const initialDesktop = await loadInitialDesktop(fileURLToPath(new URL('../../itab-probe/native-defaults.json', import.meta.url)))
    runtime = await createRuntime({initialDesktop, env:{
      DDLI_LITE_MODE:'local', DDLI_LITE_ORIGIN:origin,
      DDLI_LITE_DATABASE_URL:database, DDLI_LITE_CSRF_SECRET:randomBytes(32).toString('hex'),
    }})
    const nativeHandler = await loadNativeDelivery({directory:stage, origin})
    server = await startLocalServer({runtime, nativeHandler, port:18139})
    const http = []
    for (const item of native.requests) {
      assert.ok(item.url.startsWith('/') && !item.url.startsWith('//'))
      const response = await fetch(origin+item.url, {redirect:'error', signal:AbortSignal.timeout(12000)})
      const bytes = Buffer.from(await response.arrayBuffer())
      assert.equal(response.status, item.status, item.url)
      assert.equal(bytes.length, item.bytes, item.url)
      assert.equal(sha(bytes), item.sha256, item.url)
      http.push({path:item.url, status:response.status, sha256:sha(bytes)})
    }
    assert.equal((await fetch(origin+'/dtab/components/status')).status, 401)
    const readPersistedSubscriptions=async()=>{
      const row=await admin.query("SELECT document FROM aitab_lite.documents WHERE owner_id=$1 AND kind='desktop'",[username])
      return row.rows[0]?.document.baseConfig.topSearch.map(({id,name})=>({id,name})) || null
    }
    const result = await verifyFunctionalBrowser({origin, username, password, output,readPersistedSubscriptions})
    const rows = await admin.query('SELECT kind,revision FROM aitab_lite.documents WHERE owner_id=$1 ORDER BY kind', [username])
    const saved = await admin.query("SELECT document FROM aitab_lite.documents WHERE owner_id=$1 AND kind='desktop'", [username])
    assert.deepEqual(saved.rows[0]?.document.baseConfig.topSearch.map(({id,name})=>({id,name})),result.subscriptionsAfter)
    await writeFile(path.join(output,'contract-verification.json'), JSON.stringify({
      date:new Date().toISOString(), passed:true, database:'disposable-pg18-tmpfs', nativeStage:stage,
      httpRequests:http.length, http, browserPassed:result.passed, documents:rows.rows,
      subscriptionPersistedInPostgres:true, subscriptions:result.subscriptionsAfter,
      cleanProfileRestoration:result.checks.includes('hot-search-subscriptions-restored-after-clean-profile-login'),
      existingDatabasesUsed:false, deployed:false,
    }, null, 2)+'\n')
    console.log('Functional browser evidence: '+output)
  } finally {
    if (server) await server.close()
    if (runtime) await runtime.close()
    await admin.end()
  }
})
