// Build-time native delivery policy. No user identity, runtime secrets or network.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { publicOrigin } from '../itab-probe/preview-origin.mjs'

export const sha256 = value => createHash('sha256').update(value).digest('hex')
export function deliveryOrigin(value) {
  assert.equal(typeof value, 'string', 'EXPLICIT_ORIGIN_REQUIRED')
  const origin = publicOrigin(value)
  assert.ok(origin.startsWith('https:') || origin === 'http://127.0.0.1:18128', 'HTTPS_OR_BASELINE_REQUIRED')
  return origin
}
export function nativeRelative(value) {
  assert.equal(typeof value, 'string', 'INVALID_NATIVE_PATH')
  assert.ok(value.length > 0 && value.length < 512 && !/[\\:%?#\x00-\x1f]/.test(value), 'INVALID_NATIVE_PATH')
  assert.ok(!value.startsWith('/') && value.split('/').every(p => p && p !== '..' && !p.startsWith('.')), 'INVALID_NATIVE_PATH')
  assert.ok(!value.split('/').some(p => ['node_modules','secrets','cache'].includes(p)), 'PRIVATE_NATIVE_INPUT')
  assert.ok(!/\.(?:pem|key|pfx|env|dump|tar|log)$/i.test(value), 'PRIVATE_NATIVE_INPUT')
  return value
}
export function nativeInputPlan(manifest) {
  assert.equal(manifest.passed, true, 'UNVERIFIED_NATIVE_BUILD')
  assert.equal(manifest.originalFiles, 583, 'ORIGINAL_COUNT_CHANGED')
  assert.ok(Array.isArray(manifest.files) && manifest.files.length < 1024, 'INVALID_NATIVE_MANIFEST')
  const seen = new Set()
  const selected = manifest.files.filter(f => /^(site|probe)\//.test(f.target)).map(f => {
    nativeRelative(f.source); nativeRelative(f.target)
    assert.match(f.sha256, /^[a-f0-9]{64}$/, 'INVALID_INPUT_DIGEST')
    assert.ok(Number.isSafeInteger(f.bytes) && f.bytes >= 0 && f.bytes <= 6_000_000, 'INVALID_INPUT_SIZE')
    assert.ok(!seen.has(f.target), 'DUPLICATE_NATIVE_TARGET'); seen.add(f.target)
    if (f.target.startsWith('site/')) assert.equal(f.source, 'iTab新标签页/' + f.target.slice(5), 'WRONG_ORIGINAL_SOURCE')
    else assert.equal(f.source, 'webos/itab-probe/' + f.target.slice(6), 'WRONG_RENDERER_SOURCE')
    return {...f}
  })
  assert.equal(selected.filter(f => f.target.startsWith('site/')).length, 583, 'ORIGINAL_COUNT_CHANGED')
  assert.ok(selected.some(f => f.target === 'probe/serve.mjs'), 'RENDERER_MISSING')
  return selected
}
const originMarkers = Object.freeze({
  'probe/native-template-boot.mjs': "export const templateDeliveryEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'probe/native-reviewed-wallpaper.mjs': "export const reviewedWallpaperEnabled=origin=>['http://127.0.0.1:18087','http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)",
  'probe/serve.mjs': 'const NATIVE_PAYLOAD_AUTH_ORIGINS = new Set(["http://127.0.0.1:18128","https://web.ddli.cn"])',
})
export function rendererCopy(target, bytes, explicitOrigin) {
  const origin = deliveryOrigin(explicitOrigin), marker = originMarkers[target]
  if (!marker) return bytes
  const source = bytes.toString('utf8')
  assert.equal(source.split(marker).length, 2, 'RENDERER_ORIGIN_SEAM_CHANGED')
  if (['http://127.0.0.1:18128','https://web.ddli.cn'].includes(origin)) return bytes
  const replacement = target === 'probe/serve.mjs'
    ? marker.replace('new Set([', 'new Set([' + JSON.stringify(origin) + ',')
    : marker.replace('origin=>', 'origin=>origin===' + JSON.stringify(origin) + '||')
  return Buffer.from(source.replace(marker, replacement))
}
// Only these extra read-only asset routes are rendered; no auth/data/API request.
export const runtimeAssets = Object.freeze([
  '/__dtab_compat_runtime.js', '/__dtab_session_client.js', '/__dtab_native_storage.mjs',
  '/__dtab_backup/native-desktop-backup.mjs', '/__dtab_backup/native-backup-contract.mjs',
  '/__dtab_backup/native-apps-sync.mjs', '/__dtab_backup/native-apps-contract.mjs',
])
export function deliveryRequests(plan) {
  const paths = [...plan.filter(f => f.target.startsWith('site/')).map(f => '/' + f.target.slice(5)), ...runtimeAssets]
  assert.equal(new Set(paths).size, paths.length, 'DELIVERY_ROUTE_COLLISION')
  assert.ok(paths.every(p => !/^\/(?:dtab|admin|cms-api|internal|catalog|api|_next)(?:\/|$)/.test(p)), 'DYNAMIC_ROUTE_SHADOWED')
  return paths
}
