/** Shipped currency widgets' anonymous read contract; no account/transaction API. */
export const NATIVE_EXCHANGE_PATHS = new Set(['/exchangerate/list', '/exchangerate/query', '/exchangerate/history'])
const currency = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value)
const ranges = new Set(['2/hourly/day', '7/hourly/day', '30/hourly/day', '6/daily/month', '1/daily/year'])
function invalidQuery() {const error = Error('Invalid native currency read query'); error.code = 'DTAB_NATIVE_EXCHANGE_QUERY'; throw error}
export function nativeExchangeQuery(path, input) {
  if (!NATIVE_EXCHANGE_PATHS.has(path)) throw Error('Unknown native currency route')
  const query = new URLSearchParams()
  const lang = input.get('lang')
  if (lang && /^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(lang)) query.set('lang', lang)
  if (path === '/exchangerate/list') return query
  for (const name of ['money', 'source', 'target', 'length', 'resolution', 'unit'])
    if (input.getAll(name).length > 1) invalidQuery()
  const source = input.get('source')
  if (!currency(source)) invalidQuery()
  if (path === '/exchangerate/query') {
    const money = input.get('money'), target = input.get('target')
    // Matches the native input's twelve characters and four decimal places.
    if (!money || money.length > 12 || !/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(money)) invalidQuery()
    query.set('money', money); query.set('source', source)
    if (target !== null && target !== '') {
      const codes = target.split(',')
      if (codes.length > 100 || !codes.every(currency) || new Set(codes).size !== codes.length) invalidQuery()
      query.set('target', target)
    }
    // The actual initial icon omits target. Upstream supplies its own six
    // defaults; do not invent a target list or manufacture conversion results.
    return query
  }
  const target = input.get('target'), length = input.get('length'), resolution = input.get('resolution'), unit = input.get('unit')
  if (!currency(target) || !ranges.has([length, resolution, unit].join('/'))) invalidQuery()
  for (const [key, value] of Object.entries({source, target, length, resolution, unit})) query.set(key, value)
  return query
}
const label = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1F\x7F<>]/.test(value)
const amount = value => (typeof value === 'number' || (typeof value === 'string' && value.length <= 30 && /^\d+(?:\.\d+)?$/.test(value))) &&
  Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1e18
export function validNativeExchangeResponse(path, json) {
  if (json?.code !== 200 || !NATIVE_EXCHANGE_PATHS.has(path)) return false
  const data = json.data
  if (path === '/exchangerate/history') return !!data && !Array.isArray(data) &&
    Array.isArray(data.time) && Array.isArray(data.value) && data.time.length === data.value.length && data.time.length <= 1000 &&
    data.time.every(value => label(value, 40)) && data.value.every(amount)
  if (!Array.isArray(data) || data.length === 0 || data.length > 200) return false
  if (path === '/exchangerate/list') return new Set(data.map(row => row?.code)).size === data.length &&
    data.every(row => row && currency(row.code) && label(row.name, 80) && label(row.symbol, 20))
  return typeof json.date === 'string' && /^20\d{2}-\d{2}-\d{2} \d{2}:\d{2}$/.test(json.date) &&
    Number.isFinite(Date.parse(json.date.replace(' ', 'T') + ':00+08:00')) &&
    new Set(data.map(row => row?.c)).size === data.length &&
    data.every(row => row && currency(row.c) && amount(row.v) && label(row.n, 80) && label(row.s, 20))
}
