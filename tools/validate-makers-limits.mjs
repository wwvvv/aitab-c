import {readdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateMakersPublicDir} from './lib/makers-limits.mjs';

function defaultRepoRoot() {
  return fileURLToPath(new URL('..', import.meta.url));
}

function latestDeployDir(repoRoot) {
  const root = path.join(repoRoot, 'artifacts/deploy');
  try {
    const entries = readdirSync(root)
      .map((name) => ({name, full: path.join(root, name)}))
      .filter((item) => statSync(item.full).isDirectory() && statSync(path.join(item.full, 'web-public')).isDirectory())
      .sort((a, b) => statSync(b.full).mtimeMs - statSync(a.full).mtimeMs);
    return entries[0]?.full || null;
  } catch {
    return null;
  }
}

const repoRoot = defaultRepoRoot();
const requested = process.argv[2];
const releaseDir = requested
  ? path.resolve(requested)
  : latestDeployDir(repoRoot);

if (!releaseDir) {
  console.error('找不到 artifacts/deploy 下的 web-public，请先运行 tools/build-deploy-assets.mjs，或传入发布目录。');
  process.exitCode = 1;
} else {
  const webPublic = path.join(releaseDir, 'web-public');
  const result = await validateMakersPublicDir(webPublic);
  let knownLarge = [];
  try {
    knownLarge = JSON.parse(readFileSync(path.join(releaseDir, 'large-assets.json'), 'utf8'));
  } catch {
    knownLarge = [];
  }
  const payload = {
    ok: result.ok,
    releaseDir,
    fileCount: result.fileCount,
    includedCount: result.includedCount,
    oversized: result.oversized,
    knownLargeAssets: knownLarge,
    issues: result.issues,
    note: '超限文件不会打进 Makers 发布包，继续走现有动态网关。本命令不上传、不部署。',
  };
  console.log(JSON.stringify(payload, null, 2));
  if (!result.ok) process.exitCode = 1;
}
