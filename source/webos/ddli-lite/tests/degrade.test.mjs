import test from 'node:test'
import assert from 'node:assert/strict'
import {createDegrade,staleWindow,fallbackQuotes} from '../src/degrade.mjs'
import {createPublic} from '../src/public.mjs'

const HOUR = 3_600_000
const q = text => new URLSearchParams(text)
const down = () => Object.assign(Error('Native iTab public content unavailable'))
function harness(options = {}) {
  let clock = 1_000_000, mode = 'ok', calls = 0
  const get = async (path, query) => {
    calls++
    if (mode === 'fail') throw down()
    if (mode === 'timeout') throw Object.assign(Error('timed out'), {name: 'TimeoutError'})
    if (mode === 'schema') throw Error('iTab holiday widget schema mismatch')
    if (mode === 'native-stale') return {code: 200, data: ['old'], stale: true}
    return {code: 200, data: [path, query.toString(), calls]}
  }
  const degrade = createDegrade({get, now: () => clock, random: () => 0, ...options})
  return {degrade, calls: () => calls, set: value => { mode = value }, advance: ms => { clock += ms }}
}
test('local namespace maps only approved public reads to the original provider',async()=>{
  const calls=[]
  const service=createPublic({origin:'https://example.test',fetchImpl:async url=>{calls.push(url);return new Response(JSON.stringify({code:200,data:2331}),{headers:{'content-type':'application/json'}})}})
  assert.ok(service.paths.has('/aitab/version'))
  assert.ok(!service.paths.has('/itab/version'))
  assert.equal((await service.degrade.get('/aitab/version',q('type=update'))).data,2331)
  assert.equal(calls[0],'https://base.itab.link/itab/version?type=update')
})


test('good answers pass through untouched',async () => {
  const h = harness(), reply = await h.degrade.get('/api/top/list', q('id=a&size=3'))
  assert.deepEqual(reply, {code: 200, data: ['/api/top/list', 'id=a&size=3', 1]}); assert.equal(reply.stale, undefined)
})

test('a failure serves the last good answer for the same request, marked stale',async () => {
  const h = harness(); const fresh = await h.degrade.get('/api/top/list', q('id=a&size=3'))
  h.set('fail'); h.advance(2 * HOUR)
  assert.deepEqual(await h.degrade.get('/api/top/list', q('size=3&id=a')), {...fresh, stale: true}, 'parameter order does not matter')
  await assert.rejects(h.degrade.get('/api/top/list', q('id=b&size=3')), /unavailable/, 'a different request has nothing stored')
})

test('stored answers expire per kind of data',async () => {
  const h = harness({failureLimit: 100}) // keep the breaker out of this test
  for (const path of ['/api/top/list', '/yiyan/info', '/aitab/todayMovie', '/countdown/dayoff']) await h.degrade.get(path, q(''))
  h.set('fail'); h.advance(7 * HOUR)
  await assert.rejects(h.degrade.get('/api/top/list', q('')), /unavailable/, 'hot lists last 6 hours')
  assert.equal((await h.degrade.get('/yiyan/info', q(''))).stale, true)
  assert.equal((await h.degrade.get('/aitab/todayMovie', q(''))).stale, true)
  h.advance(30 * HOUR)
  await assert.rejects(h.degrade.get('/aitab/todayMovie', q('')), /unavailable/); await assert.rejects(h.degrade.get('/countdown/dayoff', q('')), /unavailable/)
  assert.equal(staleWindow('/calendar/getHoliday'), 30 * 24 * HOUR); assert.equal(staleWindow('/something/else'), 24 * HOUR)
})

test('market prices are never replayed',async () => {
  const h = harness()
  for (const path of ['/stock/quotes', '/stock/kline', '/exchangerate/query']) { await h.degrade.get(path, q('x=1')); assert.equal(staleWindow(path), 0) }
  h.set('fail')
  for (const path of ['/stock/quotes', '/stock/kline', '/exchangerate/query']) await assert.rejects(h.degrade.get(path, q('x=1')), /unavailable/)
})

