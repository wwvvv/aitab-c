// Same-origin copy of the daily Bing picture. The front end shows the address the
// upstream接口 returns, so it is rewritten to this route; only Bing's picture path
// is accepted and the query keeps its documented parameters.
const prefix = '/bing-assets/'
const target = 'https://cn.bing.com/'
const query = /^[A-Za-z0-9._~%=&,:+-]*$/
const passthrough = ['content-type', 'content-length', 'etag', 'last-modified', 'content-encoding']

export function isBingAssetPath(path) {
  return path.startsWith(prefix)
}

export function bingAssetTarget(requestUrl) {
  const url = new URL(requestUrl)
  if (!url.pathname.startsWith(prefix)) return null
  // The upstream feed writes a double slash before th; accept it once.
  const relative = url.pathname.slice(prefix.length).replace(/^\/+/, '')
  if (relative !== 'th') return null
  if (url.search && !query.test(url.search.slice(1))) return null
  return target + relative + url.search
}

export function createBingAssets({ fetchImpl = fetch } = {}) {
  return async request => {
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "sandbox; frame-ancestors 'none'", 'X-Frame-Options': 'DENY' }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } })
    }
    const url = bingAssetTarget(request.url)
    if (!url) return new Response(null, { status: 404, headers })
    let upstream
    try {
      upstream = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) })
    } catch {
      return new Response(null, { status: 502, headers: { ...headers, 'Cache-Control': 'no-store' } })
    }
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel()
      return new Response(null, { status: upstream.status === 404 ? 404 : 502, headers: { ...headers, 'Cache-Control': 'no-store' } })
    }
    const out = new Headers(headers)
    for (const name of passthrough) {
      const value = upstream.headers.get(name)
      if (value) out.set(name, value)
    }
    if (!out.has('content-type')) out.set('content-type', 'image/jpeg')
    // The picture changes once a day; an hour of local reuse is enough.
    out.set('Cache-Control', 'public, max-age=3600')
    return new Response(request.method === 'HEAD' ? null : upstream.body, { status: 200, headers: out })
  }
}
