import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {checkAccessConfig} from './check-worker-access-config.mjs';

function isLoopback(value) {
  const input = value.trim();
  if (/^(?:\[?::1\]?|localhost|127(?:\.\d+){0,3})(?::\d+)?$/i.test(input)) return true;
  try {
    const host = new URL(input.includes('://') ? input : `https://${input}`).hostname.toLowerCase().replace(/\.$/, '');
    return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || host.startsWith('127.') || /^\[::ffff:7f[0-9a-f]{2}:/.test(host);
  } catch { return false; }
}

export function checkProductionConfig(config) {
  function inspect(value, field) {
    if (typeof value === 'string' && (/<[^<>]+>/.test(value) || isLoopback(value))) throw Error(`生产配置需填写有效值 ${field}`);
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
      if (key === 'ACCESS_JWKS_URL') throw Error(`生产配置禁止 ${field}.${key}`);
      inspect(child, `${field}.${key}`);
    }
  }
  inspect(config, 'config');
  checkAccessConfig(config);
  const namespaces = new Set();
  for (const name of ['RUNTIME_RATE_LIMITER', 'PUBLIC_PROXY_LIMITER']) {
    const bindings = (config.ratelimits ?? []).filter(binding => binding.name === name);
    const id = bindings[0]?.namespace_id;
    if (bindings.length !== 1 || typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || namespaces.has(id)) {
      throw Error(`生产限流绑定 ${name} 需要独立的十进制 namespace_id`);
    }
    namespaces.add(id);
  }
  for (const key of ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD_TAG']) {
    if (!config.vars?.[key]?.trim()) throw Error(`生产配置缺少 ${key}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? new URL('../source/workers/wrangler.production.jsonc', import.meta.url);
  checkProductionConfig(JSON.parse(await readFile(file, 'utf8')));
  console.log('Production configuration passed.');
}
