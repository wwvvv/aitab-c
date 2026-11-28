import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { templatePaths } from './template.mjs'

// Local transport only. It does not provision users, load .env, read originals,
// migrate a DB, or open a browser. Native frontend handling is injected by owner.
export async function startLocalServer({ runtime, host = '127.0.0.1', port = 18138, nativeHandler } = {}) {
  if (!(host === '127.0.0.1' || host === '0.0.0.0' && runtime?.config?.container === true) || !Number.isInteger(port) || port < 0 || port > 65535 ||
      typeof runtime?.handle !== 'function' || runtime.config?.mode !== 'local') throw Error('LITE_LOCAL_SERVER_INVALID')
  const configuredHost = new URL(runtime.config.origin).host.toLowerCase()
  const server = createServer(async (req, res) => {
    const controller=new AbortController()
    res.once('close',()=>controller.abort())
    try {
      // Listening on loopback is not sufficient protection against DNS rebinding.
      // The ephemeral-port exception exists only for explicitly requested port 0.
      const hostCount = req.rawHeaders.filter((_, index) => index % 2 === 0 && req.rawHeaders[index].toLowerCase() === 'host').length
      const receivedHost = typeof req.headers.host === 'string' ? req.headers.host.toLowerCase() : ''
      const actualHost = port === 0 ? `${host}:${server.address().port}` : configuredHost
      if (hostCount !== 1 || ![configuredHost, actualHost].includes(receivedHost)) {
        res.writeHead(403, { 'Cache-Control': 'no-store' }); res.end(); return
      }
      if (!req.url?.startsWith('/') || req.url.startsWith('//')) { res.writeHead(400); res.end(); return }
      const request = new Request(runtime.config.origin + req.url, {
        method: req.method, headers: req.headers, signal: controller.signal,
        ...(!['GET', 'HEAD'].includes(req.method) ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      })
      const pathname = new URL(request.url).pathname
      const handler = pathname.startsWith('/dtab/') || pathname.startsWith('/ddli-ai/') ? null : templatePaths.has(pathname) || runtime.publicPaths?.has(pathname) ? runtime.handle : nativeHandler
      const response = handler ? await handler(request) : new Response('Not found', { status: 404 })
      // Keep multiple Set-Cookie fields distinct when available.
      const headers = Object.fromEntries(response.headers)
      const cookies = response.headers.getSetCookie?.()
      if (cookies?.length) headers['set-cookie'] = cookies
      res.writeHead(response.status, headers)
      if (req.method === 'HEAD' || !response.body) res.end()
      else Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res)
    } catch { if (!res.headersSent) res.writeHead(503, { 'Cache-Control': 'no-store' }); res.end() }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.keepAliveTimeout = 5000
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => { server.off('error', reject); resolve() })
  })
  let closing
  return { server, url: `http://${host}:${server.address().port}`,
    close() {
      return closing ||= new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve())
        server.closeIdleConnections()
      })
    },
  }
}
