// Shared by generated Next Route Handlers and unit tests. Payload data/API paths
// never enter this handler. Only the public build origin is present in the bundle.
export function nativeResponse(request, bundle, configuredOrigin, target) {
  const headers = {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  }
  const send = (status, body, type = 'text/plain; charset=utf-8') =>
    new Response(request.method === 'HEAD' ? null : body, {status, headers: {...headers, 'Content-Type': type}})
  if (target !== 'makers') return send(404, 'Native delivery is not enabled')
  if (!bundle || configuredOrigin !== bundle.origin) return send(503, 'Native deployment origin is not configured')
  if (!['GET','HEAD'].includes(request.method)) return send(405, 'Read-only native delivery')
  const url = new URL(request.url)
  if (url.pathname === '/') return send(200, bundle.index, 'text/html; charset=utf-8')
  if (url.pathname === '/__dtab_storage_boot.mjs') {
    const pages = url.searchParams.getAll('page')
    if (pages.length > 1 || pages.length === 1 && pages[0] !== 'app') return send(400, 'Unknown native boot page')
    return send(200, pages[0] === 'app' ? bundle.appBoot : bundle.desktopBoot, 'text/javascript; charset=utf-8')
  }
  if (url.pathname.startsWith('/__dtab_media/')) return send(503, '媒体工具尚未开放')
  return send(404, 'Unknown native delivery route')
}
