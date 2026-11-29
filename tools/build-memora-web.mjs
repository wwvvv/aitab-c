import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'source/apps/memora/web');
const artifacts = path.join(root, 'artifacts');
const output = path.resolve(process.env.AITAB_MEMORA_OUTPUT || path.join(artifacts, 'memora-web'));
await mkdir(artifacts, { recursive: true });
const work = await mkdtemp(path.join(artifacts, '.memora-build-'));
const project = path.join(work, 'web');
const env = { ...process.env, NUXT_PUBLIC_AITAB_MODE: 'true', NUXT_APP_BASE_URL: '/memora/' };
let completed = false;
function pnpm(args) {
  const windows = process.platform === 'win32';
  const command = windows ? process.execPath : 'corepack';
  const prefix = windows ? [path.join(path.dirname(process.execPath), 'node_modules/corepack/dist/corepack.js')] : [];
  const result = spawnSync(command, [...prefix, 'pnpm', ...args], { cwd: project, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} failed (${result.status})`);
}
try {
  await cp(source, project, { recursive: true, filter: (entry) => !['node_modules', '.nuxt', '.output', 'dist', '.git'].includes(path.basename(entry)) });
  pnpm(['--version']);
  pnpm(['install', '--frozen-lockfile']);
  pnpm(['run', 'build:deps']);
  pnpm(['run', 'generate']);
  const stage = path.join(artifacts, `memora-web-build-${Date.now()}`);
  await rename(path.join(project, '.output/public'), stage);
  const upstream = JSON.parse(await readFile(path.join(root, 'source/apps/memora/UPSTREAM.json'), 'utf8'));
  const reused = [
    'app/components/masonry/Root.vue', 'app/components/masonry/StableWall.vue',
    'app/components/masonry/LazyItem.vue', 'app/components/masonry/Item.vue',
    'app/components/masonry/item/Photo.vue', 'app/components/masonry/item/Header.vue',
    'app/components/photo/Viewer.vue', 'app/components/photo/ProgressiveImage.vue',
    'app/components/photo/GalleryThumbnail.vue', 'app/components/photo/LoadingIndicator.vue',
    'app/components/ui/ThumbImage.vue',
  ];
  const changed = [
    'app/app.vue', 'app/components/OriginalApp.vue', 'app/components/AitabApp.vue',
    'app/components/AitabAlbums.vue', 'app/utils/aitab-gallery.mjs',
    'app/components/masonry/Root.vue', 'app/components/masonry/item/Photo.vue',
    'app/components/masonry/item/Header.vue', 'app/components/photo/Viewer.vue',
    'app/middleware/setup.global.ts',
  ];
  const hashes = async (paths) => Promise.all(paths.map(async (file) => ({
    path: `source/apps/memora/web/${file}`,
    sha256: createHash('sha256').update(await readFile(path.join(project, file))).digest('hex'),
  })));
  await writeFile(path.join(stage, 'provenance.json'), JSON.stringify({
    repository: upstream.repository, revision: upstream.revision,
    compiledReusedSources: await hashes(reused), adaptersAndChangedSources: await hashes(changed),
    adaptedAlbumSource: await hashes(['app/pages/albums/index.vue']),
    albumReuse: 'AitabAlbums.vue adapts the stacked-card transforms and styling from app/pages/albums/index.vue; the upstream page itself is not rendered.',
    excludedFeatures: upstream.aitabPort.excludedFeatures,
  }, null, 2) + '\n');
  await mkdir(path.dirname(output), {recursive:true});
  try { await rename(output, `${output}-previous-${Date.now()}`); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await rename(stage, output);
  console.log(`Generated ${path.relative(root,output)}`);
  completed = true;
} finally {
  if (completed) await rm(work, { recursive: true, force: true });
  else console.error(`Build workspace retained: ${work}`);
}
