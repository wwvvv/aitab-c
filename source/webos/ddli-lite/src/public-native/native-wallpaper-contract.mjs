/** Audited iTab wallpaper GET contracts; no network or native asset mutation. */
const QUERY_KEYS = new Map([
  ['/bing/list', new Set(['lang', 'page', 'size'])],
  ['/wallpaper/wallhaven', new Set(['lang', 'page', 'size', 'sr', 'q'])],
  ['/wallpaper/list', new Set(['lang', 'page', 'size', 'sr', 'category', 'sortKey', '_t',
    'name', 'source', 'type', 'sort', 'order', 'categoryId', 'search'])],
  ['/wallpaper/video/list', new Set(['lang', 'page', 'size', 'sortKey'])],
  ['/wallpaper/random', new Set(['lang'])]
])

export function nativeWallpaperQuery(path, params) {
  const allowed = QUERY_KEYS.get(path)
  if (!allowed) throw Error('Wallpaper query contract not audited')
  const selected = new URLSearchParams()
  for (const [key, value] of params) {
    if (!allowed.has(key) || value.length > 120 || /[\x00-\x1F\x7F]/.test(value)) continue
    if (key === 'page' && (!/^[1-9]\d{0,3}$/.test(value) || Number(value) > 1000)) continue
    if (key === 'size' && (!/^[1-9]\d{0,2}$/.test(value) || Number(value) > 100)) continue
    if (key === 'sortKey' && !(path === '/wallpaper/list'
      ? ['updateTime', 'useTotal', 'random'] : ['updateTime', 'useTotal']).includes(value)) continue
    if (key === 'sr' && (!/^\d{2,4}x\d{2,4}$/.test(value) ||
      !value.split('x').every(n => Number(n) >= 100 && Number(n) <= 8192))) continue
    if (key === 'q' && !/^(?:id:\d{1,9})?$/.test(value)) continue
    if (key === '_t' && !/^\d{13}$/.test(value)) continue
    selected.set(key, value)
  }
  if (path !== '/wallpaper/random' && !selected.has('page')) selected.set('page', '1')
  return selected
}

function mediaUrl(value) {
  if (typeof value !== 'string' || !value || value.length > 2048 || /[\x00-\x20\x7F]/.test(value)) return false
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password
  } catch { return false }
}

export function validNativeWallpaperResponse(path, json) {
  if (!QUERY_KEYS.has(path) || json?.code !== 200) return false
  if (path === '/wallpaper/random') return mediaUrl(json.data) && mediaUrl(json.thumb)
  if (!Array.isArray(json.data) || json.data.length > 100) return false
  if (!['count', 'page', 'size', 'pages'].every(key => json[key] === undefined ||
    (Number.isSafeInteger(json[key]) && json[key] >= 0))) return false
  return json.data.every(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false
    // The original Wallhaven provider uses id, while the other catalogs use _id.
    const id = row._id ?? row.id
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return false
    if (path === '/wallpaper/video/list')
      return mediaUrl(row.url) && mediaUrl(row.thumb) && mediaUrl(row.poster)
    if (!mediaUrl(row.raw) || !mediaUrl(row.thumb)) return false
    if (path === '/bing/list')
      return typeof row.enddate === 'string' && /^\d{8}$/.test(row.enddate) &&
        typeof row.copyright === 'string' && mediaUrl(row.fullSrc) && typeof row.urlbase === 'string'
    return row.name === undefined || typeof row.name === 'string'
  })
}

export function validWallpaperTelemetryQuery(params) {
  const keys = [...params.keys()]
  return new Set(keys).size === keys.length && keys.length <= 2 && keys.every(key => {
    const value = params.get(key)
    return key === 'lang' ? /^(?:cn|en)$/.test(value) : key === '_id' && /^[a-f0-9]{24}$/i.test(value)
  })
}
