/** Exact anonymous fallback used by the shipped native stock chart modes. */
export const STOCK_KLINE_TYPES = new Set(['minute','day','week','month','quarter','year','m5','m15'])
const markets = new Set(['0','1','2','105','106','107','116','128','153'])
const secid = value => typeof value === 'string' && /^(?:0|1|2|105|106|107|116|128|153)\.[A-Za-z0-9_.-]{1,18}$/.test(value)
export function nativeStockKlineQuery(input) {
  const fail = () => {const error = Error('Invalid native stock chart query'); error.code = 'DTAB_STOCK_KLINE_QUERY'; throw error}
  for (const key of ['secid','type']) if (input.getAll(key).length !== 1) fail()
  if (!secid(input.get('secid')) || !STOCK_KLINE_TYPES.has(input.get('type'))) fail()
  const result = new URLSearchParams()
  const lang = input.get('lang')
  if (lang && /^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(lang)) result.set('lang', lang)
  result.set('secid', input.get('secid')); result.set('type', input.get('type'))
  return result
}
const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e18
const historicalPrice = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e18
const time = value => typeof value === 'string' && /^(?:20\d{2}-\d{2}-\d{2}(?: \d{2}:\d{2}(?::\d{2})?)?|\d{2}:\d{2})$/.test(value)
export function validNativeStockKlineResponse(json, query) {
  const data = json?.data
  if (json?.code !== 200 || !data || Array.isArray(data) || !secid(data.secid) || !STOCK_KLINE_TYPES.has(data.type) ||
      !markets.has(String(data.mktNum)) || !nonnegative(data.lastClose) || !Array.isArray(data.list) || data.list.length > 1000 ||
      !Number.isSafeInteger(data.updatedAt) || data.updatedAt < 1_500_000_000_000 || data.updatedAt >= 10_000_000_000_000 ||
      typeof data.source !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(data.source)) return false
  if (query && (data.secid !== query.get('secid') || data.type !== query.get('type'))) return false
  return data.list.every(row => row && time(row.time) &&
    (data.type === 'minute' ? nonnegative(row.price) && (row.avgPrice === undefined || nonnegative(row.avgPrice)) :
      ['open','close','high','low'].every(key => historicalPrice(row[key])) && nonnegative(row.volume) &&
      ['change','changePct'].every(key => row[key] === undefined || (typeof row[key] === 'number' && Number.isFinite(row[key])))))
}
