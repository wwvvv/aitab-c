import test from 'node:test'
import assert from 'node:assert/strict'
import {createWeather,chineseAqi,DEFAULT_CITY,weatherIconCodes,iconUrl} from '../src/weather.mjs'
import {createPublic} from '../src/public.mjs'

const hours = Array.from({length: 168}, (_, i) => new Date(Date.UTC(2026, 10, 4, 0) + i * 3600_000).toISOString().slice(0, 16))
const days = Array.from({length: 7}, (_, i) => `2026-11-${String(4 + i).padStart(2, '0')}`)
const forecastBody = {current: {time: '2026-11-04T10:45', temperature_2m: 18.2, relative_humidity_2m: 94, weather_code: 80, wind_speed_10m: 0.6,
    wind_direction_10m: 124, surface_pressure: 1015.4},
  hourly: {time: hours, temperature_2m: hours.map((_, i) => 10 + i % 10), precipitation_probability: hours.map((_, i) => i % 3 ? null : 40),
    precipitation: hours.map(() => 0.26), weather_code: hours.map(() => 61), wind_speed_10m: hours.map(() => 14), wind_direction_10m: hours.map(() => 20)},
  daily: {time: days, weather_code: days.map(() => 3), temperature_2m_max: days.map(() => 19.4), temperature_2m_min: days.map(() => 12.6),
    precipitation_sum: days.map(() => 13.14), sunrise: days.map(d => d + 'T06:30'), sunset: days.map(d => d + 'T17:29')}}
const airBody = {current: {pm2_5: 15.5, pm10: 30, nitrogen_dioxide: 20, sulphur_dioxide: 5, ozone: 60, carbon_monoxide: 300}}
const geoBody = {results: [
  {id: 1800163, name: '南昌', latitude: 28.68396, longitude: 115.85306, timezone: 'Asia/Shanghai', country: '中国', admin1: '江西', admin2: '南昌市'},
  {id: 5, name: '无坐标', latitude: null, longitude: 1}]}

function fakeFetch(overrides = {}) {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push(String(url))
    const host = new URL(url).hostname
    const handler = overrides[host] ?? (() => null)
    const custom = await handler(url, options)
    if (custom) return custom
    const body = host === 'api.open-meteo.com' ? forecastBody : host === 'air-quality-api.open-meteo.com' ? airBody
      : host === 'geocoding-api.open-meteo.com' ? geoBody : null
    return body ? Response.json(body) : new Response('nope', {status: 500})
  }
  return {fetchImpl, calls}
}
const params = text => new URLSearchParams(text)
const COORDS = 'location=101240101&type=city&coords=115.89,28.68'

test('weather reply has the fields the original widget reads',async () => {
  const {fetchImpl} = fakeFetch(), weather = createWeather({fetchImpl})
  const {code, data} = await weather.get('/api/getWeather', params(COORDS))
  assert.equal(code, 200); assert.equal(data.status, 'ok')
  assert.deepEqual(data.now, {cond_code: 300, iconSrc: iconUrl(300), cond_txt: '阵雨', hum: '94', pcpn: '13.1', pres: '1015', tmp: 18, wind_dir: '东南风', wind_sc: '0'})
  assert.deepEqual(data.air_now_city, {qlty: '优', aqi: '30'}) // PM10 30 is the worst pollutant; assert.match(data.rain.txt, /空气质量优/)
  assert.deepEqual(data.sun, {rise: '06:30', set: '17:29'})
  assert.equal(data.daily_forecast.length, 7)
  assert.deepEqual(data.daily_forecast[0], {date: '2026-11-04', cond_txt_d: '阴', cond_code_d: 104, iconSrc: iconUrl(104), wind_sc: '3-4', tmp_max: '19', tmp_min: '13'})
})

test('every emitted icon code is one the adapter lists for mirroring',async () => {
  const {fetchImpl} = fakeFetch(), weather = createWeather({fetchImpl})
  const {data} = await weather.get('/api/weather/24', params(COORDS))
  for (const hour of data.hourly) assert.ok(weatherIconCodes.includes(Number(hour.icon)), hour.icon)
})

test('hourly forecast starts at the current local hour and has 24 rows',async () => {
  const {fetchImpl} = fakeFetch(), {data} = await createWeather({fetchImpl}).get('/api/weather/24', params(COORDS))
  assert.equal(data.hourly.length, 24); assert.equal(data.hourly[0].fxTime, '11-04 10:00'); assert.equal(data.hourly[23].fxTime, '11-05 09:00')
  assert.deepEqual(data.hourly[0], {fxTime: '11-04 10:00', icon: '305', iconSrc: iconUrl(305), text: '小雨', temp: 10, pop: null, pcpn: 0.3, wind_sc: 3, wind_dir: '北'})
  assert.equal(data.hourly[1].pop, null, 'a missing probability is not zero'); assert.equal(data.hourly[2].pop, 40)
})

