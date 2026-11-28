// File-service maintenance from the host: sweep candidates, reconcile metadata
// against the object store, reclaim one file.
//
// The worker exposes none of this. Collection deletes bytes, so it runs from an
// explicit command with an operator's eye on the output, not from a route a
// browser could reach.
//
// Usage:
//   node tools/p6-files.mjs sweep [--limit 50] [--dry-run]
//   node tools/p6-files.mjs reconcile [--limit 50]
//   node tools/p6-files.mjs reclaim --id <fileId> [--dry-run]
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
    out[trimmed.slice(0, at).trim()] = /^([\"']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

const vars = loadVars('runtime/workers/.dev.vars');
const published = (vars.DATABASE_URL_DIRECT || '')
  .replace('@aitab-v3-pg:5432', '@127.0.0.1:15439');

const env = {
  ...vars,
  ...process.env,
  APP_ORIGIN: arg('origin', 'http://127.0.0.1:18287'),
  HYPERDRIVE_DIRECT: {connectionString: arg('db', process.env.DATABASE_URL_DIRECT || published)},
};

const {sweepFiles, reconcileBatch, reclaimFile} = await import('../source/workers/src/pg/files-service.mjs');

const command = argv[0] || 'sweep';

try {
  let result;
  if (command === 'sweep') {
    result = await sweepFiles(env, {limit: Number(arg('limit', '50')), dryRun: has('dry-run')});
  } else if (command === 'reconcile') {
    result = await reconcileBatch(env, {limit: Number(arg('limit', '50'))});
  } else if (command === 'reclaim') {
    const id = arg('id', '');
    if (!id) throw new Error('缺少 --id');
    result = await reclaimFile(env, {fileId: id, dryRun: has('dry-run')});
  } else {
    throw new Error(`未知子命令：${command}`);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(JSON.stringify({error: error.code || error.message}));
  process.exit(1);
}
