// Same-origin gateway for the few resources the bundled front end names at run time.
// Everything the build already mirrored is served as a static file; this only covers
// values that are assembled from data (currencies, icon names, PDF fonts, guides).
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

brandPaths.set('brand/logo/avatar.png','/ddli.cn/brand/aitab-64.png')
brandPaths.set('brand/logo/logo.svg','/ddli.cn/brand/aitab.svg')
export function isLiveAssetPath(path) {
  return path.startsWith(prefix)
}

export function liveAssetTarget(requestUrl,proxy) {
  const url = new URL(requestUrl)
  if (!url.pathname.startsWith(prefix)) return null
  const relative = url.pathname.slice(prefix.length)
  if (relative.startsWith('alcy/')) {
    const match = /^alcy\/(bd|fj|lai|miku|mikump|moe|moemp|mp|pc|tx|xhl|ys|ysmp)\/([^/]+\.(?:jpe?g|png|webp|gif|avif))$/i.exec(relative)
    if (!match || (url.search && url.search !== '?w=480')) return null
    let name
    try { name = decodeURIComponent(match[2]) } catch { return null }
    if (/[\\/\x00-\x1f\x7f?#&]/.test(name)) return null
    return `https://t.alcy.cc/pic/${match[1]}/${encodeURIComponent(name)}${url.search}`
  }
  if (!safePath.test(relative) || relative.includes('..') || relative.includes('//')) return null
  // A directory never resolves to a file, and listing it would expose the upstream tree.
  if (relative.endsWith('/') || relative.split('/').length < 2) return null
  if (!roots.has(relative.split('/')[0])) return null
  if(!proxy?.files||!proxy.params?.variant)return null
  const target=new URL(proxy.files)
  if(target.origin!==proxy.files||target.protocol!=='https:')return null
  target.pathname='/'+relative
  for(const [name,value] of url.searchParams){
    if(name!=='variant'||target.search||!/^image\/[a-zA-Z0-9_,./-]{1,220}$/.test(value))return null
    target.searchParams.set(proxy.params.variant,value)
  }
  return target.href
}

export function createLiveAssets({fetchImpl = fetch,proxy,findMirror} = {}) {
  return async request => {
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "sandbox; frame-ancestors 'none'", 'X-Frame-Options': 'DENY' }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } })
    }
    const relative = new URL(request.url).pathname.slice(prefix.length)
    const brand = brandPaths.get(relative)
    if (brand) return new Response(null, { status: 302, headers: { ...headers, Location: brand, 'Cache-Control': 'public, max-age=604800' } })
    const target = liveAssetTarget(request.url,proxy)
    if (!target) return new Response(null, { status: 404, headers })
    const mirror=await findMirror?.(target);
    if(mirror)return new Response(null,{status:302,headers:{...headers,Location:mirror,'Cache-Control':'no-store'}});
    // Live media must not enter a shared cache.
    let upstream
    try {
      upstream = await fetchImpl(target, { redirect: 'manual', credentials:'omit',signal: AbortSignal.timeout(15_000),cache:'no-store' })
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
    out.set('Cache-Control','no-store')
    return new Response(request.method === 'HEAD' ? null : upstream.body, { status: 200, headers: out })
  }
}
