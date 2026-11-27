import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {
  applyIsBlockedReason,
  buildPublishPlan,
  defaultRepoRoot,
  writePublishPlan,
} from './lib/deploy-assets.mjs';

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] || fallback;
}

const apply = process.argv.includes('--apply');
const root = path.resolve(arg('--root', defaultRepoRoot()));
const releaseDir = path.resolve(arg('--release-dir', ''));
if (!arg('--release-dir', '')) {
  console.error('需要 --release-dir <artifacts/deploy/<release-id>>');
  process.exit(2);
}

const manifest = JSON.parse(await readFile(path.join(releaseDir, 'manifest.json'), 'utf8'));
const plan = buildPublishPlan({releaseDir, manifest, env: process.env, apply: false});

if (apply) {
  const message = applyIsBlockedReason();
  const blocked = {
    ok: false,
    applyAttempted: true,
    uploaded: false,
    reason: message,
    target: plan.target,
    fileCount: plan.fileCount,
    totalBytes: plan.totalBytes,
  };
  console.error(JSON.stringify(blocked, null, 2));
  process.exit(2);
}

const planFile = await writePublishPlan(releaseDir, plan);
console.log(JSON.stringify({
  ok: true,
  mode: 'dry-run',
  planFile,
  target: plan.target,
  releaseId: plan.releaseId,
  fileCount: plan.fileCount,
  totalBytes: plan.totalBytes,
  sitePublicFiles: plan.notUploaded.sitePublic.files?.length || 0,
  largeAssetsSkipped: Object.keys(plan.notUploaded.largeAssets).length,
  rollback: plan.rollback,
  sample: plan.operations.slice(0, 8).map(({path, size, cacheControl, key}) => ({path, size, cacheControl, key})),
}, null, 2));
void root;
