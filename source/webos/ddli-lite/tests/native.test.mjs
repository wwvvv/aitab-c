import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { liteOrigin, liteRendererCopy } from '../scripts/prepare-native.mjs'
import { loadInitialDesktop, loadNativeDelivery } from '../src/native.mjs'

test('native preparation permits only explicit HTTPS or isolated 18138', () => {
  assert.equal(liteOrigin('http://127.0.0.1:18138'), 'http://127.0.0.1:18138')
  assert.equal(liteOrigin('https://preview.example.invalid'), 'https://preview.example.invalid')
  for (const value of ['http://127.0.0.1:18128', 'http://evil.invalid', 'https://site.invalid/path', 'https://user:pass@site.invalid'])
    assert.throws(() => liteOrigin(value))
})
test('origin overlay is an exact single source-copy seam', () => {
  const source = Buffer.from('const NATIVE_PAYLOAD_AUTH_ORIGINS = new Set(["http://127.0.0.1:18128","https://web.ddli.cn"])')
  const before = Buffer.from(source)
  const result = liteRendererCopy('probe/serve.mjs', source, 'http://127.0.0.1:18138')
  assert.deepEqual(source, before)
  assert.ok(result.toString().includes('new Set(["http://127.0.0.1:18138",'))
  assert.throws(() => liteRendererCopy('probe/serve.mjs', Buffer.from('changed'), 'http://127.0.0.1:18138'))
  assert.throws(() => liteRendererCopy('probe/serve.mjs', Buffer.concat([source, source]), 'http://127.0.0.1:18138'))
  assert.equal(liteRendererCopy('site/index.html', source, 'http://127.0.0.1:18138'), source)
})
test('explicit defaults read is validated and cannot invent a fixture', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ddli-lite-native-'))
  const file = path.join(directory, 'defaults.json')
  try {
    await writeFile(file, JSON.stringify({ schemaVersion: 1, navConfig: [], baseConfig: {}, unionConfig: [] }))
    assert.equal((await loadInitialDesktop(file)).schemaVersion, 1)
    assert.equal((await loadInitialDesktop(file.replaceAll('\\', '/'))).schemaVersion, 1)
    await writeFile(file, '{}')
    await assert.rejects(loadInitialDesktop(file))
    await assert.rejects(loadInitialDesktop('relative.json'))
    await assert.rejects(loadNativeDelivery({ directory, origin: 'http://127.0.0.1:18138' }))
  } finally {
    // The exact fresh mkdtemp folder is owned by this test; never derive deletion
    // from a user path or follow any junction target.
    assert.ok(directory.startsWith(path.join(tmpdir(), 'ddli-lite-native-')))
    await rm(directory, { recursive: true, force: true })
  }
})

test('bounded native manifest handles literal encoded folders, exact assets and boot variants', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ddli-lite-native-'))
  const origin = 'http://127.0.0.1:18138', files = [], requests = []
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  async function emit(relative, value) {
    const bytes = Buffer.from(value), target = path.join(directory, relative)
    await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, bytes)
    files.push({ path: relative, bytes: bytes.length, sha256: sha(bytes) })
    return bytes
  }
  try {
    for (let index = 0; index < 590; index++) {
      const url = index === 0 ? '/index.html' : `/assets/fixture-${index}.js`
      const bytes = await emit('public' + url, index === 0 ? '<h1>fixture</h1>' : '// fixture')
      requests.push({ url, status: 200, type: index === 0 ? 'text/html' : 'text/javascript', bytes: bytes.length, sha256: sha(bytes) })
    }
    await emit('src/generated/makers-native.json', JSON.stringify({ schemaVersion: 1, origin,
      index: '<h1>fixture</h1>', desktopBoot: '// desktop', appBoot: '// app' }))
    await emit('src/app/%5F%5Fdtab_storage_boot.mjs/route.ts', '// generated, not executed by lite')
    await writeFile(path.join(directory, 'native-delivery.json'), JSON.stringify({ schemaVersion: 1,
      passed: true, origin, staticFiles: 590, bootVariants: 2, files, requests }))
    const handle = await loadNativeDelivery({ directory, origin })
    assert.equal(await (await handle(new Request(origin + '/'))).text(), '<h1>fixture</h1>')
    assert.equal(await (await handle(new Request(origin + '/__dtab_storage_boot.mjs?page=app'))).text(), '// app')
    assert.equal((await handle(new Request(origin + '/__dtab_storage_boot.mjs?page=bad'))).status, 400)
    assert.equal((await handle(new Request(origin + '/assets/fixture-1.js', { method: 'HEAD' }))).body, null)
    assert.equal((await handle(new Request(origin + '/api/unknown'))).status, 404)
    assert.equal((await handle(new Request(origin + '/assets/fixture-1.js', { method: 'POST' }))).status, 405)
    await assert.rejects(loadNativeDelivery({ directory, origin: 'https://other.invalid' }))
    await writeFile(path.join(directory, 'public/assets/fixture-1.js'), '// tampered')
    await assert.rejects(loadNativeDelivery({ directory, origin }))
  } finally {
    assert.ok(directory.startsWith(path.join(tmpdir(), 'ddli-lite-native-')))
    await rm(directory, { recursive: true, force: true })
  }
})
