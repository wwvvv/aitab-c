// EdgeOne Makers Edge Function 回源代理。仅使用 Web 标准 API，供边缘函数与 node --test 共用。
// 不读取、不写入任何密钥值；密钥只从 context.env 取变量名对应的值。

export const ORIGIN_SECRET_HEADER = 'X-Aitab-Origin-Secret';
export const ENV_ORIGIN_HOST = 'AITAB_ORIGIN_HOST';
export const ENV_ORIGIN_SECRET = 'AITAB_ORIGIN_SECRET';
export const CLIENT_IP_HEADER_NAME = 'unknown';
export const NO_STORE_CACHE_CONTROL = 'private, no-store';
export const NO_STORE_VARY = 'Cookie, Origin';

// 与 tools/deploy-path-policy.json 的 dynamic 前缀一致，不含末尾 /*。
export const FORWARD_PREFIXES = [
  '/dtab',
  '/ddli-ai',
  '/file',
  '/api',
  '/catalog',
  '/website',
  '/widget',
  '/wallpaper',
  '/translate',
  '/aitab',
  '/aitab-assets/live',
  '/bing-assets',
  '/bing',
  '/tomato',
  '/vgn',
  '/yiyan',
  '/tg',
  '/calendar',
  '/stock',
  '/stat',
  '/countdown',
  '/wallhaven',
  '/exchangerate',
  '/xiayigejiaqi',
  '/sport',
  '/compat',
];

// 精确路径：策略里的 dynamic 精确项、必须走 Worker 的 /admin 入口，以及 /ddli.cn/* 中唯一要转发的分析收集。
export const FORWARD_EXACT = [
  '/healthz',
  '/privacy',
  '/todayShici',
  '/admin',
  '/admin/',
  '/ddli.cn/analytics/collect',
];

// 在 run_worker_first / 策略的 entry 里，但第一阶段由审核过的 web-public 静态提供，不建转发函数。
export const STATIC_ENTRY_PATHS = [
  '/',
  '/lightread',
  '/lightread/',
  '/memora',
  '/memora/',
];

// 客户端可能伪造的转发头和回源密钥头。转发时删除，再由函数注入自己的密钥头。
export const STRIP_REQUEST_HEADER_NAMES = [
  'x-aitab-origin-secret',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-forwarded-server',
  'x-real-ip',
  'x-client-ip',
  'x-cluster-client-ip',
  'x-original-forwarded-for',
  'true-client-ip',
  'forwarded',
  'cf-connecting-ip',
  'cf-visitor',
  'eo-connecting-ip',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'host',
  'content-length',
];

const STRIP_SET = new Set(STRIP_REQUEST_HEADER_NAMES);

export function normalizePathname(pathname) {
  if (typeof pathname !== 'string' || !pathname) return '/';
  const cut = pathname.split('?')[0].split('#')[0];
  if (!cut.startsWith('/')) return `/${cut}`;
  return cut;
}

export function shouldForwardPath(pathname) {
  const path = normalizePathname(pathname);
  if (path.includes('\\') || path.includes('\0')) return false;
  if (FORWARD_EXACT.includes(path)) return true;
  if (STATIC_ENTRY_PATHS.includes(path)) return false;
  for (const prefix of FORWARD_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

export function isUsableOriginHost(host) {
  if (typeof host !== 'string') return false;
  const trimmed = host.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'unknown' || lower === 'pending' || trimmed === '待确认') return false;
  if (lower.includes('://') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('@')) return false;
  if (trimmed.includes(':')) return false;
  return /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?))*$/.test(trimmed);
}

export function isUsableOriginSecret(secret) {
  return typeof secret === 'string' && secret.length >= 32;
}

export function headerNameIsStripped(name) {
  return STRIP_SET.has(String(name || '').trim().toLowerCase());
}

function iterateHeaders(headers) {
  const entries = [];
  if (!headers) return entries;
  if (typeof headers.forEach === 'function') {
    headers.forEach((value, key) => {
      entries.push([key, value]);
    });
    return entries;
  }
  if (typeof headers.entries === 'function') {
    for (const pair of headers.entries()) entries.push(pair);
    return entries;
  }
  if (typeof headers === 'object') {
    for (const [key, value] of Object.entries(headers)) entries.push([key, value]);
  }
  return entries;
}

export function buildForwardRequestHeaders(requestHeaders, secret) {
  const headers = {};
  for (const [key, value] of iterateHeaders(requestHeaders)) {
    if (headerNameIsStripped(key)) continue;
    if (value == null) continue;
    headers[String(key).toLowerCase()] = value;
  }
  headers[ORIGIN_SECRET_HEADER] = secret;
  return headers;
}

export function mergeVary(existing) {
  const parts = new Set();
  if (typeof existing === 'string' && existing.trim()) {
    for (const item of existing.split(',')) {
      const name = item.trim();
      if (name) parts.add(name);
    }
  }
  parts.add('Cookie');
  parts.add('Origin');
  return [...parts].join(', ');
}

export function applyNoStoreHeaders(headers) {
  if (headers && typeof headers.set === 'function') {
    headers.set('Cache-Control', NO_STORE_CACHE_CONTROL);
    const currentVary = typeof headers.get === 'function' ? headers.get('Vary') : null;
    headers.set('Vary', mergeVary(currentVary));
    if (typeof headers.get === 'function' && !headers.get('X-Content-Type-Options')) {
      headers.set('X-Content-Type-Options', 'nosniff');
    }
    return headers;
  }
  const next = {...(headers || {})};
  next['Cache-Control'] = NO_STORE_CACHE_CONTROL;
  next.Vary = mergeVary(next.Vary);
  if (!next['X-Content-Type-Options']) next['X-Content-Type-Options'] = 'nosniff';
  return next;
}

export function jsonErrorResponse(status, message) {
  return new Response(JSON.stringify({code: status, msg: message}), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': NO_STORE_CACHE_CONTROL,
      Vary: NO_STORE_VARY,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function wrapOriginResponse(response) {
  const headers = applyNoStoreHeaders(response.headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleOriginProxy(context, fetchImpl = fetch) {
  const request = context.request;
  const env = context.env || {};
  const url = new URL(request.url);
  if (!shouldForwardPath(url.pathname)) {
    return jsonErrorResponse(404, '未找到');
  }
  const host = env[ENV_ORIGIN_HOST];
  const secret = env[ENV_ORIGIN_SECRET];
  if (!isUsableOriginHost(host) || !isUsableOriginSecret(secret)) {
    return jsonErrorResponse(503, '回源入口未配置');
  }
  const target = `https://${host.trim()}${url.pathname}${url.search}`;
  const headers = buildForwardRequestHeaders(request.headers, secret);
  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.body) {
    init.body = request.body;
    init.duplex = 'half';
  }
  try {
    const response = await fetchImpl(target, init);
    return wrapOriginResponse(response);
  } catch {
    return jsonErrorResponse(502, '回源失败');
  }
}

export function onRequest(context) {
  return handleOriginProxy(context);
}
