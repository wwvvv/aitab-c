// Weather, hourly forecast and city search for the original weather widget, served in
// the response shapes the front end already reads. Data: Open-Meteo.com (CC BY 4.0,
// free for non-commercial use only; the site must credit it). Use the default city
// instead of confusing the cloud server's outbound IP with a visitor's location.
const FORECAST = 'https://api.open-meteo.com/v1/forecast'
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality'
const GEOCODING = 'https://geocoding-api.open-meteo.com/v1/search'
export const weatherPaths = new Set(['/api/getWeather', '/api/weather/24', '/api/weather/city', '/api/getLocation'])
export const attribution = Object.freeze({text: 'Open-Meteo.com', url: 'https://open-meteo.com/'})
export const DEFAULT_CITY = Object.freeze({name: '南昌', id: '101240101', lat: '28.68', lon: '115.89', coords: '115.89,28.68',
  adm2: '南昌市', adm1: '江西省', country: '中国', tz: 'Asia/Shanghai', utcOffset: '+08:00', isDst: '0', type: 'city', rank: '10', ip: ''})

// WMO weather code -> [QWeather icon code the front end understands, Chinese text].
const WMO = new Map(Object.entries({0: [100, '晴'], 1: [102, '少云'], 2: [101, '多云'], 3: [104, '阴'], 45: [501, '雾'], 48: [501, '雾'],
  51: [309, '毛毛雨'], 53: [309, '毛毛雨'], 55: [309, '毛毛雨'], 56: [313, '冻雨'], 57: [313, '冻雨'],
  61: [305, '小雨'], 63: [306, '中雨'], 65: [307, '大雨'], 66: [313, '冻雨'], 67: [313, '冻雨'],
  71: [400, '小雪'], 73: [401, '中雪'], 75: [402, '大雪'], 77: [400, '小雪'],
  80: [300, '阵雨'], 81: [300, '阵雨'], 82: [301, '强阵雨'], 85: [407, '阵雪'], 86: [407, '阵雪'],
  95: [302, '雷阵雨'], 96: [304, '雷阵雨伴有冰雹'], 99: [304, '雷阵雨伴有冰雹']}))
export const weatherIconCodes = Object.freeze([...new Set([...WMO.values()].map(([code]) => code))].sort())
// The original address travels in the payload; each server maps it to a mirrored
// file (Node API) or a same-origin route (Workers), so the card never calls the CDN.
export const iconUrl = code => `https://files.itab.link/itab/weather/icon/${code}-fill.svg`
const condition = wmo => {
  const value = WMO.get(String(wmo))
  if (!value) throw fail(502)
  return value
}

const beaufort = kmh => [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118].filter(limit => kmh >= limit).length
const compass = degrees => ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round((((degrees % 360) + 360) % 360) / 45) % 8]
const dailyWind = scale => scale <= 2 ? '<3' : `${scale}-${scale + 1}`

// China's AQI (HJ 633-2012) from modelled pollutant concentrations: an approximation,
// not station measurements. Each row is [concentration, index] breakpoints.
const LEVELS = [0, 50, 100, 150, 200, 300, 400, 500]
const bands = concentrations => concentrations.map((value, i) => [value, LEVELS[i]])
const POLLUTANTS = {pm2_5: bands([0, 35, 75, 115, 150, 250, 350, 500]), pm10: bands([0, 50, 150, 250, 350, 420, 500, 600]),
  nitrogen_dioxide: bands([0, 100, 200, 700, 1200, 2340, 3090, 3840]), sulphur_dioxide: bands([0, 150, 500, 650, 800]),
  ozone: bands([0, 160, 200, 300, 400, 800, 1000, 1200]), carbon_monoxide: bands([0, 5, 10, 35, 60, 90, 120, 150])}
function subIndex(table, value) {
  if (!Number.isFinite(value) || value < 0) return null
  for (let i = 1; i < table.length; i++) {
    const [high, indexHigh] = table[i], [low, indexLow] = table[i - 1]
    if (value <= high) return Math.round((indexHigh - indexLow) / (high - low) * (value - low) + indexLow)
  }
  return table.at(-1)[1]
}
export function chineseAqi(current = {}) {
  const values = {...current, carbon_monoxide: current.carbon_monoxide / 1000} // ug/m3 -> mg/m3
  const indexes = Object.entries(POLLUTANTS).map(([name, table]) => subIndex(table, values[name])).filter(v => v !== null)
  if (!indexes.length) return null
  const aqi = Math.max(...indexes)
  const [quality, advice] = aqi <= 50 ? ['优', '空气质量优，各类人群可正常活动。']
    : aqi <= 100 ? ['良', '空气质量可接受，极少数敏感人群请减少户外长时间运动。']
    : aqi <= 150 ? ['轻度污染', '敏感人群应减少长时间户外活动。']
    : aqi <= 200 ? ['中度污染', '建议减少户外活动，外出可佩戴口罩。']
    : aqi <= 300 ? ['重度污染', '建议尽量留在室内，外出请做好防护。']
    : ['严重污染', '请避免户外活动，外出必须做好防护。']
  return {aqi, quality, advice}
}

