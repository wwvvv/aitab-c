/** Exact anonymous metadata GETs used by shipped Add-panel/tool previews. */
export const NATIVE_PREVIEW_PATHS = new Set(['/translate/supports', '/vgn/list', '/tomato/audio/list'])
function ambientStyle(value) {
  if (typeof value !== 'string' || value.length > 160) return false
  const color = 'rgba\\(\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(0(?:\\.\\d+)?|1(?:\\.0+)?)\\s*\\)'
  const rgba = new RegExp('^' + color + '$')
  const gradient = new RegExp('^linear-gradient\\(' + color + '\\s*,\\s*' + color + '\\)$')
  const match = value.match(rgba) || value.match(gradient)
  if (!match) return false
  return match.slice(1).every((part, i) => Number(part) >= 0 && Number(part) <= (i % 4 === 3 ? 1 : 255))
}
export function nativePreviewQuery(path, input) {
  if (!NATIVE_PREVIEW_PATHS.has(path)) throw Error('Unknown native preview route')
  const query = new URLSearchParams()
  const lang = input.get('lang')
  if (lang && /^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(lang)) query.set('lang', lang)
  if (path === '/vgn/list') {
    const type = input.get('type'), page = input.get('page'), size = input.get('size')
    if (type && /^[a-z][a-z_-]{0,31}$/.test(type)) query.set('type', type)
    if (page && /^(?:[1-9]|1\d|20)$/.test(page)) query.set('page', page)
    if (size && /^(?:[1-9]|1\d|20)$/.test(size)) query.set('size', size)
  }
  return query
}
export function validNativePreviewResponse(path, json) {
  if (json?.code !== 200) return false
  if (path === '/tomato/audio/list') return Array.isArray(json.data) && json.data.length <= 40 &&
    new Set(json.data.map(row => row?.type)).size === json.data.length && json.data.every(row => row &&
      typeof row.type === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(row.type) && typeof row.n === 'string' &&
      row.n.length > 0 && row.n.length <= 80 && !/[\x00-\x1F\x7F<>]/.test(row.n) && ambientStyle(row.m))
  if (path === '/vgn/list') return Array.isArray(json.data) && json.data.length <= 100 &&
    json.data.every(row => row && typeof row === 'object' && !Array.isArray(row))
  if (path !== '/translate/supports') return false
  const data = json.data
  const validEntry = row => row && typeof row.label === 'string' && row.label.length <= 80 &&
    typeof row.value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(row.value)
  return !!data && !Array.isArray(data) && Array.isArray(data.methods) && data.methods.length > 0 && data.methods.length <= 20 &&
    data.methods.every(row => validEntry(row) && (!row.icon || /^https:\/\/files\.itab\.link\//.test(row.icon)) &&
      (row.default === undefined || typeof row.default === 'boolean')) &&
    Array.isArray(data.langs) && data.langs.length > 0 && data.langs.length <= 150 &&
    data.langs.every(row => validEntry(row) && ['defaultFrom', 'defaultTo'].every(key =>
      row[key] === undefined || typeof row[key] === 'boolean'))
}
