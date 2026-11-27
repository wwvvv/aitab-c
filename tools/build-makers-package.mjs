import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateMakersPublicDir} from './lib/makers-limits.mjs';

function repoRoot() {
  return fileURLToPath(new URL('..', import.meta.url));
}

function latestDeployDir(root) {
  const base = path.join(root, 'artifacts/deploy');
  const entries = readdirSync(base)
    .map((name) => ({name, full: path.join(base, name)}))
    .filter((item) => {
      try {
        return statSync(item.full).isDirectory() && statSync(path.join(item.full, 'web-public')).isDirectory();
      } catch {
        return false;
      }
    })
    .sort((a, b) => statSync(b.full).mtimeMs - statSync(a.full).mtimeMs);
  if (!entries.length) throw new Error('找不到 artifacts/deploy 下的 web-public，请先运行 tools/build-deploy-assets.mjs');
  return entries[0].full;
}

const root = repoRoot();
const releaseDir = process.argv[2] ? path.resolve(process.argv[2]) : latestDeployDir(root);
const webPublic = path.join(releaseDir, 'web-public');
const staging = path.join(root, 'artifacts/makers-publish');
const result = await validateMakersPublicDir(webPublic);
if (!result.ok) {
  console.error(result.issues.join('\n'));
  process.exitCode = 1;
} else {
  await rm(staging, {recursive: true, force: true});
  await mkdir(path.join(staging, 'public'), {recursive: true});
  const oversizedPaths = new Set(result.oversized.map((item) => item.path));
  for (const file of result.files) {
    if (oversizedPaths.has(file.urlPath)) continue;
    const target = path.join(staging, 'public', file.relative);
    await mkdir(path.dirname(target), {recursive: true});
    await cp(file.fullPath, target);
  }
  await cp(path.join(root, 'source/makers/edge-functions'), path.join(staging, 'edge-functions'), {recursive: true});
  await cp(path.join(root, 'source/makers/edgeone.json'), path.join(staging, 'edgeone.json'));
  const record = {
    kind: 'aitab-makers-package',
    disclaimer: '本地预发布目录，不是云端部署。未经批准不要执行 edgeone makers deploy / link。',
    deployable: false,
    sourceRelease: releaseDir,
    includedCount: result.includedCount,
    oversizedExcluded: result.oversized,
    builtAt: new Date().toISOString(),
  };
  await writeFile(path.join(staging, 'package-record.json'), `${JSON.stringify(record, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    staging,
    includedCount: result.includedCount,
    oversizedExcluded: result.oversized,
    note: '只生成本地目录，未调用 EdgeOne，也未上传文件。',
  }, null, 2));
}
