// Keeps the site usable when the iTab public data service is slow or down. It wraps the
// iTab-backed `get` only; data held in this site's own database never passes through it.
//  - Circuit breaker: after a few failures in a row, stop calling iTab for a while, so
//    hung requests do not use up the shared concurrency limit that local data also needs.
//  - Stale data: the last good answer for the same request is served, marked `stale`.
//    Market prices are never replayed. Answers older than their window are not used.
//  - A small built-in quote list for the home page, where an empty quote looks broken.
const HOUR = 3_600_000, DAY = 24 * HOUR
const WINDOWS = [[/^\/(stock|exchangerate)\//, 0], [/^\/api\/top\/list$/, 6 * HOUR], [/^\/(yiyan|todayShici|itab\/todayEnglish)/, 7 * DAY],
  [/^\/calendar\//, 30 * DAY], [/^\/itab\/todayMovie$/, 36 * HOUR]]
export const staleWindow = path => WINDOWS.find(([pattern]) => pattern.test(path))?.[1] ?? DAY

export const fallbackQuotes = Object.freeze([
  ['床前明月光，疑是地上霜。', '李白'], ['海内存知己，天涯若比邻。', '王勃'], ['会当凌绝顶，一览众山小。', '杜甫'],
  ['山重水复疑无路，柳暗花明又一村。', '陆游'], ['长风破浪会有时，直挂云帆济沧海。', '李白'], ['千里之行，始于足下。', '老子'],
  ['不积跬步，无以至千里。', '荀子'], ['业精于勤，荒于嬉。', '韩愈'], ['纸上得来终觉浅，绝知此事要躬行。', '陆游'],
  ['莫愁前路无知己，天下谁人不识君。', '高适'], ['落红不是无情物，化作春泥更护花。', '龚自珍'], ['沉舟侧畔千帆过，病树前头万木春。', '刘禹锡'],
  ['春色满园关不住，一枝红杏出墙来。', '叶绍翁'], ['欲穷千里目，更上一层楼。', '王之涣'], ['路漫漫其修远兮，吾将上下而求索。', '屈原'],
  ['三人行，必有我师焉。', '孔子'], ['天行健，君子以自强不息。', '周易'], ['采菊东篱下，悠然见南山。', '陶渊明'],
  ['大漠孤烟直，长河落日圆。', '王维'], ['宝剑锋从磨砺出，梅花香自苦寒来。', '佚名']].map(Object.freeze))
const FALLBACKS = {'/yiyan/random': (_query, random) => {
  const [hitokoto, author] = fallbackQuotes[Math.floor(random() * fallbackQuotes.length)]
  return {code: 200, data: {hitokoto, from: `-${author}-`}, msg: '加载成功', stale: true}
}}

// Failures of the service itself count towards the breaker; a reply this site refuses
// to use (schema or size problems) says nothing about whether the service is up.
const serviceFailure = error => error?.name === 'TimeoutError' || error?.name === 'AbortError' || error instanceof TypeError ||
  (/unavailable|status/i.test(error?.message || '') && !/schema|mismatch|too large|Unapproved/i.test(error?.message || ''))
const keyOf = (path, query) => path + '?' + [...(query || [])].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${k}=${v}`).join('&')

export function createDegrade({get, now = Date.now, random = Math.random, failureLimit = 3, pause = 60_000, maxEntries = 300}) {
  const store = new Map()
  let failures = 0, openUntil = 0
  const note = () => { failures++; if (failures >= failureLimit) openUntil = now() + pause }
  function recover(path, key, query, error) {
    const entry = store.get(key), window = staleWindow(path)
    if (entry && window > 0 && now() - entry.at <= window) return {...entry.payload, stale: true}
    const fallback = FALLBACKS[path]
    if (fallback) return fallback(query, random)
    throw error
  }
  return {
    async get(path, query) {
      const key = keyOf(path, query)
      if (openUntil > now()) return recover(path, key, query, Object.assign(Error('Public data service paused'), {code: 'PUBLIC_UPSTREAM_PAUSED'}))
      try {
        const payload = await get(path, query)
        // An answer the provider module already marked stale is not new evidence: do not
        // refresh the stored copy with it, and treat it as a sign the service is failing.
        if (payload?.stale === true) note()
        else {
          failures = 0
          store.delete(key); store.set(key, {at: now(), payload})
          if (store.size > maxEntries) store.delete(store.keys().next().value)
        }
        return payload
      } catch (error) {
        if (serviceFailure(error)) note()
        return recover(path, key, query, error)
      }
    },
    state: () => ({failures, paused: openUntil > now(), stored: store.size}),
  }
}
