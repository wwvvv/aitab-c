import { checkServerIdentity } from 'node:tls'
import { X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'

// Node 24.19 domainToASCII returns empty for a bare IPv6 literal. Match the
// actual DER certificate IP SAN using OpenSSL; TLS still validates its CA chain.
export function verifyDatabaseIdentity(host, certificate) {
  if (isIP(host) !== 6) return checkServerIdentity(host, certificate)
  try { if (new X509Certificate(certificate.raw).checkIP(host)) return undefined } catch {}
  return Object.assign(new Error('Database certificate IP SAN mismatch'), {code:'ERR_TLS_CERT_ALTNAME_INVALID'})
}

export const CONFIG_KEYS = Object.freeze(['DDLI_LITE_MODE', 'DDLI_LITE_ORIGIN',
  'DDLI_LITE_DATABASE_URL', 'DDLI_LITE_CSRF_SECRET', 'DDLI_LITE_DB_CA', 'DDLI_LITE_DB_TLS_NAME', 'DDLI_LITE_DB_POOL_MAX', 'DDLI_LITE_CONTAINER'])
export const isLoopback = host => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)
const fail = code => { throw Object.assign(new Error(code), { code }) }

// A tunnel/loopback endpoint may retain a certificate for its original DNS/IP identity.
// This controls certificate matching only; it never changes the TCP destination or CA validation.
export function validateDatabaseTlsName(value) {
  if (typeof value !== 'string' || !value || value.length > 253 || /[%\[\]\s]/.test(value)) fail('LITE_TLS_NAME_INVALID')
  if (isIP(value)) return value
  if (/^[0-9.]+$/.test(value) || value.split('.').some(label =>
      !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) fail('LITE_TLS_NAME_INVALID')
  return value
}

// Capture only explicit platform configuration. Never mutate process.env or let
// ambient libpq settings fill in omitted host/user/password/database fields.
export function snapshotEnvironment(env) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) fail('LITE_ENV_REQUIRED')
  return Object.freeze(Object.fromEntries(CONFIG_KEYS.map(key => {
    const value = env[key]
    if (value !== undefined && typeof value !== 'string') fail('LITE_CONFIG_INVALID')
    return [key, value]
  })))
}

export function buildConfig(environment) {
  const env = snapshotEnvironment(environment)
  const mode = env.DDLI_LITE_MODE
  if (!['local', 'makers', 'api'].includes(mode)) fail('LITE_MODE_REQUIRED')
  if (env.DDLI_LITE_DB_TLS_NAME !== undefined && mode !== 'api') fail('LITE_TLS_NAME_MODE_INVALID')
  const tlsName = env.DDLI_LITE_DB_TLS_NAME === undefined ? undefined : validateDatabaseTlsName(env.DDLI_LITE_DB_TLS_NAME)
  let origin, database
  try {
    origin = new URL(env.DDLI_LITE_ORIGIN)
    database = new URL(env.DDLI_LITE_DATABASE_URL)
  } catch { fail('LITE_URL_INVALID') }
  if (origin.origin !== env.DDLI_LITE_ORIGIN || origin.username || origin.password ||
      !(origin.protocol === 'https:' || mode === 'local' && origin.protocol === 'http:' && isLoopback(origin.hostname))) fail('LITE_ORIGIN_INVALID')
  if (mode === 'local' && !['127.0.0.1', 'localhost'].includes(origin.hostname)) fail('LITE_LOCAL_ORIGIN_REQUIRED')
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || database.search || database.hash ||
      env.DDLI_LITE_DATABASE_URL.trim() !== env.DDLI_LITE_DATABASE_URL) fail('LITE_DATABASE_INVALID')
  let user, password, name
  try {
    user = decodeURIComponent(database.username)
    password = decodeURIComponent(database.password)
    name = decodeURIComponent(database.pathname.slice(1))
  } catch { fail('LITE_DATABASE_INVALID') }
  const host = database.hostname.replace(/^\[|\]$/g, '')
  if (!user || !password || !host || !/^ddli_lite_[a-z0-9_]{1,48}$/.test(name) ||
      [host, user, password, name].some(value => /[\u0000-\u001f\u007f]/.test(value))) fail('LITE_DATABASE_INVALID')
  const historyContainer = env.DDLI_LITE_CONTAINER === 'history'
  const readerContainer = env.DDLI_LITE_CONTAINER === 'reader'
  const container = env.DDLI_LITE_CONTAINER === '1' || historyContainer || readerContainer
  if (env.DDLI_LITE_CONTAINER !== undefined && !container) fail('LITE_CONTAINER_FLAG_INVALID')
  if (container && (mode !== 'local' ||
      (readerContainer ? host !== '127.0.0.1' || Number(database.port || 5432) !== 5432 || name !== 'ddli_lite_reader_preview' || origin.origin !== 'http://127.0.0.1:18139' :
      host !== 'ddlitab-db' || (historyContainer ? !/^ddli_lite_historyui_[0-9]+_[a-f0-9]{6}$/.test(name) || origin.origin !== 'http://127.0.0.1:18149' : name !== 'ddli_lite_2331')))) fail('LITE_CONTAINER_DATABASE_INVALID')
  if (mode === 'local' && !container && !isLoopback(host)) fail('LITE_LOCAL_DATABASE_REQUIRED')
  if (mode === 'makers' && isLoopback(host)) fail('LITE_EXTERNAL_DATABASE_REQUIRED')
  if (mode === 'api' && !isLoopback(host)) fail('LITE_API_LOOPBACK_DATABASE_REQUIRED')
  const port = database.port ? Number(database.port) : 5432
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) fail('LITE_DATABASE_INVALID')
  const max = env.DDLI_LITE_DB_POOL_MAX === undefined ? 2 : Number(env.DDLI_LITE_DB_POOL_MAX)
  if (!Number.isInteger(max) || max < 1 || max > 4 ||
      env.DDLI_LITE_DB_POOL_MAX !== undefined && !/^[1-4]$/.test(env.DDLI_LITE_DB_POOL_MAX)) fail('LITE_POOL_INVALID')
  const csrfSecret = env.DDLI_LITE_CSRF_SECRET
  if (typeof csrfSecret !== 'string' || csrfSecret.length < 32 || csrfSecret.length > 1024) fail('LITE_CSRF_SECRET_REQUIRED')
  let ssl = false
  if (mode === 'makers' || mode === 'api') {
    ssl = { rejectUnauthorized: true, checkServerIdentity: (_name, certificate) => verifyDatabaseIdentity(tlsName ?? host, certificate) }
    if (env.DDLI_LITE_DB_CA !== undefined) {
      if (env.DDLI_LITE_DB_CA.length > 262144 || !/^\s*-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/.test(env.DDLI_LITE_DB_CA)) fail('LITE_CA_INVALID')
      ssl.ca = env.DDLI_LITE_DB_CA
    }
  }
  return Object.freeze({ mode, container, origin: origin.origin, csrfSecret,
    poolOptions: { host, port, user, password, database: name, max, ssl,
      idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000, statement_timeout: 10000,
      query_timeout: 12000, application_name: 'ddli-aitab-lite' } })
}
