// Password hashing: Argon2id with parameters fixed at P2.
//
// m=19456 KiB (19 MiB), t=2, p=1 targets 50-100 ms. Implementation is pure JS
// because workerd refuses runtime WebAssembly compilation, so a wasm-backed
// hasher throws "Wasm code generation disallowed by embedder".
//
// The stored value is a PHC string, so a later parameter bump is applied
// transparently on the next successful login without changing the password.
import {argon2id} from '@noble/hashes/argon2.js';

export const ARGON2 = Object.freeze({
  algorithm: 'argon2id',
  memorySize: 19456,
  iterations: 2,
  parallelism: 1,
  hashLength: 32,
  saltLength: 16,
});

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '';
    out += i + 2 < bytes.length ? B64[c & 63] : '';
  }
  return out;
}

function fromBase64(text) {
  const clean = text.replace(/=+$/, '');
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = B64.indexOf(char);
    if (value === -1) throw new Error('BAD_BASE64');
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

const reject = () => Object.assign(new Error('请求被拒绝'), {status: 400});

function randomSalt() {
  const bytes = new Uint8Array(ARGON2.saltLength);
  crypto.getRandomValues(bytes);
  return bytes;
}

function derive(password, salt) {
  return argon2id(new TextEncoder().encode(password), salt, {
    t: ARGON2.iterations,
    m: ARGON2.memorySize,
    p: ARGON2.parallelism,
    dkLen: ARGON2.hashLength,
  });
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || !password) throw reject();
  const salt = randomSalt();
  const digest = derive(password, salt);
  const params = `m=${ARGON2.memorySize},t=${ARGON2.iterations},p=${ARGON2.parallelism}`;
  return `$argon2id$v=19$${params}$${toBase64(salt)}$${toBase64(digest)}`;
}

function parse(stored) {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!match) return null;
  return {
    m: Number(match[1]),
    t: Number(match[2]),
    p: Number(match[3]),
    salt: fromBase64(match[4]),
    digest: fromBase64(match[5]),
  };
}

// Constant-time comparison: no early exit on the first differing byte.
function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left[i] ^ right[i];
  return diff === 0;
}

// A malformed or truncated stored value is a verification failure, never a
// thrown stack trace to the caller.
export async function verifyPassword(stored, password) {
  if (typeof stored !== 'string' || typeof password !== 'string' || !password) return false;
  const parsed = parse(stored);
  if (!parsed) return false;
  try {
    const digest = argon2id(new TextEncoder().encode(password), parsed.salt, {
      t: parsed.t,
      m: parsed.m,
      p: parsed.p,
      dkLen: parsed.digest.length,
    });
    return equalBytes(digest, parsed.digest);
  } catch {
    return false;
  }
}

export function needsRehash(stored) {
  const parsed = typeof stored === 'string' ? parse(stored) : null;
  if (!parsed) return true;
  return (
    parsed.m < ARGON2.memorySize ||
    parsed.t < ARGON2.iterations ||
    parsed.p < ARGON2.parallelism
  );
}
