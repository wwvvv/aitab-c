import {createHmac, timingSafeEqual} from 'node:crypto';

const AUDIENCE = 'aitab-runtime-rate-limit-v1';
export const RUNTIME_SERVICE_PROOF_TTL_MS = 15 * 60 * 1000;
const proofError = () => Object.assign(new Error('运行凭证无效或已过期'), {status: 401, code: 'RUNTIME_PROOF_INVALID'});

function keyFor(env) {
  if (typeof env?.CSRF_SECRET !== 'string' || env.CSRF_SECRET.length < 32) {
    throw Object.assign(new Error('运行凭证服务未配置'), {status:503, code:'RUNTIME_PROOF_UNAVAILABLE'});
  }
  return createHmac('sha256', env.CSRF_SECRET).update(AUDIENCE).digest();
}
function encode(value) { return Buffer.from(JSON.stringify(value)).toString('base64url'); }
export function signRuntimeServiceProof(env,{appId,sessionId,releaseId,scope='published'},now=Date.now()) {
  if(typeof env?.CSRF_SECRET!=='string'||env.CSRF_SECRET.length<32)return null;
  if(![appId,sessionId,releaseId].every(x=>typeof x==='string'&&x.length)||scope!=='published')throw proofError();
  const payload={aud:AUDIENCE,appId,sessionId,releaseId,scope,iat:now,exp:now+RUNTIME_SERVICE_PROOF_TTL_MS};
  const token = encode(payload);
  const signature = createHmac('sha256', keyFor(env)).update(token).digest('base64url');
  return `${token}.${signature}`;
}

export function verifyRuntimeServiceProof(env, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot < 1 || token.indexOf('.', dot + 1) !== -1) return null;
  try {
    const key = keyFor(env);
    const expected = createHmac('sha256', key).update(token.slice(0,dot)).digest();
    const supplied = Buffer.from(token.slice(dot+1), 'base64url');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
    const value = JSON.parse(Buffer.from(token.slice(0,dot), 'base64url').toString('utf8'));
    if (value.aud !== AUDIENCE || value.scope !== 'published' || ![value.appId,value.sessionId,value.releaseId].every(x => typeof x==='string' && x.length) ||
        !Number.isSafeInteger(value.iat) || !Number.isSafeInteger(value.exp) || value.iat > now ||
        value.exp <= now || value.exp-value.iat !== RUNTIME_SERVICE_PROOF_TTL_MS) return null;
    return {appId:value.appId,sessionId:value.sessionId,releaseId:value.releaseId,scope:value.scope,expiresAt:value.exp};
  } catch { return null; }
}