const fail = status => Object.assign(Error('Weather request rejected'), {status})
function coordinates(value) {
  const match = /^(-?\d{1,3}(?:\.\d{1,6})?),(-?\d{1,2}(?:\.\d{1,6})?)$/.exec(value || '')
  if (!match) return null
  const lon = Number(match[1]), lat = Number(match[2])
  return Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? {lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100} : null
}
// A day's wind level reads closer to the daily mean than to its single strongest gust.
const meanWind = (hours, day) => {
  const speeds = hours.wind_speed_10m.slice(day * 24, day * 24 + 24).filter(Number.isFinite)
  return speeds.length ? speeds.reduce((sum, v) => sum + v, 0) / speeds.length : null
}
const hourText = iso => `${iso.slice(5, 10)} ${iso.slice(11, 16)}`
function validateForecast(value) {
  const {current, daily, hourly} = value || {}
  const finite = (object, keys) => keys.every(key => Number.isFinite(object?.[key]))
  const times = list => Array.isArray(list) && list.length > 0 && list.every(time => typeof time === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(time))
  const series = (object, keys, length, valid) => keys.every(key => Array.isArray(object?.[key]) && object[key].length >= length && object[key].slice(0, length).every(valid))
  if (!finite(current, ['temperature_2m','relative_humidity_2m','weather_code','wind_speed_10m','wind_direction_10m','surface_pressure']) ||
      !times([current?.time]) || !Array.isArray(daily?.time) || !daily.time.length ||
      !daily.time.every(date => typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date)) ||
      !series(daily, ['weather_code','temperature_2m_max','temperature_2m_min','precipitation_sum'], daily.time.length, Number.isFinite) ||
      !series(daily, ['sunrise','sunset'], daily.time.length, time => times([time])) ||
      !times(hourly?.time) || !series(hourly, ['temperature_2m','precipitation_probability','precipitation','weather_code','wind_speed_10m','wind_direction_10m'],
        hourly.time.length, number => number === null || Number.isFinite(number)) ||
      !WMO.has(String(current.weather_code)) || daily.weather_code.some(code => !WMO.has(String(code))) ||
      hourly.weather_code.some(code => code !== null && !WMO.has(String(code)))) throw fail(502)
  return value
}

