// Same-origin gateway for the few resources the bundled front end names at run time.
// Everything the build already mirrored is served as a static file; this only covers
// values that are assembled from data (currencies, icon names, PDF fonts, guides).
const host = 'files.itab.link'
const prefix = '/aitab-assets/live/'
// Only reviewed first segments, so the route never becomes an open proxy.
const roots = new Set(['icons', 'tools-icon', 'itab', 'sdk', 'fonts', 'wallpaper', 'website', 'blog',
  // Icons uploaded by people before the upload route moved to this site.
  'icons-submit', 'user-website-icon-v2'])
const safePath = /^[A-Za-z0-9_-][A-Za-z0-9._~/-]{0,300}$/
const passthroughHeaders = ['content-type', 'content-length', 'etag', 'last-modified', 'content-encoding']
// Old saved icon URLs can have resize queries that were never in the mirror.
const brandPaths = new Map([
  ['icons/itab.svg', '/ddli.cn/brand/aitab.svg'],
  ['blog/avatar/default-avatar.png', '/ddli.cn/brand/aitab-192.png'],
  ['itab.link/logo/avatar.png', '/ddli.cn/brand/aitab-64.png'],
  ['itab.link/logo/logo.svg', '/ddli.cn/brand/aitab.svg'],
])

export function isLiveAssetPath(path) {
  return path.startsWith(prefix)
}

export function liveAssetTarget(requestUrl) {
  const url = new URL(requestUrl)
  if (!url.pathname.startsWith(prefix)) return null
  const relative = url.pathname.slice(prefix.length)
  if (!safePath.test(relative) || relative.includes('..') || relative.includes('//')) return null
  // A directory never resolves to a file, and listing it would expose the upstream tree.
  if (relative.endsWith('/') || relative.split('/').length < 2) return null
  if (!roots.has(relative.split('/')[0])) return null
  return `https://${host}/${relative}${url.search}`
}

export function createLiveAssets({fetchImpl = fetch} = {}) {
  return async request => {
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "sandbox; frame-ancestors 'none'", 'X-Frame-Options': 'DENY' }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } })
    }
    const relative = new URL(request.url).pathname.slice(prefix.length)
    const brand = brandPaths.get(relative)
    if (brand) return new Response(null, { status: 302, headers: { ...headers, Location: brand, 'Cache-Control': 'public, max-age=604800' } })
    const target = liveAssetTarget(request.url)
    if (!target) return new Response(null, { status: 404, headers })
    const uploaded = relative.startsWith('icons-submit/') || relative.startsWith('user-website-icon-v2/')
    let upstream
    try {
      upstream = await fetchImpl(target, { redirect: 'follow', signal: AbortSignal.timeout(15_000), ...(uploaded && {cache: 'no-store'}) })
    } catch {
      return new Response(null, { status: 502, headers: { ...headers, 'Cache-Control': 'no-store' } })
    }
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel()
      return new Response(null, { status: upstream.status === 404 ? 404 : 502, headers: { ...headers, 'Cache-Control': 'no-store' } })
    }
    const out = new Headers(headers)
    for (const name of passthroughHeaders) {
      const value = upstream.headers.get(name)
      if (value) out.set(name, value)
    }
    // A missing upstream type would be sniffed, so fall back to a neutral one.
    if (!out.has('content-type')) out.set('content-type', 'application/octet-stream')
    out.set('Cache-Control', uploaded ? 'no-store' : 'public, max-age=604800')
    return new Response(request.method === 'HEAD' ? null : upstream.body, { status: 200, headers: out })
  }
}
