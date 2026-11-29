import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, realpath } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { prepareItab2331 } from '../../../../tools/prepare-itab-2331.mjs'
import { componentTransportModulePath, adaptItabComponentTransport } from '../src/itab-2331-components.mjs'
import { currentSourceSnapshot, liteOrigin, liteRendererCopy, liteRenderToolCopy, nativeCLIOptions, prepareLiteNative } from '../scripts/prepare-native.mjs'
import { sha256, deliveryRequests, runtimeAssets } from '../../ddli-makers/native-delivery-policy.mjs'

const image = 'sha256:72bc4ed2c6f6b514268d170038618831d093134a35be50f6ce66bf1c0d9aeb5e'
const id = 'a'.repeat(64)
const seams = {
  'native-template-boot.mjs': "export const templateDeliveryEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'native-reviewed-wallpaper.mjs': "export const reviewedWallpaperEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'serve.mjs': 'const NATIVE_PAYLOAD_AUTH_ORIGINS = new Set(["http://127.0.0.1:18128","https://web.ddli.cn"])',
}
async function emit(root, name, content) {
  const target = path.join(root, name)
  await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, content)
}
async function fixture(t, fault) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'ddli-current-source-')))
  t.after(async () => {
    assert.ok(path.basename(root).startsWith('ddli-current-source-'))
    assert.equal(path.dirname(root), await realpath(tmpdir()))
    await rm(root, { recursive: true, force: true })
  })
  const stage = path.join(root, 'task'); await mkdir(stage)
  const manifest = { passed: true, originalFiles: 583, image, files: [] }, calls = []
  for (let n = 0; n < 583; n++) {
    const name = n === 0 ? 'index.html' : `chunks/file-${n}.js`, content = Buffer.from('original-' + n)
    manifest.files.push({ source: 'iTab新标签页/' + name, target: 'site/' + name, bytes: content.length, sha256: sha256(content) })
  }
  for (const [name, content] of Object.entries(seams)) {
    const source = 'webos/itab-probe/' + name
    manifest.files.push({ source, target: 'probe/' + name, bytes: Buffer.byteLength(content), sha256: sha256(content) })
    await emit(root, source, content + '\n// canonical current source\n')
  }
  await emit(root, 'webos/itab-probe/native-components-contract.mjs', 'export const components = true\n')
  const runDocker = async args => {
    calls.push(args)
    if (args[0] === 'create') {
      if (fault === 'create-timeout') {
        await writeFile(args[2], id)
        throw Error('SYNTHETIC_CREATE_TIMEOUT')
      }
      return id
    }
    if (args[0] === 'cp') {
      assert.equal(args[1], id + ':/site/.')
      if (fault === 'cp') throw Error('SYNTHETIC_COPY_FAILURE')
      for (let n = 0; n < 583; n++) {
        const item = manifest.files[n]
        let content = Buffer.from('original-' + n)
        if (n === 582 && fault === 'hash') content[0] ^= 1
        if (n === 582 && fault === 'size') content = Buffer.concat([content, Buffer.from('!')])
        await emit(args[2], item.target.slice(5), content)
      }
      if (fault === 'extra') await emit(args[2], 'unlisted.js', '// extra')
      return ''
    }
    assert.deepEqual(args, ['rm', id]); return id
  }
  return { root, stage, manifest, calls, runDocker }
}

test('CLI keeps current sources opt-in, and 18139 requires an explicit test gate', () => {
  const origin = 'http://127.0.0.1:18138', testOrigin = 'http://127.0.0.1:18139'
  assert.deepEqual(nativeCLIOptions(['--origin', origin]), { origin, options: { currentSources: false, allowTestOrigin: false } })
  assert.equal(nativeCLIOptions(['--origin', origin, '--current-sources']).options.currentSources, true)
  assert.throws(() => liteOrigin(testOrigin))
  assert.equal(liteOrigin(testOrigin, { allowTestOrigin: true }), testOrigin)
  assert.throws(() => liteOrigin(testOrigin, { allowTestOrigin: 'true' }))
  assert.throws(() => nativeCLIOptions(['--origin', testOrigin, '--current-sources']))
  assert.equal(nativeCLIOptions(['--origin', testOrigin, '--current-sources', '--allow-test-origin']).origin, testOrigin)
  for (const flags of [['--unknown'], ['--current-sources', '--current-sources']])
    assert.throws(() => nativeCLIOptions(['--origin', origin, ...flags]))
  for (const value of ['http://127.0.0.1:18128', 'http://localhost:18139', 'http://127.0.0.1:18140'])
    assert.throws(() => liteOrigin(value, { allowTestOrigin: true }))
})