export function createWeather({fetchImpl = globalThis.fetch, now = Date.now, ttl = {forecast: 120_000, air: 600_000, city: 300_000}} = {}) {
  const cache = new Map()
  // Same place and window share one upstream call; the cache is bounded.
  function cached(key, lifetime, load) {
    const hit = cache.get(key), time = now()
    if (hit && hit.expires > time) return hit.value
    const value = load().catch(error => { cache.delete(key); throw error })
    cache.set(key, {expires: time + lifetime, value})
    if (cache.size > 500) cache.delete(cache.keys().next().value)
    return value
  }
  async function json(url, timeout = 8000) {
    const response = await fetchImpl(url, {redirect: 'error', headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(timeout)})
    if (!response.ok) throw fail(502)
    const text = await response.text()
    if (text.length > 2_000_000) throw fail(502)
    return JSON.parse(text)
  }
  const query = values => new URLSearchParams(values).toString()
  const forecast = ({lat, lon}) => cached(`f:${lat},${lon}`, ttl.forecast, async () => validateForecast(await json(`${FORECAST}?${query({latitude: lat, longitude: lon, timezone: 'auto', forecast_days: 7,
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure',
    hourly: 'temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset'})}`)))
  const air = ({lat, lon}) => cached(`a:${lat},${lon}`, ttl.air, () => json(`${AIR}?${query({latitude: lat, longitude: lon, timezone: 'auto',
    current: 'pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,ozone,carbon_monoxide'})}`))

  const reply = (data, msg = '请求成功') => ({code: 200, data, msg})
  const icon = code => ({iconSrc: iconUrl(code)})

  async function weather(params) {
    const place = coordinates(params.get('coords'))
    if (!place) return reply({status: 'error'}, '缺少城市坐标')
    const [main, quality] = await Promise.allSettled([forecast(place), air(place)])
    if (main.status === 'rejected') throw main.reason
    const {current, daily} = main.value
    const [code, text] = condition(current.weather_code), speed = beaufort(current.wind_speed_10m)
    const aqi = quality.status === 'fulfilled' ? chineseAqi(quality.value.current) : null
    return reply({status: 'ok', ...(aqi ? {rain: {txt: aqi.advice}} : {}),
      now: {cond_code: code, ...icon(code), cond_txt: text, hum: String(Math.round(current.relative_humidity_2m)),
        pcpn: String(Math.round(daily.precipitation_sum[0] * 10) / 10), pres: String(Math.round(current.surface_pressure)),
        tmp: Math.round(current.temperature_2m), wind_dir: compass(current.wind_direction_10m) + '风', wind_sc: String(speed)},
      air_now_city: aqi ? {qlty: aqi.quality, aqi: String(aqi.aqi)} : {},
      sun: {rise: daily.sunrise[0].slice(11, 16), set: daily.sunset[0].slice(11, 16)},
      daily_forecast: daily.time.map((date, i) => {
        const [dayCode, dayText] = condition(daily.weather_code[i]), wind = meanWind(main.value.hourly, i)
        return {date, cond_txt_d: dayText, cond_code_d: dayCode, ...icon(dayCode), wind_sc: wind === null ? null : dailyWind(beaufort(wind)),
          tmp_max: String(Math.round(daily.temperature_2m_max[i])), tmp_min: String(Math.round(daily.temperature_2m_min[i]))}
      })})
  }

  async function hourly(params) {
    const place = coordinates(params.get('coords'))
    if (!place) return reply({updateTime: '', hourly: []})
    const {current, hourly: hours} = await forecast(place)
    const start = hours.time.indexOf(current.time.slice(0, 13) + ':00')
    if (start < 0) throw fail(502)
    return reply({updateTime: current.time, hourly: hours.time.slice(start, start + 24).map((time, k) => {
      const i = start + k, weather = hours.weather_code[i] === null ? null : condition(hours.weather_code[i])
      return {fxTime: hourText(time), icon: weather ? String(weather[0]) : null, ...(weather ? icon(weather[0]) : {}), text: weather?.[1] ?? null,
        temp: hours.temperature_2m[i] === null ? null : Math.round(hours.temperature_2m[i]),
        pop: hours.precipitation_probability[i] === null ? null : Math.round(hours.precipitation_probability[i]),
        pcpn: hours.precipitation[i] === null ? null : Math.round(hours.precipitation[i] * 10) / 10,
        wind_sc: hours.wind_speed_10m[i] === null ? null : beaufort(hours.wind_speed_10m[i]),
        wind_dir: hours.wind_direction_10m[i] === null ? null : compass(hours.wind_direction_10m[i])}
    })})
  }

  async function cities(params) {
    const name = (params.get('location') || '').trim()
    if (!name || name.length > 60 || /[\x00-\x1f\x7f]/.test(name)) return reply([])
    const language = /^en/i.test(params.get('lang') || '') ? 'en' : 'zh'
    // Many villages share a city's name; look at more matches and show the larger places first.
    const found = await cached(`c:${language}:${name.toLowerCase()}`, ttl.city, () => json(`${GEOCODING}?${query({name, count: 20, language, format: 'json'})}`))
    const matches = (found.results || []).filter(r => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
      .sort((a, b) => (b.population || 0) - (a.population || 0)).slice(0, 10)
    return reply(matches.map(r => ({
      label: [...new Set([r.admin1, r.admin2, r.name].filter(Boolean))].join('-'), tz: r.timezone || '', id: String(r.id), name: r.name,
      adm2: r.admin2 || r.admin1 || r.name, adm1: r.admin1 || '', country: r.country || '', coords: `${r.longitude.toFixed(2)},${r.latitude.toFixed(2)}`})))
  }

  // The cloud API cannot infer a visitor's city from its own outgoing IP.
  // The native widget still lets the visitor select and save a city manually.
  async function location() {
    return reply({...DEFAULT_CITY}, '加载成功')
  }

  return {paths: weatherPaths, get(path, params) {
    if (path === '/api/getWeather') return weather(params)
    if (path === '/api/weather/24') return hourly(params)
    if (path === '/api/weather/city') return cities(params)
    if (path === '/api/getLocation') return location()
    throw fail(404)
  }}
}
