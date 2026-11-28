// CORS and CSRF for the platform entrypoints.
//
// Allowed origins are exact strings. No wildcard, no reflection of the request
// Origin header. An unknown origin gets no CORS header at all, so the browser
// blocks the response.
const USER_ORIGINS = new Set([
  'https://aitab.de',
  'https://web.aitab.de',
  'https://creator.aitab.de',
]);

const ADMIN_ORIGINS = new Set(['https://open.aitab.de']);

const PREFLIGHT_MAX_AGE = 600;

// Local development runs on a loopback origin; it is added only when APP_ORIGIN
// is itself loopback, so a deployed environment can never inherit it.
function localOrigin(env) {
  const origin = env?.APP_ORIGIN;
  if (typeof origin !== 'string') return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:') return null;
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function allowedOrigins(env, scope = 'user') {
  const configured = scope === 'admin' ? env?.CORS_ADMIN_ORIGINS : env?.CORS_USER_ORIGINS;
  if (configured !== undefined) {
    const result = new Set();
    if (!Array.isArray(configured)) return result;
    for (const value of configured) {
      if (typeof value !== 'string' || !URL.canParse(value)) continue;
      const url = new URL(value);
      if (url.protocol === 'https:' && url.origin === value && !url.hostname.includes('*')) result.add(value);
    }
    return result;
  }
  const base = scope === 'admin' ? ADMIN_ORIGINS : USER_ORIGINS;
  const set = new Set(base);
  const local = localOrigin(env);
  if (local) set.add(local);
  return set;
}

export function isAllowedOrigin(env, origin, scope = 'user') {
  if (typeof origin !== 'string' || !origin) return false;
  return allowedOrigins(env, scope).has(origin);
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function corsHeaders(env, request, scope = 'user') {
  const origin = request.headers.get('Origin');
  const headers = new Headers({Vary: 'Origin', 'Cache-Control': 'no-store'});
  if (!isAllowedOrigin(env, origin, scope)) return headers;
  const normalised = new URL(origin).origin;
  headers.set('Access-Control-Allow-Origin', normalised);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type,X-CSRF-Token,Idempotency-Key');
  headers.set('Access-Control-Max-Age', String(PREFLIGHT_MAX_AGE));
  return headers;
}

export function preflight(env, request, scope = 'user') {
  if (request.method !== 'OPTIONS') return null;
  return new Response(null, {status: 204, headers: corsHeaders(env, request, scope)});
}

export function forbidden(message = '请求被拒绝') {
  return Object.assign(new Error(message), {status: 403});
}

// Double-submit token: the browser echoes the value it received in X-CSRF-Token,
// and the server compares it against the value bound to the session cookie.
export function requiresCsrf(request) {
  return MUTATING.has(request.method.toUpperCase());
}

export function assertCsrf(env, request, {expectedToken, scope = 'user', requireToken = true} = {}) {
  if (!requiresCsrf(request)) return;

  const origin = request.headers.get('Origin');
  if (!isAllowedOrigin(env, origin, scope)) throw forbidden('请求来源不正确');

  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'same-site') throw forbidden('请求来源不正确');

  // JSON is the default body. A package upload carries a ZIP, which is the only
  // binary body this surface accepts: it is written straight to the object store
  // and never parsed as JSON, so the form-encoding ban below still holds.
  const BINARY_BODIES = new Set(['application/zip']);
  const hasBody = request.headers.get('Content-Length') !== '0' && request.headers.has('Content-Length');
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  const isJson = contentType.startsWith('application/json');
  const isBinary = BINARY_BODIES.has(contentType.split(';')[0].trim());
  if (hasBody && !isJson && !isBinary) {
    throw forbidden('请求格式不正确');
  }

  // Login and registration run before a session exists, so no token can be bound
  // yet; the Origin and Sec-Fetch-Site checks above still apply.
  if (!requireToken) return;

  const sent = request.headers.get('X-CSRF-Token');
  if (!sent || !expectedToken || sent !== expectedToken) throw forbidden('请求被拒绝');
}

// Wraps a handler so CORS headers are added to every response and preflight is
// answered before the handler runs.
export function withCors(env, request, scope, handler) {
  const early = preflight(env, request, scope);
  if (early) return early;
  const headers = corsHeaders(env, request, scope);
  return Promise.resolve(handler()).then((response) => {
    if (!(response instanceof Response)) return response;
    const merged = new Headers(response.headers);
    for (const [key, value] of headers) merged.set(key, value);
    return new Response(response.body, {status: response.status, statusText: response.statusText, headers: merged});
  });
}