test('missing or malformed coordinates answer politely without calling upstream',async () => {
  const {fetchImpl, calls} = fakeFetch(), weather = createWeather({fetchImpl})
  for (const bad of ['location=1', 'coords=abc', 'coords=200,10', 'coords=10,95', 'coords=115.89;28.68', 'coords=1,2,3'])
    assert.deepEqual((await weather.get('/api/getWeather', params(bad))).data, {status: 'error'}, bad)
  assert.deepEqual((await weather.get('/api/weather/24', params('coords=x'))).data, {updateTime: '', hourly: []})
  assert.equal(calls.length, 0)
})

test('air quality is optional, the forecast is not',async () => {
  const noAir = fakeFetch({'air-quality-api.open-meteo.com': () => new Response('x', {status: 503})})
  const {data} = await createWeather({fetchImpl: noAir.fetchImpl}).get('/api/getWeather', params(COORDS))
  assert.equal(data.status, 'ok'); assert.deepEqual(data.air_now_city, {}); assert.equal(data.rain, undefined)
  const noForecast = fakeFetch({'api.open-meteo.com': () => new Response('x', {status: 503})})
  await assert.rejects(createWeather({fetchImpl: noForecast.fetchImpl}).get('/api/getWeather', params(COORDS)))
})

test('incomplete forecast fails instead of inventing measurements and is not cached',async () => {
  let body = structuredClone(forecastBody)
  body.current.temperature_2m = null
  const {fetchImpl} = fakeFetch({'api.open-meteo.com': () => Response.json(body)})
  const weather = createWeather({fetchImpl})
  await assert.rejects(weather.get('/api/getWeather', params(COORDS)))
  body = structuredClone(forecastBody)
  body.current.temperature_2m = 0
  body.current.weather_code = 0
  assert.equal((await weather.get('/api/getWeather', params(COORDS))).data.now.tmp, 0)
})

test('missing hourly values stay missing while real zero stays zero',async () => {
  const body = structuredClone(forecastBody)
  body.hourly.temperature_2m[10] = null
  body.hourly.precipitation[10] = 0
  body.hourly.wind_speed_10m[10] = null
  const {fetchImpl} = fakeFetch({'api.open-meteo.com': () => Response.json(body)})
  const row = (await createWeather({fetchImpl}).get('/api/weather/24', params(COORDS))).data.hourly[0]
  assert.equal(row.temp, null); assert.equal(row.pcpn, 0); assert.equal(row.wind_sc, null)
})

test('repeat requests are cached per rounded place and expire',async () => {
  let clock = 1_000_000
  const {fetchImpl, calls} = fakeFetch(), weather = createWeather({fetchImpl, now: () => clock})
  const forecasts = () => calls.filter(url => url.startsWith('https://api.open-meteo.com/')).length
  await weather.get('/api/getWeather', params(COORDS)); await weather.get('/api/weather/24', params(COORDS))
  await weather.get('/api/getWeather', params('coords=115.894,28.676'))
  assert.equal(forecasts(), 1, 'same 0.01 degree cell shares one forecast')
  clock += 121_000; await weather.get('/api/getWeather', params(COORDS))
  assert.equal(forecasts(), 2)
  assert.equal(calls.filter(url => url.includes('air-quality')).length, 1, 'air quality lives longer than the forecast')
})

test('a failed upstream call is not cached',async () => {
  let fail = true
  const {fetchImpl, calls} = fakeFetch({'api.open-meteo.com': () => fail ? new Response('x', {status: 500}) : null}), weather = createWeather({fetchImpl})
  await assert.rejects(weather.get('/api/getWeather', params(COORDS)))
  fail = false
  assert.equal((await weather.get('/api/getWeather', params(COORDS))).data.status, 'ok')
  assert.ok(calls.length >= 3)
})

test('city search maps results to the original list rows',async () => {
  const {fetchImpl, calls} = fakeFetch(), weather = createWeather({fetchImpl})
  const {data} = await weather.get('/api/weather/city', params('location=%E5%8D%97%E6%98%8C&lang=cn'))
  assert.deepEqual(data, [{label: '江西-南昌市-南昌', tz: 'Asia/Shanghai', id: '1800163', name: '南昌', adm2: '南昌市', adm1: '江西', country: '中国', coords: '115.85,28.68'}])
  assert.match(calls[0], /name=%E5%8D%97%E6%98%8C/); assert.match(calls[0], /language=zh/); assert.match(calls[0], /count=20/)
  await weather.get('/api/weather/city', params('location=Nanchang&lang=en')); assert.match(calls[1], /language=en/)
  for (const bad of ['location=', 'location=' + 'a'.repeat(61), 'location=a%00b']) assert.deepEqual((await weather.get('/api/weather/city', params(bad))).data, [])
  assert.equal(calls.length, 2)
})

