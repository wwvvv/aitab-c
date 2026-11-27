// SigV4 for the R2 S3 endpoint.
//
// Two different things live here:
//   presign()      a URL handed to the browser, so it must be a GET or a PUT,
//                  must expire, and must cover the headers whose value decides
//                  what the object becomes (Content-Type, checksum)
//   signRequest()  a header-signed call this Worker makes itself, used for the
//                  HeadObject check that finalize runs
//
// The endpoint is not configurable to an arbitrary host: it is either the R2 S3
// host derived from the account id, or a loopback stand-in that exists only when
// the app origin is itself loopback. Signing against a public access domain would
// hand write access to anything that can read the URL.
import {createHash, createHmac} from 'node:crypto';

const ALGORITHM = 'AWS4-HMAC-SHA256';
const REGION = 'auto';
const SERVICE = 's3';
const R2_HOST = /^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/;

// Methods a presigned URL may carry. POST is absent on purpose: a POST policy is
// a browser-supplied form that states its own conditions, and its constraints
// live in the form rather than in the signature.
const PRESIGNABLE = new Set(['GET', 'PUT']);

export const UPLOAD_TTL_SECONDS = 900;
export const DOWNLOAD_TTL_SECONDS = 300;

const reject = (status, message, code) => Object.assign(new Error(message), {status, code});

const sha256Hex = (value) => createHash('sha256').update(value).digest('hex');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();

