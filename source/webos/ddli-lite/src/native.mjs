import { readFile, realpath, lstat } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { validDesktop } from '../../ddli-api/src/lib/contracts.mjs'
import { nativeResponse } from '../../ddli-makers/native-response.mjs'

const hash = value => createHash('sha256').update(value).digest('hex')
const reject = () => { throw Error('Invalid native delivery input') }
async function exactFile(root, relative, max = 6000000) {
  // Percent signs are literal filesystem bytes here (Next generated %5F route
  // folders). Never URL-decode this path; requests only use the manifest map.
  if (typeof relative !== 'string' || !relative || /[\\:?#\x00-\x1f]/.test(relative) ||
      relative.split('/').some(part => !part || part.startsWith('.'))) reject()
  const file = path.resolve(root, relative)
  if (!file.startsWith(root + path.sep) || await realpath(file) !== file) reject()
  const stat = await lstat(file)
  if (!stat.isFile() || stat.size > max) reject()
  return readFile(file)
}

// Explicit local preparation only; this never searches environment files or a DB.
export async function loadInitialDesktop(file) {
  if (!path.isAbsolute(file)) reject()
  file = path.resolve(file)
  if (await realpath(file) !== file) reject()
  const stat = await lstat(file)
  if (!stat.isFile() || stat.size > 2000000) reject()
  const input = JSON.parse(await readFile(file, 'utf8'))
  const result = { schemaVersion: 1, navConfig: input.navConfig, baseConfig: input.baseConfig,
    ...(input.unionConfig === undefined ? {} : { unionConfig: input.unionConfig }),
    createdBy: 'DDLI original iTab defaults' }
  if (!validDesktop(result)) reject()
  return result
}

// Load only an explicit bounded exporter output. Unknown/API paths never fall
// back to index.html. All bytes are checked at startup, then served from memory.
export async function loadNativeDelivery({ directory, origin }) {
  const root = await realpath(directory)
  const manifest = JSON.parse(await exactFile(root, 'native-delivery.json', 2000000))
  if (manifest.schemaVersion !== 1 || manifest.passed !== true || manifest.origin !== origin ||
      manifest.staticFiles !== 590 || manifest.bootVariants !== 2 ||
      !Array.isArray(manifest.files) || manifest.files.length > 1024 ||
      !Array.isArray(manifest.requests) || manifest.requests.length > 1024) reject()
  const assets = new Map(), verified = new Map()
  let total = 0
  for (const item of manifest.files) {
    if (verified.has(item.path) || !/^[a-f0-9]{64}$/.test(item.sha256)) reject()
    const bytes = await exactFile(root, item.path)
    total += bytes.length
    if (total > 32000000 || bytes.length !== item.bytes || hash(bytes) !== item.sha256) reject()
    verified.set(item.path, bytes)
  }
  const bundleBytes = verified.get('src/generated/makers-native.json')
  if (!bundleBytes) reject()
  const bundle = JSON.parse(bundleBytes)
  if (bundle.schemaVersion !== 1 || bundle.origin !== origin ||
      !['index', 'desktopBoot', 'appBoot'].every(key => typeof bundle[key] === 'string')) reject()
  for (const request of manifest.requests) {
    if (request.url === '/' || request.url.startsWith('/__dtab_storage_boot.mjs')) continue
    const bytes = verified.get('public' + request.url)
    if (!bytes || hash(bytes) !== request.sha256 || request.bytes !== bytes.length ||
        request.status !== 200 || typeof request.type !== 'string' || /[\r\n]/.test(request.type) ||
        assets.has(request.url)) reject()
    assets.set(request.url, { bytes, type: request.type })
  }
  if (assets.size !== 590 || assets.get('/index.html')?.bytes.toString('utf8') !== bundle.index) reject()
  return async request => {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '/__dtab_storage_boot.mjs' || url.pathname.startsWith('/__dtab_media/'))
      return nativeResponse(request, bundle, origin, 'makers')
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers })
    const asset = assets.get(url.pathname)
    if (!asset) return new Response(null, { status: 404, headers })
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(asset.bytes), {
      headers: { ...headers, 'Content-Type': asset.type },
    })
  }
}
