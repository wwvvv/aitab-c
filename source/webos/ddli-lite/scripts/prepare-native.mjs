// Reuse the audited renderer in a disposable, network-disabled container. Only
// the three existing origin seams change in a COPY, never the original inputs.
// Current-source mode also forwards the component flag in the tool COPY.
import assert from 'node:assert/strict'
import { readFile, realpath, lstat, readdir, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { spawnSync, execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { nativeInputPlan, nativeRelative, deliveryRequests, sha256, rendererCopy } from '../../ddli-makers/native-delivery-policy.mjs'
import { nodeImage } from '../../ddli-runtime/production-core-policy.mjs'

const markers = Object.freeze({
  'probe/native-template-boot.mjs': "export const templateDeliveryEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'probe/native-reviewed-wallpaper.mjs': "export const reviewedWallpaperEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'probe/serve.mjs': 'const NATIVE_PAYLOAD_AUTH_ORIGINS = new Set(["http://127.0.0.1:18128","https://web.ddli.cn"])',
})
export function liteOrigin(value, { allowTestOrigin = false } = {}) {
  const url = new URL(value)
  assert.equal(url.origin, value, 'EXACT_ORIGIN_REQUIRED')
  assert.ok(!url.username && !url.password, 'ORIGIN_CREDENTIALS_REJECTED')
  assert.ok(url.protocol === 'https:' || value === 'http://127.0.0.1:18138' ||
    (allowTestOrigin === true && value === 'http://127.0.0.1:18139'), 'HTTPS_OR_LITE_LOOPBACK_REQUIRED')
  return value
}
export function liteRendererCopy(target, bytes, origin, options = {}) {
  liteOrigin(origin, options)
  if (!['http://127.0.0.1:18138', 'http://127.0.0.1:18139'].includes(origin)) return rendererCopy(target, bytes, origin)
  const marker = markers[target]
  if (!marker) return bytes
  const source = bytes.toString('utf8')
  assert.equal(source.split(marker).length, 2, 'RENDERER_ORIGIN_SEAM_CHANGED')
  const replacement = target === 'probe/serve.mjs'
    ? marker.replace('new Set([', 'new Set([' + JSON.stringify(origin) + ',')
    : marker.replace('origin=>', 'origin=>origin===' + JSON.stringify(origin) + '||')
  return Buffer.from(source.replace(marker, replacement))
}
async function sourceFile(root, relative) {
  nativeRelative(relative)
  const file = path.resolve(root, relative)
  assert.equal(await realpath(file), file, 'INDIRECT_SOURCE')
  assert.ok(file.startsWith(root + path.sep), 'OUTSIDE_SOURCE')
  assert.ok((await lstat(file)).isFile(), 'SOURCE_NOT_FILE')
  return readFile(file)
}
const sourceImage = 'sha256:72bc4ed2c6f6b514268d170038618831d093134a35be50f6ce66bf1c0d9aeb5e'
const componentsSource = 'webos/itab-probe/native-components-contract.mjs'
const componentsTarget = 'probe/native-components-contract.mjs'
const docker = args => {
  const result = spawnSync('docker', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 1000000 })
  assert.equal(result.status, 0, 'DOCKER_' + args[0].toUpperCase() + '_FAILED')
  return result.stdout.trim()
}
async function inventory(root, relative = '') {
  const files = []
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const name = relative ? relative + '/' + entry.name : entry.name
    nativeRelative(name)
    assert.ok(!entry.isSymbolicLink(), 'INDIRECT_SOURCE')
    if (entry.isDirectory()) files.push(...await inventory(root, name))
    else { assert.ok(entry.isFile(), 'SOURCE_NOT_FILE'); files.push(name) }
  }
  return files.sort()
}
// Exported seam for synthetic, no-Docker tests. The caller must supply a fresh
// task directory; this function never restores or writes the canonical sources.
export async function currentSourceSnapshot(root, stage, manifest, { runDocker = docker } = {}) {
  root = await realpath(root); stage = await realpath(stage)
  const plan = nativeInputPlan(manifest)
  assert.equal(manifest.image, sourceImage, 'UNLOCKED_SOURCE_IMAGE')
  for (const target of Object.keys(markers)) assert.ok(plan.some(item => item.target === target), 'ORIGIN_SEAM_MISSING')
  const snapshot = path.join(stage, 'source-staging')
  await mkdir(snapshot) // Deliberately non-recursive: never overwrite a snapshot.
  await mkdir(path.join(snapshot, 'site'))
  const cidfile = path.join(stage, 'source.cid')
  let container
  try {
    container = await runDocker(['create', '--cidfile', cidfile, '--pull', 'never', '--network', 'none', '--entrypoint', '/bin/true', sourceImage])
    assert.match(container, /^[a-f0-9]{64}$/, 'INVALID_SOURCE_CONTAINER')
    await runDocker(['cp', container + ':/site/.', path.join(snapshot, 'site')])
  } finally {
    // A timed-out create may already have created the container. Recover only
    // this invocation's ID, never remove a name that could belong to another run.
    let recorded
    try { recorded = (await readFile(cidfile, 'utf8')).trim() } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (recorded) {
      assert.match(recorded, /^[a-f0-9]{64}$/, 'INVALID_SOURCE_CONTAINER')
      if (container) assert.equal(container, recorded, 'SOURCE_CONTAINER_ID_CHANGED')
      container = recorded
    }
    if (/^[a-f0-9]{64}$/.test(container || '')) await runDocker(['rm', container])
  }
  const originals = plan.filter(item => item.target.startsWith('site/'))
  assert.deepEqual(await inventory(path.join(snapshot, 'site')), originals.map(item => item.target.slice(5)).sort(), 'ORIGINAL_SNAPSHOT_NOT_CLOSED')
  const inputs = [], changedInputs = []
  for (const item of originals) {
    const content = await sourceFile(snapshot, item.target)
    assert.equal(content.length, item.bytes, 'SOURCE_SIZE_CHANGED')
    assert.equal(sha256(content), item.sha256, 'SOURCE_HASH_CHANGED')
    inputs.push({ ...item, content })
  }
  const probes = plan.filter(item => item.target.startsWith('probe/'))
  if (!probes.some(item => item.target === componentsTarget)) probes.push({ source: componentsSource, target: componentsTarget })
  for (const item of probes) {
    const content = await sourceFile(root, item.source)
    assert.ok(content.length <= 6_000_000, 'INVALID_INPUT_SIZE')
    const digest = sha256(content)
    if (digest !== item.sha256 || content.length !== item.bytes) changedInputs.push({ source: item.source, target: item.target,
      oldSha256: item.sha256 ?? null, newSha256: digest, oldBytes: item.bytes ?? null, newBytes: content.length })
    const target = path.join(snapshot, item.target)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, content, { flag: 'wx' })
    inputs.push({ ...item, sha256: digest, bytes: content.length, content })
  }
  const files = inputs.map(({ content, ...item }) => item)
  assert.deepEqual(await inventory(snapshot), files.map(item => item.target).sort(), 'SOURCE_SNAPSHOT_NOT_CLOSED')
  // Resolve the maintained renderer's relative module edges against the exact
  // snapshot, not against the repository (which could mask a missing input).
  const targets = new Set(files.map(item => item.target))
  for (const item of inputs.filter(item => item.target.startsWith('probe/'))) {
    for (const match of item.content.toString('utf8').matchAll(/^(?:import|export)\s+[^;]*?from\s*['"](\.[^'"]+)['"]/gm)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(item.target), match[1]))
      assert.ok(targets.has(target), 'MISSING_SNAPSHOT_MODULE')
    }
  }
  return { snapshot, inputs, changedInputs, files, snapshotSHA256: sha256(JSON.stringify(files)) }
}
export function liteRenderToolCopy(bytes) {
  const source = bytes.toString('utf8'), marker = "env:{PATH:process.env.PATH,NODE_ENV:'production',"
  assert.equal(source.split(marker).length, 2, 'RENDERER_ENV_SEAM_CHANGED')
  return Buffer.from(source.replace(marker, marker + 'DDLI_LITE_COMPONENTS:process.env.DDLI_LITE_COMPONENTS,'))
}
export function nativeCLIOptions(args) {
  assert.ok(args.length >= 2 && args[0] === '--origin', 'INVALID_NATIVE_ARGUMENTS')
  const flags = args.slice(2)
  assert.ok(new Set(flags).size === flags.length && flags.every(flag => ['--current-sources', '--allow-test-origin'].includes(flag)), 'INVALID_NATIVE_ARGUMENTS')
  const options = { currentSources: flags.includes('--current-sources'), allowTestOrigin: flags.includes('--allow-test-origin') }
  liteOrigin(args[1], options)
  return { origin: args[1], options }
}
export async function prepareLiteNative(root, origin, { currentSources = false, allowTestOrigin = false } = {}) {
  assert.equal(typeof currentSources, 'boolean', 'EXPLICIT_CURRENT_SOURCES_REQUIRED')
  const options = { allowTestOrigin }
  root = await realpath(root); liteOrigin(origin, options)
  const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + root.replaceAll('\\', '/'), ...args], { cwd: root, windowsHide: true, maxBuffer: 16000000 })
  const head = git('rev-parse', 'HEAD').toString().trim(), index = sha256(git('diff', '--cached', '--binary'))
  const manifestPath = 'webos/ddli-runtime/.artifacts/payload-delivery/build-latest.json'
  const bytes = await readFile(path.join(root, manifestPath))
  const evidence = JSON.parse(await readFile(path.join(root, 'docs/ddli/PAYLOAD_LAUNCH_EVIDENCE.json'), 'utf8'))
  assert.ok(Object.values(evidence.evidence).some(item => item.sha256 === sha256(bytes)), 'UNBOUND_SOURCE_MANIFEST')
  const baseline = JSON.parse(bytes), plan = nativeInputPlan(baseline), inputs = []
  const parent = path.join(root, 'webos/ddli-lite/.artifacts/native')
  let stage, snapshot
  async function freshStage() {
    await mkdir(parent, { recursive: true }); assert.equal(await realpath(parent), parent, 'INDIRECT_OUTPUT')
    return mkdtemp(path.join(parent, 'render-'))
  }
  if (currentSources) {
    stage = await freshStage()
    snapshot = await currentSourceSnapshot(root, stage, baseline)
    for (const item of snapshot.inputs) {
      const content = liteRendererCopy(item.target, item.content, origin, options)
      inputs.push({ ...item, content, renderSha256: sha256(content), renderBytes: content.length })
    }
    await writeFile(path.join(stage, 'source-snapshot.json'), JSON.stringify({ schemaVersion: 1, mode: 'current-sources',
      baselineSHA256: sha256(bytes), sourceImage, snapshot: snapshot.snapshot, snapshotSHA256: snapshot.snapshotSHA256,
      changedInputs: snapshot.changedInputs, files: snapshot.files, inheritedPassed: false, renderVerified: false }, null, 2) + '\n', { flag: 'wx' })
  } else for (const item of plan) {
    const original = await sourceFile(root, item.source)
    assert.equal(original.length, item.bytes, 'SOURCE_SIZE_CHANGED')
    assert.equal(sha256(original), item.sha256, 'SOURCE_HASH_CHANGED')
    const content = liteRendererCopy(item.target, original, origin, options)
    inputs.push({ ...item, content, renderSha256: sha256(content), renderBytes: content.length })
  }
  stage ??= await freshStage()
  const context = path.join(stage, 'context'), delivery = path.join(stage, 'delivery')
  await mkdir(delivery); await mkdir(path.join(context, 'tools'), { recursive: true })
  for (const item of inputs) {
    const target = path.join(context, item.target); await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, item.content, { flag: 'wx' })
  }
  const tools = []
  for (const name of ['render-native-delivery.mjs', 'native-response.mjs']) {
    const original = await sourceFile(root, 'webos/ddli-makers/' + name)
    const content = currentSources && name === 'render-native-delivery.mjs' ? liteRenderToolCopy(original) : original
    await writeFile(path.join(context, 'tools', name), content, { flag: 'wx' })
    tools.push({ source: 'webos/ddli-makers/' + name, target: 'tools/' + name,
      sha256: sha256(original), bytes: original.length, renderSha256: sha256(content), renderBytes: content.length })
  }
  await writeFile(path.join(context, 'tools/render-input.json'), JSON.stringify({ schemaVersion: 1, origin, requests: deliveryRequests(plan) }), { flag: 'wx' })
  const container = 'ddli-lite-native-' + path.basename(stage).slice(7).toLowerCase()
  const cidfile = path.join(stage, 'renderer.cid')
  let result
  try {
  result = spawnSync('docker', ['run', '--rm', '--cidfile', cidfile, '--name', container, '--pull', 'never', '--network', 'none',
    ...(currentSources ? ['--env', 'DDLI_LITE_COMPONENTS=1'] : []),
    '--read-only', '--user', 'node', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--memory', '384m', '--cpus', '1', '--pids-limit', '128', '--tmpfs', '/tmp:rw,nosuid,noexec,size=16m',
    '--mount', `type=bind,source=${path.join(context, 'site')},target=/site,readonly`,
    '--mount', `type=bind,source=${path.join(context, 'probe')},target=/probe,readonly`,
    '--mount', `type=bind,source=${path.join(context, 'tools')},target=/tools,readonly`,
    '--mount', `type=bind,source=${delivery},target=/out`, nodeImage, 'node', '/tools/render-native-delivery.mjs'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 1000000 })
  } finally {
    // Only an ID written by this fresh invocation can be removed, never a
    // pre-existing container that happens to have the same name.
    let id
    try { id = (await readFile(cidfile, 'utf8')).trim() } catch (error) { if (error.code !== 'ENOENT') throw error }
    if (id) {
      assert.match(id, /^[a-f0-9]{64}$/, 'INVALID_RENDERER_CONTAINER')
      const remaining = docker(['ps', '-aq', '--no-trunc', '--filter', 'id=' + id])
      if (remaining) { assert.equal(remaining, id, 'UNOWNED_RENDERER_CONTAINER'); docker(['rm', '-f', id]) }
    }
  }
  await writeFile(path.join(stage, 'render.log'), (result.stdout || '') + (result.stderr || ''), { flag: 'wx' })
  assert.equal(result.status, 0, 'NATIVE_RENDER_FAILED')
  const rendered = JSON.parse(await readFile(path.join(delivery, 'native-delivery.json'), 'utf8'))
  assert.equal(rendered.passed, true); assert.equal(rendered.origin, origin)
  assert.equal(rendered.staticFiles, 590); assert.equal(rendered.bootVariants, 2)
  for (const item of inputs) {
    const original = currentSources && item.target.startsWith('site/')
      ? await sourceFile(snapshot.snapshot, item.target) : await sourceFile(root, item.source)
    assert.equal(sha256(original), item.sha256, 'SOURCE_CHANGED_DURING_RENDER')
    if (currentSources) assert.equal(sha256(await sourceFile(snapshot.snapshot, item.target)), item.sha256, 'SNAPSHOT_CHANGED_DURING_RENDER')
    assert.equal(sha256(await sourceFile(context, item.target)), item.renderSha256, 'RENDER_INPUT_CHANGED')
  }
  for (const item of tools) {
    assert.equal(sha256(await sourceFile(root, item.source)), item.sha256, 'TOOL_CHANGED_DURING_RENDER')
    assert.equal(sha256(await sourceFile(context, item.target)), item.renderSha256, 'RENDER_TOOL_CHANGED')
  }
  if (currentSources) assert.deepEqual(await inventory(snapshot.snapshot), snapshot.files.map(item => item.target).sort(), 'SOURCE_SNAPSHOT_NOT_CLOSED')
  assert.equal(git('rev-parse', 'HEAD').toString().trim(), head, 'HEAD_CHANGED')
  assert.equal(sha256(git('diff', '--cached', '--binary')), index, 'INDEX_CHANGED')
  const remaining = spawnSync('docker', ['ps', '-aq', '--filter', 'name=^/' + container + '$'], { encoding: 'utf8', windowsHide: true })
  assert.equal(remaining.status, 0); assert.equal(remaining.stdout.trim(), '', 'RENDERER_CONTAINER_REMAINS')
  const report = { date: new Date().toISOString(), head, origin, sourceManifest: manifestPath, sourceManifestSHA256: sha256(bytes),
    mode: currentSources ? 'current-sources' : 'strict-baseline', inheritedPassed: false, tools,
    ...(currentSources ? { baselineSHA256: sha256(bytes), sourceImage, sourceSnapshot: path.join(stage, 'source-snapshot.json'),
      snapshotSHA256: snapshot.snapshotSHA256, changedInputs: snapshot.changedInputs } : {}),
    originalFiles: 583, originalInputsUnchanged: true, staticFiles: rendered.staticFiles, bootVariants: rendered.bootVariants,
    originOverlays: inputs.filter(item => item.sha256 !== item.renderSha256).map(item => item.source),
    inputs: inputs.map(({ content, ...item }) => item), containerRemoved: true, browserVerified: false, cloudVerified: false,
    deploymentReady: false, delivery }
  await writeFile(path.join(stage, 'manifest.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  return { directory: delivery, originalFiles: 583, staticFiles: rendered.staticFiles, origin, deploymentReady: false }
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const { origin, options } = nativeCLIOptions(process.argv.slice(2))
    console.log(JSON.stringify(await prepareLiteNative(fileURLToPath(new URL('../../../', import.meta.url)), origin, options)))
  } catch (error) {
    const reason = String(error.message || '').split('\n')[0]
    console.error(JSON.stringify({ passed: false, reason: /^[A-Z_]+$/.test(reason) ? reason : 'NATIVE_PREPARATION_FAILED' }))
    process.exitCode = 1
  }
}
