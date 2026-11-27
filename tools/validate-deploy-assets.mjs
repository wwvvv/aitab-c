import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {
  loadPolicy,
  defaultRepoRoot,
  validateRelease,
} from './lib/deploy-assets.mjs';

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] || fallback;
}

const root = path.resolve(arg('--root', defaultRepoRoot()));
const releaseDir = path.resolve(arg('--release-dir', ''));
if (!arg('--release-dir', '')) {
  console.error('需要 --release-dir <artifacts/deploy/<release-id>>');
  process.exit(2);
}
const policy = await loadPolicy(root);
const wranglerText = await readFile(path.join(root, 'source/workers/wrangler.jsonc'), 'utf8');
const result = await validateRelease({releaseDir, policy, wranglerText});
console.log(JSON.stringify({
  ok: result.ok,
  releaseId: result.manifest?.releaseId,
  fileCount: result.fileCount,
  issueCount: result.issues.length,
  issues: result.issues,
}, null, 2));
process.exit(result.ok ? 0 : 1);
