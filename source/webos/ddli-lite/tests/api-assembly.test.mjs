import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, mkdir, writeFile, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { apiSources, apiProjectSources, assembleVpsApi, verifyApiClosure } from '../scripts/assemble-vps-api.mjs'
import { nodeImage } from '../../ddli-runtime/production-core-policy.mjs'
import {loadDatabaseMigrations} from '../src/cloud-database.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const artifacts = fileURLToPath(new URL('../../../../artifacts/api-tests/', import.meta.url))
const fresh = async () => { await mkdir(artifacts, {recursive:true}); return mkdtemp(path.join(artifacts, 'api-functional-test-')) }
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const engine = 'webos/ddli-lite/tools/pdf-engine/'
const sourceNames = [...apiSources, ...['package.json', 'package-lock.json', 'deploy/Dockerfile.api'].map(n => 'webos/ddli-lite/' + n)]
async function fixture() {
  const parent = await fresh(), sourceRoot = path.join(parent, 'source'), output = path.join(parent, 'assembly')
  for (const name of sourceNames) {
    const to = path.join(sourceRoot, name)
    await mkdir(path.dirname(to), { recursive: true })
    await copyFile(path.join(root, name), to)
  }
  for(const name of apiProjectSources){
    const to=path.join(parent,name);await mkdir(path.dirname(to),{recursive:true});await copyFile(path.resolve(root,'..',name),to)
  }
  return { sourceRoot, output }
}
test('CLI assembles current API and independent engine without historical manifests', async () => {
  const parent = await fresh(), output = path.join(parent, 'assembly')
  execFileSync(process.execPath, [path.join(root, 'webos/ddli-lite/scripts/assemble-vps-api.mjs'), output])
  const manifest = JSON.parse(await readFile(path.join(output, 'assembly-manifest.json')))
  for (const name of ['runtime.mjs', 'component-handler.mjs', 'component-transport.mjs', 'pdf-worker.mjs', 'reader.mjs', 'reader-handler.mjs', 'reader-contract.mjs'])
    assert.ok(manifest.files.some(f => f.path === 'webos/ddli-lite/src/' + name))
  assert.deepEqual((await readdir(path.join(output, 'webos/ddli-lite/tools/pdf-engine'))).sort(),
    ['README.md', 'engine.mjs', 'ocr-models.mjs', 'ocr.mjs', 'package-lock.json', 'package.json', 'worker.mjs'])
  for (const item of manifest.files) {
    const bytes = await readFile(path.join(output, item.path))
    assert.equal(bytes.length, item.bytes)
    assert.equal(sha(bytes), item.sha256)
    if(manifest.generatedFiles.includes(item.path))continue
    const input = manifest.inputs.find(i => i.output === item.path)
    assert.equal(input.sha256, item.sha256)
    assert.equal(input.bytes, item.bytes)
  }
  const pkg=JSON.parse(await readFile(path.join(output,'package.json'),'utf8'))
  assert.equal(pkg.scripts.start,'node webos/ddli-lite/scripts/serve-vps-api.mjs')
  assert.equal(pkg.scripts.database,'node tools/cloud-database.mjs')
  assert.equal(pkg.scripts.catalog,'node tools/cloud-catalog.mjs')
  assert.match(await readFile(path.join(output,'tools/cloud-database.mjs'),'utf8'),/\.\.\/webos\/ddli-lite\/src\/cloud-database\.mjs/)
  assert.deepEqual((await loadDatabaseMigrations({root:path.join(output,'webos/ddli-lite')})).map(m=>m.file), (await loadDatabaseMigrations()).map(m=>m.file))
  for(const name of ['deployment-config','cloud-database','legacy-v2-schema','cloud-catalog','cloud-routes','admin-backups'])
    assert.ok(manifest.files.some(file=>file.path==='webos/ddli-lite/src/'+name+'.mjs'))
  for(const name of ['ddli-api.service','ddli-backup.service','ddli-backup.timer','Caddyfile'])
    assert.ok(manifest.files.some(file=>file.path==='webos/ddli-lite/deploy/'+name))
  const docker=await readFile(path.join(output,'Dockerfile'),'utf8')
  assert.match(docker,/^COPY tools \.\/tools$/m)
  assert.match(docker,/^COPY assembly-manifest\.json \.\/assembly-manifest\.json$/m)
  assert.doesNotMatch(docker,/^COPY itab-icons/m)
  assert.ok(manifest.generatedFiles.includes('Dockerfile'))
  assert.equal(manifest.readyToDeploy, false)
  assert.equal(manifest.nodeImage, nodeImage)
  await assert.rejects(assembleVpsApi({ output }), { code: 'EEXIST' })
})

test('explicit closure ignores env, node_modules, historical manifests and Makers factories', async () => {
  const options = await fixture()
  const excluded = ['.env', 'webos/ddli-lite/.env', engine + '.env', engine + 'node_modules/secret.txt',
    'webos/ddli-lite/node_modules/secret.txt', 'webos/ddli-lite/src/makers-handler.mjs',
    'webos/ddli-lite/.artifacts/makers-region-20261029/assembly-manifest.json','webos/ddli-lite/scripts/cloud-api-probe.mjs']
  for (const name of excluded) {
    const file = path.join(options.sourceRoot, name)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, 'SYNTHETIC_EXCLUDED_SENTINEL')
  }
  await assembleVpsApi(options)
  const manifest = JSON.parse(await readFile(path.join(options.output, 'assembly-manifest.json')))
  for (const name of excluded) await assert.rejects(readFile(path.join(options.output, name)), { code: 'ENOENT' })
  for (const entry of manifest.files)
    assert.equal((await readFile(path.join(options.output, entry.path), 'utf8')).includes('SYNTHETIC_EXCLUDED_SENTINEL'), false)
  const pkg = JSON.parse(await readFile(path.join(options.output, engine, 'package.json')))
  for (const name of ['pdf-lib', 'pdfjs-dist', '@napi-rs/canvas', 'docx', 'exceljs', 'pptxgenjs']) assert.ok(pkg.dependencies[name])
})