test('all three origin seams remain exact and single for local, test and HTTPS origins', () => {
  for (const origin of ['http://127.0.0.1:18138', 'http://127.0.0.1:18139', 'https://preview.example.invalid']) {
    for (const [name, seam] of Object.entries(seams)) {
      const bytes = Buffer.from(seam), options = { allowTestOrigin: true }
      assert.ok(liteRendererCopy('probe/' + name, bytes, origin, options).toString().includes(JSON.stringify(origin)))
      assert.equal(bytes.toString(), seam)
      for (const bad of ['changed', seam + seam]) assert.throws(() => liteRendererCopy('probe/' + name, Buffer.from(bad), origin, options), /RENDERER_ORIGIN_SEAM_CHANGED/)
    }
  }
})

test('snapshot uses only locked unstarted image originals plus canonical probes; hashes close', async t => {
  const f = await fixture(t), before = JSON.stringify(f.manifest)
  const result = await currentSourceSnapshot(f.root, f.stage, f.manifest, f)
  assert.deepEqual(f.calls.map(args => args[0]), ['create', 'cp', 'rm'])
  assert.deepEqual(f.calls[0], ['create', '--cidfile', path.join(f.stage, 'source.cid'), '--pull', 'never', '--network', 'none', '--entrypoint', '/bin/true', image])
  assert.equal(JSON.stringify(f.manifest), before)
  assert.equal(result.files.length, 587)
  assert.equal(result.snapshotSHA256, sha256(JSON.stringify(result.files)))
  assert.equal(result.changedInputs.length, 4)
  assert.equal(result.changedInputs.find(item => item.target.endsWith('native-components-contract.mjs')).oldSha256, null)
  for (const item of result.inputs) {
    const bytes = await readFile(path.join(result.snapshot, item.target))
    assert.equal(bytes.length, item.bytes); assert.equal(sha256(bytes), item.sha256)
    if (item.target.startsWith('probe/')) assert.deepEqual(bytes, await readFile(path.join(f.root, item.source)))
  }
  assert.equal(runtimeAssets.length, 7); assert.equal(deliveryRequests(result.files).length, 590)
  await assert.rejects(readFile(path.join(f.root, 'iTab新标签页/index.html')), { code: 'ENOENT' })
  await assert.rejects(currentSourceSnapshot(f.root, f.stage, f.manifest, f), { code: 'EEXIST' })
  assert.equal(f.calls.length, 3)
})

for (const [fault, error] of [['hash', /SOURCE_HASH_CHANGED/], ['size', /SOURCE_SIZE_CHANGED/],
  ['extra', /ORIGINAL_SNAPSHOT_NOT_CLOSED/], ['cp', /SYNTHETIC_COPY_FAILURE/], ['create-timeout', /SYNTHETIC_CREATE_TIMEOUT/]]) {
  test(`source extraction rejects ${fault} and removes only its own container`, async t => {
    const f = await fixture(t, fault)
    await assert.rejects(currentSourceSnapshot(f.root, f.stage, f.manifest, f), error)
    assert.deepEqual(f.calls.at(-1), ['rm', id])
    assert.ok(!f.calls.some(args => ['start', 'run', 'pull'].includes(args[0])))
  })
}

test('canonical relative imports must close inside the snapshot', async t => {
  const f = await fixture(t)
  await emit(f.root, 'webos/itab-probe/native-components-contract.mjs', "import { missing } from './unlisted-module.mjs'\n")
  await assert.rejects(currentSourceSnapshot(f.root, f.stage, f.manifest, f), /MISSING_SNAPSHOT_MODULE/)
  assert.deepEqual(f.calls.at(-1), ['rm', id])
})

