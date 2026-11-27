import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  buildDeployAssets,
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
const policy = await loadPolicy(root);
const rebuildWorkers = process.argv.includes('--rebuild-workers');
const skipValidate = process.argv.includes('--skip-validate');

const result = await buildDeployAssets({
  root,
  workersDir: arg('--workers-dir', path.join(root, 'artifacts/workers')),
  outputRoot: arg('--out', path.join(root, 'artifacts/deploy')),
  releaseId: arg('--release-id'),
  policy,
  rebuildWorkers,
  runWorkersBuild: () => new Promise((resolve, reject) => {
    const script = path.join(root, 'tools/build-workers.mjs');
    const child = spawn(process.execPath, [script], {cwd: root, stdio: 'inherit', env: process.env});
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error('build-workers.mjs 退出码 ' + code)));
  }),
});

if (!skipValidate) {
  const wranglerText = await readFile(path.join(root, 'source/workers/wrangler.jsonc'), 'utf8');
  const checked = await validateRelease({releaseDir: result.releaseDir, policy, wranglerText});
  if (!checked.ok) {
    console.error(JSON.stringify({ok: false, releaseId: result.releaseId, issues: checked.issues}, null, 2));
    process.exit(1);
  }
}

console.log(JSON.stringify({
  ok: true,
  releaseId: result.releaseId,
  releaseDir: result.releaseDir,
  counts: result.manifest.counts,
  reusedExistingWorkersBuild: result.manifest.source.reusedExistingWorkersBuild,
}, null, 2));