test('larger places come first and at most ten are returned',async () => {
  const many = {results: Array.from({length: 14}, (_, i) => ({id: i + 1, name: '上海', latitude: 30 + i / 100, longitude: 120, population: i === 12 ? 24_000_000 : i * 10}))}
  const {fetchImpl} = fakeFetch({'geocoding-api.open-meteo.com': () => Response.json(many)})
  const {data} = await createWeather({fetchImpl}).get('/api/weather/city', params('location=%E4%B8%8A%E6%B5%B7'))
  assert.equal(data.length, 10); assert.equal(data[0].id, '13'); assert.equal(data[1].id, '14')
})

test('automatic city consistently uses Nanchang, not the cloud server IP',async () => {
  const {fetchImpl, calls} = fakeFetch(), weather = createWeather({fetchImpl})
  for (const query of ['lang=cn', 'lang=en', '']) {
    const response = await weather.get('/api/getLocation', params(query))
    assert.equal(response.code, 200)
    assert.deepEqual(response.data, DEFAULT_CITY)
  }
  assert.equal(DEFAULT_CITY.name, '南昌')
  assert.equal(DEFAULT_CITY.id, '101240101')
  assert.equal(DEFAULT_CITY.coords, '115.89,28.68')
  assert.equal(DEFAULT_CITY.ip, '')
  assert.deepEqual(calls, [], 'location must not call an upstream with the server IP')
})

test('default city works even if every weather upstream is unavailable',async () => {
  const weather = createWeather({fetchImpl: async () => {throw Error('offline')}})
  assert.deepEqual((await weather.get('/api/getLocation', params('lang=cn'))).data, DEFAULT_CITY)
})

test('Chinese AQI follows the national breakpoints',() => {
  assert.deepEqual(chineseAqi({pm2_5: 35}), {aqi: 50, quality: '优', advice: chineseAqi({pm2_5: 1}).advice})
  assert.equal(chineseAqi({pm2_5: 75}).aqi, 100); assert.equal(chineseAqi({pm2_5: 75}).quality, '良')
  assert.equal(chineseAqi({pm2_5: 100}).aqi, 131); assert.equal(chineseAqi({pm2_5: 100}).quality, '轻度污染')
  assert.equal(chineseAqi({pm2_5: 1000}).aqi, 500); assert.equal(chineseAqi({pm2_5: 1000}).quality, '严重污染')
  assert.equal(chineseAqi({pm2_5: 10, ozone: 250}).aqi, 125, 'the worst pollutant decides')
  assert.equal(chineseAqi({carbon_monoxide: 10_000}).aqi, 100, 'carbon monoxide counts in mg/m3')
  assert.equal(chineseAqi({}), null); assert.equal(chineseAqi({pm2_5: -1, pm10: NaN}), null)
})

test('only fixed Open-Meteo addresses are requested for weather',async () => {
  const {fetchImpl, calls} = fakeFetch(), weather = createWeather({fetchImpl})
  await weather.get('/api/getWeather', params(COORDS + '&country=http://evil.test/')); await weather.get('/api/weather/city', params('location=http://evil.test/&lang=cn'))
  await weather.get('/api/getLocation', params(''))
  const hosts = new Set(calls.map(url => new URL(url).hostname))
  assert.deepEqual([...hosts].sort(), ['air-quality-api.open-meteo.com', 'api.open-meteo.com', 'geocoding-api.open-meteo.com'])
  assert.ok(calls.every(url => !url.includes('evil')) || calls.filter(url => url.includes('evil')).every(url => url.includes('name=http')))
})

test('public routes serve weather from the adapter, not from iTab',async () => {
  const {fetchImpl, calls} = fakeFetch()
  const pub = createPublic({origin: 'https://tab.example', fetchImpl, weather: createWeather({fetchImpl})})
  const get = async path => pub.handle(new Request('https://tab.example' + path))
  const response = await get('/api/getWeather?location=101240101&type=city&country=%E4%B8%AD%E5%9B%BD&coords=115.89,28.68')
  assert.equal(response.status, 200); assert.equal((await response.json()).data.now.cond_code, 300)
  assert.ok(calls.every(url => !url.includes('base.itab.link')))
  const city = await get('/api/weather/city?location=%E5%8D%97%E6%98%8C&lang=cn'); assert.equal((await city.json()).data[0].id, '1800163')
  assert.equal((await get('/api/weather/24?location=1&unit=m&coords=115.89,28.68')).status, 200)
  assert.equal((await get('/api/getWeather?token=1&coords=115.89,28.68')).status, 400, 'forbidden parameter names are still rejected')
})