test('image and required origin seams cannot drift before extraction', async t => {
  const f = await fixture(t)
  await assert.rejects(currentSourceSnapshot(f.root, f.stage, { ...f.manifest, image: 'mutable:latest' }, f), /UNLOCKED_SOURCE_IMAGE/)
  await assert.rejects(currentSourceSnapshot(f.root, f.stage, { ...f.manifest, files: f.manifest.files.filter(item => !item.target.endsWith('native-template-boot.mjs')) }, f), /ORIGIN_SEAM_MISSING/)
  assert.equal(f.calls.length, 0)
})

test('default preparation still rejects a changed baseline input before creating artifacts', async t => {
  const f = await fixture(t)
  const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + f.root, ...args], { cwd: f.root, windowsHide: true, stdio: 'pipe' })
  git('init'); git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'fixture')
  // Probe first so strict mode fails on canonical drift, not the absent original directory.
  f.manifest.files.sort((a, b) => a.target.localeCompare(b.target))
  const bytes = JSON.stringify(f.manifest)
  await emit(f.root, 'webos/ddli-runtime/.artifacts/payload-delivery/build-latest.json', bytes)
  await emit(f.root, 'docs/ddli/PAYLOAD_LAUNCH_EVIDENCE.json', JSON.stringify({ evidence: { fixture: { sha256: sha256(bytes) } } }))
  await assert.rejects(prepareLiteNative(f.root, 'http://127.0.0.1:18138'), /SOURCE_SIZE_CHANGED/)
  await assert.rejects(readdir(path.join(f.root, 'webos/ddli-lite/.artifacts')), { code: 'ENOENT' })
  await assert.rejects(prepareLiteNative(f.root, 'http://127.0.0.1:18138', { currentSources: 'true' }), /EXPLICIT_CURRENT_SOURCES_REQUIRED/)
})

test('2.3.31 build includes verified component transport independently of legacy environment flags', async t => {
  const file=new URL('../../../vendor/itab-2.3.31'+componentTransportModulePath,import.meta.url)
  const original=await readFile(file),saved=process.env.DDLI_LITE_COMPONENTS
  const {tempDirectory}=await import('./temp-directory.mjs')
  const outputParent=await tempDirectory(t,'native-2331-env-')
  let off,on
  try {
    process.env.DDLI_LITE_COMPONENTS='0'
    off=await prepareItab2331('native-2331-env-off-'+randomUUID(),{outputParent})
    process.env.DDLI_LITE_COMPONENTS='1'
    on=await prepareItab2331('native-2331-env-on-'+randomUUID(),{outputParent})
  } finally {if(saved===undefined)delete process.env.DDLI_LITE_COMPONENTS;else process.env.DDLI_LITE_COMPONENTS=saved}
  assert.deepEqual(off.files,on.files,'Ambient legacy flags must not change exported bytes')
  for(const output of [off,on]){
    assert.equal(output.originalFiles,593)
    assert.equal(output.deploymentReady,false)
    assert.deepEqual(await readFile(path.join(output.output,'public'+componentTransportModulePath)),adaptItabComponentTransport(original))
  }
  assert.deepEqual(await readFile(file),original)
  assert.throws(()=>adaptItabComponentTransport(Buffer.concat([original,Buffer.from(' ')])),/TRANSPORT_CHANGED/)
})

test('retained legacy tool-copy helper still fails closed on missing or duplicate environment seam', () => {
  const original=Buffer.from("env:{PATH:process.env.PATH,NODE_ENV:'production',")
  assert.ok(liteRenderToolCopy(original).toString().includes('DDLI_LITE_COMPONENTS:process.env.DDLI_LITE_COMPONENTS,'))
  assert.throws(() => liteRenderToolCopy(Buffer.from('changed')), /RENDERER_ENV_SEAM_CHANGED/)
  assert.throws(() => liteRenderToolCopy(Buffer.concat([original, original])), /RENDERER_ENV_SEAM_CHANGED/)
})