// RFC 3986: everything outside the unreserved set is percent-encoded, including
// the characters encodeURIComponent leaves alone.
function uriEncode(value) {
  return encodeURIComponent(value).replace(/[!*'()]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function amzDate(now) {
  const iso = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return {full: iso, short: iso.slice(0, 8)};
}

function s3Host(env) {
  const endpoint = env?.R2_S3_ENDPOINT;
  if (typeof endpoint === 'string' && endpoint) {
    let url;
    try {
      url = new URL(endpoint);
    } catch {
      throw reject(500, '对象存储地址无效', 'S3_ENDPOINT');
    }
    const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname);
    const appOrigin = typeof env?.APP_ORIGIN === 'string' ? env.APP_ORIGIN : '';
    const appLoopback = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(appOrigin);
    // The stand-in is reachable only from a loopback deployment; a deployed
    // environment that inherited the variable cannot sign against it.
    if (!loopback || !appLoopback || url.protocol !== 'http:') {
      throw reject(500, '对象存储地址无效', 'S3_ENDPOINT');
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      throw reject(500, '对象存储地址无效', 'S3_ENDPOINT');
    }
    return {host: url.host, scheme: 'http', pathPrefix: ''};
  }

  const account = env?.R2_ACCOUNT_ID;
  if (typeof account !== 'string' || !/^[a-f0-9]{32}$/.test(account)) {
    throw reject(503, '对象存储未配置', 'S3_ACCOUNT');
  }
  return {host: `${account}.r2.cloudflarestorage.com`, scheme: 'https', pathPrefix: ''};
}

function credentials(env) {
  const keyId = env?.R2_ACCESS_KEY_ID;
  const secret = env?.R2_SECRET_ACCESS_KEY;
  if (typeof keyId !== 'string' || !/^[A-Za-z0-9]{16,64}$/.test(keyId)) {
    throw reject(503, '对象存储凭据未配置', 'S3_CREDENTIALS');
  }
  if (typeof secret !== 'string' || secret.length < 32 || secret.length > 128) {
    throw reject(503, '对象存储凭据未配置', 'S3_CREDENTIALS');
  }
  return {keyId, secret};
}

function bucketName(env) {
  const bucket = env?.R2_UPLOAD_BUCKET;
  if (typeof bucket !== 'string' || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw reject(503, '对象存储桶未配置', 'S3_BUCKET');
  }
  return bucket;
}

// Object keys are built by the caller from server-side identifiers only. This
// guard is the last check before a key reaches a signature.
export function assertObjectKey(key) {
  if (typeof key !== 'string' || !key || key.length > 900) {
    throw reject(400, '对象键无效', 'OBJECT_KEY');
  }
  if (!/^[A-Za-z0-9!_.*'()/-]+$/.test(key) || key.startsWith('/') || key.includes('..')) {
    throw reject(400, '对象键无效', 'OBJECT_KEY');
  }
  if (key.toLowerCase().startsWith('public/')) {
    throw reject(400, '对象键无效', 'OBJECT_KEY');
  }
  return key;
}

function canonicalQuery(params) {
  return [...params.entries()]
    .map(([k, v]) => [uriEncode(k), uriEncode(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function signingKey(secret, short, scopeRegion = REGION) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, short), scopeRegion), SERVICE), 'aws4_request');
}

function scope(short, scopeRegion = REGION) {
  return `${short}/${scopeRegion}/${SERVICE}/aws4_request`;
}

// Presigned URL. `headers` names the headers the signature covers; the caller
// must send exactly those values or the store rejects the request.
export function presign(env, {method, key, headers = {}, expires = UPLOAD_TTL_SECONDS, now = Date.now(), query = {}}) {
  const verb = String(method || '').toUpperCase();
  if (!PRESIGNABLE.has(verb)) {
    throw reject(400, '预签名只支持 GET 与 PUT', 'PRESIGN_METHOD');
  }
  if (!Number.isInteger(expires) || expires < 1 || expires > 604800) {
    throw reject(400, '签名有效期无效', 'PRESIGN_TTL');
  }
  assertObjectKey(key);

  const {host, scheme} = s3Host(env);
  const bucket = bucketName(env);
  const {keyId, secret} = credentials(env);
  const stamp = amzDate(now);

  // `host` is always covered: a signature that does not name the host can be
  // replayed against another endpoint.
  const covered = [
    ...Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()]),
    ['host', host],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const params = new URLSearchParams({
    'X-Amz-Algorithm': ALGORITHM,
    'X-Amz-Credential': `${keyId}/${scope(stamp.short)}`,
    'X-Amz-Date': stamp.full,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': covered.map(([k]) => k).join(';'),
  });
  for (const [k, v] of Object.entries(query)) params.set(k, v);

  const path = `/${bucket}/${key.split('/').map(uriEncode).join('/')}`;
  const canonicalHeaders = covered.map(([k, v]) => `${k}:${v}\n`).join('');
  const canonicalRequest = [
    verb,
    path,
    canonicalQuery(params),
    canonicalHeaders,
    covered.map(([k]) => k).join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    ALGORITHM,
    stamp.full,
    scope(stamp.short),
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signature = createHmac('sha256', signingKey(secret, stamp.short))
    .update(stringToSign)
    .digest('hex');
  params.set('X-Amz-Signature', signature);

  return {
    url: `${scheme}://${host}${path}?${canonicalQuery(params)}`,
    method: verb,
    // `host` is signed but never returned: the runtime sets it from the URL.
    headers: Object.fromEntries(Object.entries(headers)),
    expiresAt: new Date(now + expires * 1000).toISOString(),
  };
}

// Header-signed request for calls this Worker makes. No expiry parameter: the
// signature is single-use in practice because `now` moves with every call.
export function signRequest(env, {method, key, headers = {}, now = Date.now(), query = {}}) {
  const verb = String(method || '').toUpperCase();
  assertObjectKey(key);
  const {host, scheme} = s3Host(env);
  const bucket = bucketName(env);
  const {keyId, secret} = credentials(env);
  const stamp = amzDate(now);

  const covered = [
    ...Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()]),
    ['host', host],
    ['x-amz-content-sha256', 'UNSIGNED-PAYLOAD'],
    ['x-amz-date', stamp.full],
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const path = `/${bucket}/${key.split('/').map(uriEncode).join('/')}`;
  const canonicalRequest = [
    verb,
    path,
    canonicalQuery(new URLSearchParams(query)),
    covered.map(([k, v]) => `${k}:${v}\n`).join(''),
    covered.map(([k]) => k).join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    ALGORITHM,
    stamp.full,
    scope(stamp.short),
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signature = createHmac('sha256', signingKey(secret, stamp.short))
    .update(stringToSign)
    .digest('hex');

  return {
    url: `${scheme}://${host}${path}${canonicalQuery(new URLSearchParams(query)) ? `?${canonicalQuery(new URLSearchParams(query))}` : ''}`,
    method: verb,
    headers: {
      ...Object.fromEntries(Object.entries(headers)),
      'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
      'x-amz-date': stamp.full,
      Authorization: `${ALGORITHM} Credential=${keyId}/${scope(stamp.short)}, ` +
        `SignedHeaders=${covered.map(([k]) => k).join(';')}, Signature=${signature}`,
    },
  };
}

export {R2_HOST, sha256Hex};
