// Explicit operator configuration only. Never trust request Host/X-Forwarded-*.
export function publicOrigin(value, fallback) {
  const raw = value || fallback, url = new URL(raw)
  if (url.origin !== raw || url.username || url.password ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) throw Error('Invalid explicit public origin')
  return url.origin
}
export function internalOrigin(value, fallback) {
  const raw = value || fallback, url = new URL(raw)
  if (url.origin !== raw || url.username || url.password || url.protocol !== 'http:' ||
      !['api', 'bridge', 'host.docker.internal', '127.0.0.1', 'localhost'].includes(url.hostname)) throw Error('Invalid internal service origin')
  return url.origin
}
export function authCookieName(value = 'dtab_dev_sid') {
  if (!/^[A-Za-z][A-Za-z0-9_]{1,63}$/.test(value)) throw Error('Invalid auth cookie name')
  return value
}
export function authRetryAfter(value){
 return typeof value==='string'&&/^[1-9]\d{0,3}$/.test(value)&&Number(value)<=3600?value:null
}
export function adaptRuntimeOrigin(source, origin) {
  if (origin === 'http://127.0.0.1:18086') return source
  const guard = "if (location.hostname !== '127.0.0.1' || location.port !== '18086') return"
  if (source.split(guard).length !== 2) throw Error('Compatibility runtime origin guard changed')
  return source.replace(guard, `if (location.origin !== ${JSON.stringify(origin)}) return`)
}
