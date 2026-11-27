// Generated from pinned bridge.mjs 911e15efcd542ee6f0c30b5311277110269691efe8fba053e744339ce7816343; do not edit.
import { publicRequestStatus, boundedPublicText } from './public-only-policy.mjs'
import { validNativeHolidays } from './native-holiday-contract.mjs'
import { nativeWallpaperQuery, validNativeWallpaperResponse, validWallpaperTelemetryQuery } from './native-wallpaper-contract.mjs'
import { nativeVersionQuery, validNativeVersion } from './native-settings-contract.mjs'
import { NATIVE_PREVIEW_PATHS, nativePreviewQuery, validNativePreviewResponse } from './native-preview-contract.mjs'
import { NATIVE_EXCHANGE_PATHS, nativeExchangeQuery, validNativeExchangeResponse } from './native-exchange-contract.mjs'
import { nativeStockKlineQuery, validNativeStockKlineResponse } from './native-stock-kline-contract.mjs'
export function createNativePublic({fetchImpl=globalThis.fetch,clock=globalThis.Date}={}) {
  const PUBLIC_ONLY=true,Date=clock;
  const fetch=(input,options)=>{
    const url=new URL(input);
    if(url.origin!=='https://base.itab.link'||url.username||url.password||url.hash||!(PUBLIC_ENDPOINTS.has(url.pathname)||['/wallpaper/video/list','/wallpaper/list','/website/list'].includes(url.pathname)))throw Error('PUBLIC_TRANSPORT_REJECTED');
    return fetchImpl(url.href,{...options,method:'GET',headers:{Accept:'application/json'},redirect:'error',credentials:'omit',cache:'no-store'});
  };
const PUBLIC_ORIGIN = 'https://base.itab.link'
const PUBLIC_ENDPOINTS = new Set([
  '/api/bing', '/yiyan/random', '/yiyan/info',
  '/todayShici', '/tg/app/add', '/calendar/getHoliday',
  '/stock/quotes', '/stock/kline', '/stat/userHm', '/stat/engine',
  '/itab/todayMovie', '/itab/todayEnglish',
  '/api/top/list', '/api/top/category', '/api/getDate',
  '/itab/version',
  '/stat/searchEngienList', '/countdown/dayoff', '/api/getLocation',
  '/api/getWeather', '/api/weather/24', '/api/weather/city',
  '/wallpaper/category', '/wallpaper/random', '/wallpaper/unsplash',
  '/wallpaper/unsplash/category', '/wallhaven/category',
  '/bing/list', '/wallpaper/wallhaven',
  '/widget/list', '/widget/random',
  '/translate/supports', '/vgn/list',
  '/tomato/audio/list',
  '/exchangerate/list', '/exchangerate/query', '/exchangerate/history',
  '/xiayigejiaqi/list', '/sport/list', '/game/list'
])
const PUBLIC_TTL = new Map([
  ['/stock/kline', 60_000],
  ['/api/bing', 600_000], ['/yiyan/random', 30_000],
  // TodayShici's native “换一句” re-fetches a new random poem; never freeze it in a shared cache.
  ['/yiyan/info', 300_000], ['/todayShici', 0],
  ['/tg/app/add', 60_000], ['/calendar/getHoliday', 3_600_000],
  ['/stock/quotes', 20_000],
  ['/stat/userHm', 60_000], ['/stat/engine', 60_000],
  ['/itab/todayMovie', 600_000], ['/itab/todayEnglish', 600_000],
  ['/api/top/list', 60_000], ['/api/top/category', 3_600_000],
  ['/stat/searchEngienList', 600_000], ['/api/getDate', 0],
  ['/itab/version', 300_000],
  ['/countdown/dayoff', 600_000],
  // A server-proxied location cannot represent each visitor's client IP.
  // Never cache one location and accidentally share it among multiple users.
  ['/api/getLocation', 0],
  ['/api/getWeather', 120_000], ['/api/weather/24', 180_000],
  ['/api/weather/city', 300_000],
  ['/wallpaper/category', 600_000], ['/wallpaper/random', 0],
  ['/wallpaper/unsplash', 60_000],
  ['/wallpaper/unsplash/category', 600_000], ['/wallhaven/category', 600_000],
  ['/bing/list', 120_000], ['/wallpaper/wallhaven', 120_000],
  ['/widget/list', 120_000], ['/widget/random', 0],
  ['/translate/supports', 3_600_000], ['/vgn/list', 60_000],
  ['/tomato/audio/list', 3_600_000],
  ['/exchangerate/list', 86_400_000], ['/exchangerate/query', 60_000], ['/exchangerate/history', 300_000],
  ['/xiayigejiaqi/list', 3_600_000], ['/sport/list', 20_000],
  ['/game/list', 180_000]
])
const publicCache = new Map()
const WEATHER_PATHS = new Set(['/api/getWeather', '/api/weather/24', '/api/weather/city'])
const WEATHER_PARAMS = new Set(['location', 'type', 'country', 'city', 'lang', 'unit'])
// The native hot-search widget requires its selected ranking id and row count.
const TOP_PARAMS = new Set(['id', 'size', 'lang'])
const METADATA_PATHS = new Set([
  '/api/top/category', '/itab/todayEnglish', '/api/getDate', '/stat/engine',
  '/todayShici', '/yiyan/info'
])
// The original native Add panel fetches its promotional cards via GET.
// `size=all` is a literal catalog selector; this is not a write API.
const PROMOTION_PATH = '/tg/app/add'
const PROMOTION_PARAMS = new Set(['lang', 'size'])
const STOCK_PARAMS = new Set(['lang','secids'])
const HOLIDAY_PARAMS = new Set(['lang','year'])
const QUOTE_INFO_PARAMS = new Set(['lang','date'])
const METADATA_PARAMS = new Set(['lang'])
const SEARCH_ENGINE_PARAMS = new Set(['lang', 'page', 'size'])
const WALLPAPER_PUBLIC_PATHS = new Set([
  '/wallpaper/category', '/wallpaper/random', '/wallpaper/unsplash',
  '/wallpaper/unsplash/category', '/wallhaven/category'
])
const WALLPAPER_PARAMS = new Set([
  'source', 'category', 'categoryId', 'type', 'lang', 'page',
  'search', 'sort', 'order', 'width', 'height', 'color'
])
// Preserve iTab's built-in widget storefront. No additional UI or market.
const WIDGET_PATHS = new Set(['/widget/list', '/widget/random'])
const WIDGET_PARAMS = new Set(['lang', 'name', 'category', 'size', 'page'])
const WIDGET_EXTRA_PATHS = new Set(['/xiayigejiaqi/list', '/sport/list', '/game/list'])
const WIDGET_EXTRA_PARAMS = new Set(['lang', 'page', 'size'])
function nativePublicQuery(path, searchParams) {
  if (path === '/stock/kline') return nativeStockKlineQuery(searchParams).toString()
  if (NATIVE_EXCHANGE_PATHS.has(path)) return nativeExchangeQuery(path, searchParams).toString()
  if (NATIVE_PREVIEW_PATHS.has(path)) return nativePreviewQuery(path, searchParams).toString()
  if (path === '/itab/version') return nativeVersionQuery(searchParams)
  if (['/bing/list', '/wallpaper/wallhaven', '/wallpaper/random'].includes(path))
    return nativeWallpaperQuery(path, searchParams).toString()
  const allowed = WEATHER_PATHS.has(path) ? WEATHER_PARAMS
    : path === '/api/top/list' ? TOP_PARAMS
    : path === '/stat/searchEngienList' ? SEARCH_ENGINE_PARAMS
    : path === PROMOTION_PATH ? PROMOTION_PARAMS
    : path === '/stock/quotes' ? STOCK_PARAMS
    : path === '/calendar/getHoliday' ? HOLIDAY_PARAMS
    : path === '/yiyan/info' ? QUOTE_INFO_PARAMS
    : METADATA_PATHS.has(path) ? METADATA_PARAMS
    : WALLPAPER_PUBLIC_PATHS.has(path) ? WALLPAPER_PARAMS
    : WIDGET_PATHS.has(path) ? WIDGET_PARAMS
    : WIDGET_EXTRA_PATHS.has(path) ? WIDGET_EXTRA_PARAMS : null
  if (!allowed) return ''
  // Never forward raw query strings, arbitrary URLs, tokens or credentials.
  const filtered = new URLSearchParams()
  for (const [key, value] of searchParams) {
    if (!allowed.has(key) || value.length > 100 || /[\x00-\x1F\x7F]/.test(value)) continue
    if (WEATHER_PATHS.has(path) && key === 'unit' && !/^(?:m|i)$/.test(value)) continue
    if (path === PROMOTION_PATH && key === 'size' && value !== 'all') continue
    // iTab's original holiday calendar requests a specific year, while the
    // quote viewer can browse older entries by YYYYMMDD date.
    if (path === '/calendar/getHoliday' && key === 'year' && !/^20\d{2}$/.test(value)) continue
    if (path === '/yiyan/info' && key === 'date' && !/^20\d{6}$/.test(value)) continue
    // Only the original public market identifiers, never user search URLs or
    // arbitrary financial account/portfolio API query parameters.
    if (path === '/stock/quotes' && key === 'secids' &&
        !/^(?:\d{1,2}\.[A-Za-z0-9]{1,15})(?:,\d{1,2}\.[A-Za-z0-9]{1,15}){0,14}$/.test(value)) continue
    if ((METADATA_PATHS.has(path) || path === PROMOTION_PATH) && key === 'lang' &&
        !/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(value)) continue
    if ((path === '/calendar/getHoliday' || path === '/stock/quotes') &&
        key === 'lang' && !/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(value)) continue
    if (path === '/api/top/list') {
      if (key === 'id' && !/^[A-Za-z0-9_-]{1,40}$/.test(value)) continue
      if (key === 'size' && !/^(?:[1-9]|[1-9]\d|100)$/.test(value)) continue
      if (key === 'lang' && !/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(value)) continue
    }
    if (key === 'page' && value && !/^[1-9]\d{0,2}$/.test(value)) continue
    if (path === '/widget/random' && key === 'size' && value && !/^[1-9]\d?$/.test(value)) continue
    if (path === '/stat/searchEngienList' && key === 'size' && value && !/^(?:[1-9]|[1-9]\d|100)$/.test(value)) continue
    if ((METADATA_PATHS.has(path) || path === '/stat/searchEngienList') &&
        key === 'lang' && value && !/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(value)) continue
    filtered.set(key, value)
  }
  return filtered.toString()
}
async function nativePublic(path, searchParams = new URLSearchParams(), retried = false) {
  if (!PUBLIC_ENDPOINTS.has(path)) throw new Error('Unapproved iTab public route')
  const query = nativePublicQuery(path, searchParams)
  const key = path + (query ? '?' + query : '')
  const now = Date.now()
  const hit = publicCache.get(key)
  if (hit?.expires > now) return hit.data
  try {
  const response = await fetch(PUBLIC_ORIGIN + key, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(WIDGET_EXTRA_PATHS.has(path) ? 6_000 : 9_000)
  })
  if (!response.ok) throw new Error('Native iTab public content unavailable')
  const buffer = PUBLIC_ONLY ? await boundedPublicText(response, 100_000) : await response.text()
  if (Buffer.byteLength(buffer) > 100_000) throw new Error('Native public response too large')
  const json = JSON.parse(buffer)
  // The original sport provider currently returns code=200 with data=null.
  // Preserve that exact upstream state rather than inventing sports records.
  const validNullSport = path === '/sport/list' && json?.data === null
  // The original statistics endpoint currently returns code=200,data=null.
  // Preserve this exact state; never manufacture usage statistics.
  const validNullEngine = path === '/stat/engine' && json?.data === null
  const validDateNumber = path === '/api/getDate' &&
    Number.isSafeInteger(json?.data) && json.data >= 1_500_000_000_000 &&
    json.data < 10_000_000_000_000
  const validRandomWallpaper = path === '/wallpaper/random' && validNativeWallpaperResponse(path, json)
  const validVersionNumber = path === '/itab/version' && validNativeVersion(json)
  if (json?.code !== 200 || (!validNullSport && !validNullEngine && !validDateNumber && !validRandomWallpaper && !validVersionNumber &&
      (!json.data || typeof json.data !== 'object')))
    throw new Error('Native public response schema mismatch')
  if (path === '/itab/version' && !validVersionNumber)
    throw new Error('Original iTab version schema mismatch')
  if (NATIVE_PREVIEW_PATHS.has(path) && !validNativePreviewResponse(path, json))
    throw new Error('Original iTab add-preview schema mismatch')
  if (NATIVE_EXCHANGE_PATHS.has(path) && !validNativeExchangeResponse(path, json))
    throw new Error('Original iTab currency schema mismatch')
  if (path === '/stock/kline' && !validNativeStockKlineResponse(json, new URLSearchParams(query)))
    throw new Error('Original iTab stock chart schema mismatch')
  if (['/bing/list', '/wallpaper/wallhaven', '/wallpaper/random'].includes(path) &&
      !validNativeWallpaperResponse(path, json))
    throw new Error('Native wallpaper response schema mismatch')
  if (path === '/calendar/getHoliday' &&
      (!json.data || Array.isArray(json.data) ||
       typeof json.data !== 'object' || Object.keys(json.data).length > 200 ||
       !Object.entries(json.data).every(([date,entry]) =>
         /^\d{4}-\d{2}-\d{2}$/.test(date) && entry &&
         typeof entry.isWork === 'boolean' && typeof entry.isRest === 'boolean'))) {
    throw new Error('Original iTab holiday calendar schema mismatch')
  }
  if (path === '/stock/quotes' &&
      (!Array.isArray(json.data) || json.data.length > 30 ||
       !json.data.every((row) => row && typeof row.code === 'string' &&
         row.code.length <= 25 && typeof row.name === 'string' &&
         row.name.length <= 180 &&
         ['price','change','changePct'].every(key => row[key] == null ||
           (typeof row[key] === 'number' && Number.isFinite(row[key])))))) {
    throw new Error('Original iTab stock quotes schema mismatch')
  }
  if (path === '/todayShici' &&
      (!json.data || Array.isArray(json.data) ||
       typeof json.data.title !== 'string' || json.data.title.length > 250 ||
       typeof json.data.author !== 'string' || json.data.author.length > 150 ||
       typeof json.data.dynasty !== 'string' ||
       typeof json.data.content !== 'string' || json.data.content.length > 10000 ||
       (json.data.tags !== undefined &&
        (!Array.isArray(json.data.tags) || json.data.tags.length > 100)))) {
    throw new Error('iTab native poetry response schema mismatch')
  }
  if (path === '/yiyan/info' &&
      (!json.data || Array.isArray(json.data) ||
       typeof json.data._id !== 'string' ||
       typeof json.data.content !== 'string' || json.data.content.length > 2500 ||
       typeof json.data.author !== 'string' ||
       typeof json.data.from !== 'string' ||
       (typeof json.data.pic_url !== 'string' ||
        !Boolean(absolute(json.data.pic_url, PUBLIC_ORIGIN))))) {
    throw new Error('iTab native quote detail schema mismatch')
  }
  if (path === PROMOTION_PATH &&
      (!Array.isArray(json.data) || json.data.length > 30 ||
       !json.data.every((row) => row && typeof row.component === 'string' &&
         row.component.length <= 80 && typeof row.title === 'string' &&
         row.title.length <= 150))) {
    throw new Error('iTab native add-panel promotion schema mismatch')
  }
  if (path === '/api/top/list' &&
      (!Array.isArray(json.data) || json.data.length > 100 ||
       !json.data.every((item) => item && typeof item.title === 'string' &&
         item.title.length <= 200 && typeof item.link === 'string' &&
         /^https?:\/\//.test(item.link) && Boolean(absolute(item.link, PUBLIC_ORIGIN))))) {
    throw new Error('iTab native hot ranking schema mismatch')
  }
  if (path === '/api/getDate' && !validDateNumber)
    throw new Error('Original iTab server timestamp schema mismatch')
  if (path === '/api/top/category' &&
      (!Array.isArray(json.data) || json.data.length > 150 ||
       !json.data.every((item) => item && typeof item.id === 'string' &&
         typeof item.name === 'string' && typeof item.type === 'string' &&
         typeof item.category === 'string'))) {
    throw new Error('Original iTab ranking category schema mismatch')
  }
  if (path === '/itab/todayEnglish' &&
      (!json.data || Array.isArray(json.data) ||
       typeof json.data.content !== 'string' ||
       typeof json.data.note !== 'string' ||
       typeof json.data.picture !== 'string' ||
       typeof json.data.tts !== 'string' ||
       !/^https?:\/\//.test(json.data.picture) ||
       !/^https?:\/\//.test(json.data.tts) ||
       !/^\d{4}-\d{2}-\d{2}$/.test(json.data.dateline || ''))) {
    throw new Error('Original iTab daily English schema mismatch')
  }
  if (path === '/stat/searchEngienList' &&
      (!Array.isArray(json.data) || json.data.length > 100 ||
       !['count','page','size','pages'].every((key) => Number.isSafeInteger(json[key]) && json[key] >= 0) ||
       !json.data.every((item) => item && typeof item._id === 'string' &&
         typeof item.key === 'string' &&
         (item.title === undefined || typeof item.title === 'string') &&
         (item.href === undefined ||
           (typeof item.href === 'string' && /^https?:\/\//.test(item.href)))))) {
    // Official data includes a partially populated built-in provider.
    throw new Error('Original iTab search engine catalog schema mismatch')
  }
  if (WIDGET_PATHS.has(path)) {
    if (!Array.isArray(json.data) || json.data.length > 50 ||
        !json.data.every((item) => item && typeof item === 'object' &&
          typeof item._id === 'string' && typeof item.component === 'string' &&
          typeof item.type === 'string')) {
      throw new Error('Original iTab widget catalog schema mismatch')
    }
    if (path === '/widget/list' && !['count','page','size','pages'].every((key) =>
        Number.isSafeInteger(json[key]) && json[key] >= 0)) {
      throw new Error('Original iTab widget pagination schema mismatch')
    }
  }
  if (path === '/xiayigejiaqi/list' && !validNativeHolidays(json.data)) {
    throw new Error('iTab holiday widget schema mismatch')
  }
  if (path === '/game/list' &&
      (!Array.isArray(json.data) || json.data.length > 100 ||
       !Number.isSafeInteger(json.count) ||
       !json.data.every((item) => item && typeof item._id === 'string' &&
         typeof item.title === 'string'))) {
    throw new Error('iTab original mini-game widget schema mismatch')
  }
  if (path === '/sport/list' && json.data !== null &&
      !Array.isArray(json.data) && (typeof json.data !== 'object' || !json.data)) {
    throw new Error('iTab original sport widget schema mismatch')
  }
  const cacheTime = PUBLIC_TTL.get(path) || 0
  if (cacheTime > 0) {
    if (publicCache.size >= 150) publicCache.delete(publicCache.keys().next().value)
    publicCache.set(key, { expires: now + cacheTime, data: json })
  }
  return json
  } catch (error) {
    // Only these original widget preview GETs get one bounded retry.
    // Never retry any authenticated/uncertain mutating operation.
    if (!retried && WIDGET_EXTRA_PATHS.has(path)) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      return nativePublic(path, searchParams, true)
    }
    // Previously confirmed public data may bridge a short provider outage.
    // Mark it stale explicitly instead of manufacturing fresh results.
    if (hit && path !== '/stock/kline' && !NATIVE_EXCHANGE_PATHS.has(path) && Date.now() - hit.expires < 600_000) {
      return { ...hit.data, stale: true }
    }
    throw error
  }
}



const NATIVE_CATALOG_PATHS = new Set([
  '/website/list', '/wallpaper/list', '/wallpaper/video/list'
])
const NATIVE_CATALOG_PARAMS = new Set([
  'lang', 'type', 'page', 'name', 'source',
  'size', 'sort', 'order', 'category', 'categoryId', 'search'
])
const nativeCatalogCache = new Map()
async function nativeCatalog(path, searchParams = new URLSearchParams()) {
  if (!NATIVE_CATALOG_PATHS.has(path)) throw new Error('Unapproved original catalog route')
  const selected = new URLSearchParams()
  for (const [key, value] of searchParams) {
    if (!NATIVE_CATALOG_PARAMS.has(key)) continue
    if (value.length > 120 || /[\x00-\x1F\x7F]/.test(value)) continue
    if (key === 'page' && !/^[1-9]\d{0,3}$/.test(value)) continue
    selected.set(key, value)
  }
  if (!selected.has('page')) selected.set('page', '1')
  const wallpaperQuery = path === '/website/list' ? null : nativeWallpaperQuery(path, searchParams)
  const query = (wallpaperQuery || selected).toString()
  const random = wallpaperQuery?.get('sortKey') === 'random'
  const key = path + '?' + query
  const existing = nativeCatalogCache.get(key)
  if (!random && existing?.expires > Date.now()) return existing.payload

  // Strict fixed host, explicit path and safe query fields only.
  // No original user credentials, vendor token or browser cookies forwarded.
  const response = await fetch(PUBLIC_ORIGIN + key, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000)
  })
  if (!response.ok) throw new Error('Original public catalog unavailable')
  const raw = PUBLIC_ONLY ? await boundedPublicText(response, 700_000) : await response.text()
  if (Buffer.byteLength(raw) > 700_000) throw new Error('Original public catalog response too large')
  const payload = JSON.parse(raw)
  if (payload?.code !== 200 || !Array.isArray(payload.data) || payload.data.length > 100)
    throw new Error('Original public catalog schema mismatch')
  if (wallpaperQuery && !validNativeWallpaperResponse(path, payload))
    throw new Error('Original wallpaper catalog schema mismatch')
  const compatible = {
    ...payload,
    provenance: 'Original iTab public resource catalog',
    starter: false,
    stale: false
  }
  if (nativeCatalogCache.size >= 120) nativeCatalogCache.delete(nativeCatalogCache.keys().next().value)
  if (!random) nativeCatalogCache.set(key, { expires: Date.now() + 120_000, payload: compatible })
  return compatible
}


function absolute(v, base) {
  if (typeof v !== 'string' || v.length > 2000 || !v) return ''
  try {
    const u = new URL(v, base)
    return (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password) ? u.href : ''
  } catch { return '' }
}

  const paths=Object.freeze([...PUBLIC_ENDPOINTS,'/wallpaper/video/list','/wallpaper/list','/website/list']);
  return {paths,validateRequest:publicRequestStatus,validWallpaperTelemetryQuery,
    get(path,query){if(PUBLIC_ENDPOINTS.has(path))return nativePublic(path,query);if(['/wallpaper/video/list','/wallpaper/list','/website/list'].includes(path))return nativeCatalog(path,query);throw Error('PUBLIC_ROUTE_REJECTED')}};
}
