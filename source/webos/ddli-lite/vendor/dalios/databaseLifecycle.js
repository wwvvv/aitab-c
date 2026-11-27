export function databaseErrorCode(error) {
  const code = error?.code
  return typeof code === 'string' && /^[A-Z0-9_]{3,64}$/.test(code) ? code : 'DATABASE_OPERATION_FAILED'
}

export function createDatabasePool(Pool, options, onIdleError = code => console.error('[database pool]', code)) {
  const pool = new Pool(options)
  pool.on('error', error => onIdleError(databaseErrorCode(error)))
  return pool
}

export async function requireSchemaReady(pool, assertReady) {
  try {
    return await assertReady(pool)
  } catch (error) {
    try { await pool.end() } catch { /* Preserve the readiness failure. */ }
    throw error
  }
}

export async function runDatabaseCommand({ pool, command, migrate, check }) {
  let report
  try {
    if (command === 'migrate') {
      report = { ok: true, command, ...await migrate(pool) }
    } else if (command === 'check') {
      await check(pool)
      report = { ok: true, command }
    } else {
      report = { ok: false, command: 'invalid', error: { code: 'DATABASE_COMMAND_INVALID' } }
    }
  } catch (error) {
    report = { ok: false, command, error: { code: databaseErrorCode(error) } }
  } finally {
    try {
      await pool.end()
      report.cleanup = { poolEnded: true }
    } catch (error) {
      report.ok = false
      report.cleanup = { poolEnded: false, code: databaseErrorCode(error) }
    }
  }
  return report
}