test('after repeated failures iTab is left alone for a while, then tried again',async () => {
  const h = harness(); await h.degrade.get('/countdown/dayoff', q(''))
  h.set('fail')
  for (let i = 0; i < 3; i++) await h.degrade.get('/countdown/dayoff', q('')).catch(() => {})
  assert.equal(h.calls(), 4); assert.deepEqual(h.degrade.state(), {failures: 3, paused: true, stored: 1})
  const stale = await h.degrade.get('/countdown/dayoff', q('')); assert.equal(stale.stale, true)
  await assert.rejects(h.degrade.get('/api/top/list', q('')), /paused/)
  assert.equal(h.calls(), 4, 'no upstream call while paused')
  h.advance(61_000); h.set('ok')
  assert.equal((await h.degrade.get('/api/top/list', q(''))).stale, undefined); assert.equal(h.degrade.state().paused, false); assert.equal(h.calls(), 5)
})

test('a failed trial after the pause pauses again at once',async () => {
  const h = harness(); h.set('timeout')
  for (let i = 0; i < 3; i++) await h.degrade.get('/a', q('')).catch(() => {})
  h.advance(61_000)
  await h.degrade.get('/a', q('')).catch(() => {})
  assert.equal(h.calls(), 4); assert.equal(h.degrade.state().paused, true)
  await h.degrade.get('/a', q('')).catch(() => {}); assert.equal(h.calls(), 4)
})

test('replies this site refuses do not count as the service being down',async () => {
  const h = harness(); h.set('schema')
  for (let i = 0; i < 6; i++) await assert.rejects(h.degrade.get('/xiayigejiaqi/list', q('')), /schema mismatch/)
  assert.equal(h.calls(), 6); assert.equal(h.degrade.state().paused, false)
})

test('a stale answer from the provider is not stored again and counts as a warning',async () => {
  const h = harness(); await h.degrade.get('/countdown/dayoff', q('')); h.set('native-stale')
  const reply = await h.degrade.get('/countdown/dayoff', q('')); assert.equal(reply.stale, true)
  h.advance(25 * HOUR); h.set('fail')
  await assert.rejects(h.degrade.get('/countdown/dayoff', q('')), /unavailable/, 'the original copy keeps its own age')
  assert.equal(h.degrade.state().failures, 2, 'the stale answer and the failure each count once')
})

test('the quote has a built-in fallback of the same shape, others do not',async () => {
  const h = harness(); h.set('fail')
  const reply = await h.degrade.get('/yiyan/random', q(''))
  assert.deepEqual(reply, {code: 200, data: {hitokoto: fallbackQuotes[0][0], from: `-${fallbackQuotes[0][1]}-`}, msg: '加载成功', stale: true})
  assert.ok(fallbackQuotes.every(([text, author]) => text && author && text.length < 40))
  await assert.rejects(h.degrade.get('/aitab/todayMovie', q('')), /unavailable/)
  const last = createDegrade({get: async () => { throw down() }, random: () => 0.999999})
  assert.equal((await last.get('/yiyan/random', q(''))).data.hitokoto, fallbackQuotes.at(-1)[0])
})

test('the stored answers are bounded',async () => {
  const h = harness({maxEntries: 5})
  for (let i = 0; i < 9; i++) await h.degrade.get('/countdown/dayoff', q('n=' + i))
  assert.equal(h.degrade.state().stored, 5)
  h.set('fail')
  await assert.rejects(h.degrade.get('/countdown/dayoff', q('n=0')), /unavailable/); assert.equal((await h.degrade.get('/countdown/dayoff', q('n=8'))).stale, true)
})

test('through the public routes: local data keeps working and the quote survives an outage',async () => {
  let remote = 0
  const fetchImpl = async url => { if (new URL(url).hostname === 'base.itab.link') { remote++; throw new TypeError('fetch failed') } return new Response('no', {status: 500}) }
  const websites = {listPublic: async () => ({code: 200, data: [{name: 'local'}]})}
  const pub = createPublic({origin: 'https://tab.example', fetchImpl, websites})
  const get = path => pub.handle(new Request('https://tab.example' + path))
  const quote = await get('/yiyan/random'); assert.equal(quote.status, 200); assert.ok((await quote.json()).data.hitokoto)
  for (const path of ['/api/top/list?id=a&size=3', '/aitab/todayMovie?date=20261104', '/countdown/dayoff']) assert.equal((await get(path)).status, 502, path)
  assert.equal(pub.degrade.state().paused, true)
  const before = remote
  assert.equal((await get('/api/top/category')).status, 502); assert.equal(remote, before, 'paused: iTab is not called')
  assert.equal((await (await get('/website/list?page=1')).json()).data[0].name, 'local', 'local data is not affected')
})
