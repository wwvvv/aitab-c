// Runtime-domain policy shared by the platform, the preview path and the local
// dual-origin server.
//
// Two origins are involved and they are never interchangeable:
//   APP_ORIGIN          the platform (web.aitab.de locally 127.0.0.1:18287)
//   APP_RUNTIME_DOMAIN  where published and preview package frames load from
//
// The runtime origin is strict: it must be configured, it must be a bare
// origin, and it must differ from the platform origin. A missing value is not
// "use the platform origin" — that would silently restore same-origin frames,
// which is the exact configuration this policy exists to prevent. Failures are
// configuration errors (500), never a degraded-but-serving mode.
//
// The response headers below are v3.1 §8.1 verbatim. The iframe attribute is
// §8.3: `allow-scripts` and nothing else, so the frame gets an opaque origin
// even while both the attribute and the CSP sandbox are in force.

export const RUNTIME_SANDBOX = 'allow-scripts';

// Direct top-level navigation is sent here, independent of the environment:
// §8.2 fixes the destination to the main site, not to a local stand-in.
export const WEB_ENTRY_ORIGIN = 'https://web.aitab.de';
export const WEB_ENTRY_URL = `${WEB_ENTRY_ORIGIN}/`;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

const configError = (code, message) => Object.assign(new Error(message), {status: 500, code});

function readOrigin(value, {missing, invalid, label}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw configError(missing, `${label}未配置`);
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw configError(invalid, `${label}不是合法来源`);
  }
  if (url.username || url.password) throw configError(invalid, `${label}不能包含凭据`);
  if (url.pathname !== '/' || url.search || url.hash) {
    throw configError(invalid, `${label}必须是纯来源，不含路径、查询或片段`);
  }
  // Production is HTTPS. HTTP is accepted only for loopback so the two-port
  // local check can run without a certificate.
  const loopback = (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) ||
    (label === '主站源' && value === 'http://open.localhost:19444');
  if (url.protocol !== 'https:' && !loopback) {
    throw configError(invalid, `${label}必须使用 https`);
  }
  if (url.origin === 'null') throw configError(invalid, `${label}不是合法来源`);
  return url.origin;
}

// Returns '' instead of throwing. Callers that inspect a value supplied by the
// request (a claimed origin) need "not an origin" to be a normal answer.
export function originOf(value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  try {
    return new URL(value.trim()).origin;
  } catch {
    return '';
  }
}

export function hostOrigin(env) {
  return readOrigin(env?.APP_ORIGIN, {
    missing: 'HOST_ORIGIN_MISSING',
    invalid: 'HOST_ORIGIN_INVALID',
    label: '主站源',
  });
}

export function runtimeOrigin(env) {
  const runtime = readOrigin(env?.APP_RUNTIME_DOMAIN, {
    missing: 'RUNTIME_ORIGIN_MISSING',
    invalid: 'RUNTIME_ORIGIN_INVALID',
    label: '运行域',
  });
  const host = hostOrigin(env);
  if (runtime === host) {
    throw configError('RUNTIME_ORIGIN_SAME_ORIGIN', '运行域不能与主站同源');
  }
  return runtime;
}

// Handed to the host page. `frameAncestors` is the platform origin and only the
// platform origin; `sandbox` is exactly `allow-scripts`.
export function framePolicy(env) {
  runtimeOrigin(env);
  return {
    frameAncestors: [hostOrigin(env)],
    sandbox: RUNTIME_SANDBOX,
  };
}

export function runtimeCsp(env) {
  const host = hostOrigin(env);
  return [
    `sandbox ${RUNTIME_SANDBOX}`,
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'none'",
    "worker-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'self'",
    `frame-ancestors ${host}`,
  ].join('; ');
}

const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'bluetooth=()',
  'clipboard-read=()',
  'clipboard-write=()',
  'display-capture=()',
  'fullscreen=()',
].join(', ');

// Headers every runtime-origin response carries. `staticFile` is the documented
// exception: package assets opt into `Access-Control-Allow-Origin: *` because
// the opaque-origin frame loads fonts and textures with CORS. API paths on the
// platform never take this branch.
export function runtimeHeaders(env, {staticFile = false} = {}) {
  runtimeOrigin(env);
  const headers = {
    'Content-Security-Policy': runtimeCsp(env),
    'Permissions-Policy': PERMISSIONS_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Vary': 'Sec-Fetch-Dest',
  };
  if (staticFile) headers['Access-Control-Allow-Origin'] = '*';
  return headers;
}

// §8.2: a request without the header is treated as top-level, because that is
// how a non-browser client or an older browser appears. `iframe` and asset
// destinations pass; `frame`/`embed`/`object` are embedding contexts that are
// not the platform host and therefore must not render the app either.
const TOP_LEVEL_DESTINATIONS = new Set(['document', 'frame', 'embed', 'object']);

function header(request, name) {
  if (typeof request?.headers?.get === 'function') return request.headers.get(name);
  const value = request?.headers?.[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function needsIframeOnlyRedirect(request) {
  const destination = header(request, 'sec-fetch-dest');
  if (destination === null) return true;
  return TOP_LEVEL_DESTINATIONS.has(String(destination).toLowerCase());
}

export function topLevelRedirect(env) {
  return new Response(null, {
    status: 302,
    headers: {
      ...runtimeHeaders(env),
      'Location': WEB_ENTRY_URL,
      'Cache-Control': 'no-store',
    },
  });
}
