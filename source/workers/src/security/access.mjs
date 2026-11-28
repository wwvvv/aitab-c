// Cloudflare Access assertion verification for open.aitab.de.
//
// The header is the only accepted identity source. Every step below is required;
// any miss rejects the request. After the JWT checks pass, the AiTab RBAC layer
// maps `email` to an administrator account and role.
const HEADER = 'Cf-Access-Jwt-Assertion';
const CLOCK_SKEW_SECONDS = 60;
const CERTS_CACHE_MS = 5 * 60 * 1000;

let certsCache = {teamDomain: null, keys: new Map(), fetchedAt: 0};

export const accessDenied = (reason = '请求被拒绝') =>
  Object.assign(new Error(reason), {status: 403, code: 'ACCESS_DENIED'});

function base64UrlToBytes(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), '='));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeSegment(segment) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
}

async function publicCerts(teamDomain, fetcher = fetch) {
  const now = Date.now();
  if (certsCache.teamDomain === teamDomain && now - certsCache.fetchedAt < CERTS_CACHE_MS) {
    return certsCache.keys;
  }
  const response = await fetcher(`https://${teamDomain}/cdn-cgi/access/certs`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw accessDenied('Access 证书不可获取');
  const body = await response.json();
  const keys = new Map();
  for (const jwk of body.keys || []) {
    if (jwk.kid) keys.set(jwk.kid, jwk);
  }
  certsCache = {teamDomain, keys, fetchedAt: now};
  return keys;
}

async function verifySignature(header, payload, signature, jwk) {
  const key = await crypto.subtle.importKey(
    'jwk',
    {kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true},
    {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'},
    false,
    ['verify'],
  );
  const data = new TextEncoder().encode(`${header}.${payload}`);
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlToBytes(signature), data);
}

// Returns the verified claims. Throws accessDenied on any failure.
export async function verifyAccessJwt({request, env, fetcher = fetch}) {
  const teamDomain = env?.ACCESS_TEAM_DOMAIN;
  const expectedAud = env?.ACCESS_AUD_TAG;
  if (!teamDomain || !expectedAud) throw accessDenied('Access 未配置');

  const token = request.headers.get(HEADER);
  if (!token) throw accessDenied();

  const parts = token.split('.');
  if (parts.length !== 3) throw accessDenied();
  const [headerB64, payloadB64, signatureB64] = parts;

  let header;
  let claims;
  try {
    header = decodeSegment(headerB64);
    claims = decodeSegment(payloadB64);
  } catch {
    throw accessDenied();
  }

  // RS256 only: no `none`, no symmetric algorithms.
  if (header.alg !== 'RS256') throw accessDenied();
  if (!header.kid) throw accessDenied();

  const keys = await publicCerts(teamDomain, fetcher);
  const jwk = keys.get(header.kid);
  if (!jwk) throw accessDenied('Access 密钥未知');

  const signatureOk = await verifySignature(headerB64, payloadB64, signatureB64, jwk);
  if (!signatureOk) throw accessDenied();

  const now = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SECONDS < now) throw accessDenied();
  if (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf - CLOCK_SKEW_SECONDS > now)) throw accessDenied();

  const issuer = String(claims.iss || '');
  if (issuer !== `https://${teamDomain}`) throw accessDenied();

  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(expectedAud)) throw accessDenied();

  if (typeof claims.email !== 'string' || !claims.email) throw accessDenied();
  return claims;
}

export function resetCertsCache() {
  certsCache = {teamDomain: null, keys: new Map(), fetchedAt: 0};
}
