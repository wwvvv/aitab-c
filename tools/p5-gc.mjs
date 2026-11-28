// Orphan sweep for upload records, run from the host.
//
// The same function the worker calls, invoked here with the local environment so
// a test can expire a record and sweep without a scheduled trigger. Environment
// comes from .dev.vars, which holds the loopback database URL and the stand-in
// credentials.
//
// Usage: node tools/p5-gc.mjs [--grace-ms 60000] [--limit 50] [--dry-run] [--db postgres://...]
import {readFileSync} from 'node:fs';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? fallback : argv[i + 1];
};
const has = (name) => argv.includes(`--${name}`);

function loadVars(path) {
  const out = {};
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at === -1) continue;
    const value = trimmed.slice(at + 1).trim();
    // .dev.vars may quote a value; wrangler strips the quotes, so a host-side
    // reader has to strip them too or the URL gains a leading quote character.
    out[trimmed.slice(0, at).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

// The .dev.vars URL names the compose service, which the host cannot resolve.
// Only the host:port is swapped for the published one; the credentials in the
// URL are the ones the container already holds.
const vars = loadVars('runtime/workers/.dev.vars');
const published = (vars.DATABASE_URL_DIRECT || '')
  .replace('@aitab-v3-pg:5432', '@127.0.0.1:15439');

const env = {
  ...vars,
  ...process.env,
  APP_ORIGIN: arg('origin', 'http://127.0.0.1:18287'),
  HYPERDRIVE_DIRECT: {connectionString: arg('db', process.env.DATABASE_URL_DIRECT || published)},
};

const {gcSweep} = await import('../source/workers/src/pg/uploads.mjs');

try {
  const result = await gcSweep(env, {
    graceMs: Number(arg('grace-ms', '60000')),
    limit: Number(arg('limit', '50')),
    dryRun: has('dry-run'),
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(JSON.stringify({error: error.code || error.message}));
  process.exit(1);
}