for (const [label, file, suffix, reason] of [
  ['static import', 'src/runtime.mjs', '\nimport missing from "./not-reviewed.mjs"', 'RELATIVE_IMPORT_NOT_INCLUDED'],
  ['dynamic import', 'src/pdf-worker.mjs', '\nawait import("./not-reviewed.mjs")', 'RELATIVE_IMPORT_NOT_INCLUDED'],
  ['worker resource', 'tools/pdf-engine/engine.mjs', '\nnew URL("./not-reviewed.mjs", import.meta.url)', 'WORKER_RESOURCE_NOT_INCLUDED'],
  ['computed import', 'src/runtime.mjs', '\nawait import(variable)', 'NON_LITERAL_MODULE_REFERENCE'],
  ['package boundary', 'src/runtime.mjs', '\nawait import("pdf-lib")', 'PACKAGE_IMPORT_NOT_DECLARED'],
  ['pinned public source', 'src/public-native/public-only-policy.mjs', '\n// tampered', 'PUBLIC_SOURCE_PIN_CHANGED'],
]) test(`rejects ${label} drift without a success manifest`, async () => {
  const options = await fixture(), name = path.join(options.sourceRoot, 'webos/ddli-lite', file)
  await writeFile(name, (await readFile(name, 'utf8')) + suffix)
  await assert.rejects(assembleVpsApi(options), { message: reason })
  await assert.rejects(readFile(path.join(options.output, 'assembly-manifest.json')), { code: 'ENOENT' })
})

test('root and engine locks must match their own package, and Docker FROM must match policy', async () => {
  for (const name of ['webos/ddli-lite/package-lock.json', engine + 'package-lock.json']) {
    const options = await fixture(), file = path.join(options.sourceRoot, name)
    const lock = JSON.parse(await readFile(file)); lock.packages[''].dependencies = {}
    await writeFile(file, JSON.stringify(lock))
    await assert.rejects(assembleVpsApi(options), { message: 'PACKAGE_LOCK_MISMATCH' })
  }
  const options = await fixture(), file = path.join(options.sourceRoot, 'webos/ddli-lite/deploy/Dockerfile.api')
  await writeFile(file, (await readFile(file, 'utf8')).replace(nodeImage, 'node:24-alpine'))
  await assert.rejects(assembleVpsApi(options), { message: 'NODE_IMAGE_POLICY_MISMATCH' })
})

test('Docker installs both packages on Linux without dropping optional dependencies', async () => {
  const docker = await readFile(path.join(root, 'webos/ddli-lite/deploy/Dockerfile.api'), 'utf8')
  assert.equal(docker.match(/^FROM (.+)$/m)[1], nodeImage)
  assert.equal(docker.match(/npm ci --ignore-scripts --no-audit --no-fund --omit=dev/g).length, 2)
  assert.match(docker, /RUN cd webos\/ddli-lite\/tools\/pdf-engine && npm ci/)
  assert.doesNotMatch(docker, /omit=optional|no-optional|COPY.*node_modules/)
})

test('source changes are captured in a new immutable snapshot; tampered output fails manifest digest', async () => {
  const options = await fixture(), file = path.join(options.sourceRoot, 'webos/ddli-lite/src/runtime.mjs')
  await writeFile(file, (await readFile(file, 'utf8')) + '\n// reviewed fixture change\n')
  await assembleVpsApi(options)
  const manifest = JSON.parse(await readFile(path.join(options.output, 'assembly-manifest.json')))
  const item = manifest.files.find(f => f.path.endsWith('/src/runtime.mjs'))
  assert.equal(item.sha256, sha(await readFile(file)))
  assert.notEqual(item.sha256, sha(await readFile(path.join(root, item.path))))
  const dest = path.join(options.output, item.path)
  await writeFile(dest, 'tampered')
  assert.notEqual(item.sha256, sha(await readFile(dest)))
})

test('closure audit ignores import-looking string payloads and comments', () => {
  const content = new Map([['package.json', '{}'], [engine + 'package.json', '{}'],
    ['a.mjs', `const text = 'await import("./browser-only.js")'; // import './missing.mjs'\n/* export * from './missing.mjs' */`]])
  assert.doesNotThrow(() => verifyApiClosure(content))
})

test('concurrent source mutation fails closed without publishing a manifest', async t => {
  const options = await fixture(), file = path.join(options.sourceRoot, 'webos/ddli-lite/src/runtime.mjs')
  const original = await readFile(file, 'utf8'), realWrite = fs.writeFile
  let changed = false
  t.mock.method(fs, 'writeFile', async (target, ...args) => {
    if (!changed && String(target).startsWith(options.output + path.sep)) {
      changed = true
      await realWrite(file, original + '\n// concurrent fixture writer\n')
    }
    return realWrite(target, ...args)
  })
  await assert.rejects(assembleVpsApi(options), { message: 'SOURCE_CHANGED_DURING_ASSEMBLY' })
  assert.equal(changed, true)
  await assert.rejects(readFile(path.join(options.output, 'assembly-manifest.json')), { code: 'ENOENT' })
})
