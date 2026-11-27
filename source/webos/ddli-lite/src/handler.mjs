import { readCookie, validCSRF, validDesktop, emptyApps } from '../../ddli-api/src/lib/contracts.mjs'
import { performDesktopReset } from '../../ddli-api/src/lib/desktop-reset.mjs'
import { createTemplate } from './template.mjs'

const reply = (status, value) => Response.json(value, { status, headers: {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
} })
async function json(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) throw { status: 415 }
  if (!request.body) throw { status: 400 }
  const reader = request.body.getReader(), chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 510000) { void reader.cancel().catch(() => {}); throw { status: 413 } }
      chunks.push(value)
    }
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw { status: 400 }
    return value
  } catch (error) { throw { status: error.status || 400 } }
  finally { reader.releaseLock() }
}

// First vertical slice: native documents only. No executable login fallback or
// "authenticated" caller identity. The repository verifies the cookie in PG.
export function createDocumentHandler({ documents, origin, csrfSecret, initialDesktop, loadTemplate, authorizeDesktopWrite, decodeDesktop, allowLocal = false, cookieName = "ddli_web_token" }) {
  const url = new URL(origin)
  const local = allowLocal && url.protocol === 'http:' && ['127.0.0.1','localhost'].includes(url.hostname)
  if (url.origin !== origin || (url.protocol !== 'https:' && !local) || typeof csrfSecret !== 'string' ||
      csrfSecret.length < 32 || !validDesktop(initialDesktop)) throw Error('Invalid lite configuration')
  const defaults = structuredClone(initialDesktop)
  const template = createTemplate(defaults)
  return async request => {
    const path = new URL(request.url).pathname
    if (!['/dtab/desktop', '/dtab/apps', '/dtab/desktop/reset'].includes(path)) return reply(404, { code: 404, msg: 'Route not implemented' })
    const reset = path === '/dtab/desktop/reset'
    if (!(reset ? ['POST'] : ['GET','PUT']).includes(request.method)) return reply(405, { code: 405, msg: 'Method not allowed' })
    try {
      const token = readCookie(request.headers,cookieName)
      if (request.method !== 'GET' && (request.headers.get('origin') !== origin ||
          request.headers.get('x-dtab-client') !== 'newtab-v1' ||
          !validCSRF(request.headers.get('x-dtab-csrf'), token, csrfSecret))) throw { status: 403 }
      if (reset) {
        const data = await performDesktopReset({
          read: async () => (await documents.read(token,'desktop')).stored,
          write: async (revision,document) => { const value=await documents.write(token,'desktop',revision,document);return value.conflict?null:value.revision },
          loadTemplate: loadTemplate || (async version => { const value=template.snapshot();if(value.version!==version)throw {status:404};return value }),
          valid: validDesktop,
        }, await json(request))
        return reply(200,{code:200,data})
      }
      const kind = path === '/dtab/desktop' ? 'desktop' : 'apps'
      if (request.method === 'GET') {
        const { owner, stored, notesV2 } = await documents.read(token, kind)
        return reply(200, { code: 200, data: { revision: stored?.revision || 0,
          initialized: Boolean(stored), [kind]: stored?.document || (kind === 'desktop' ? defaults : emptyApps()),
          ...(kind === 'apps' ? { owner: 'ddli-pg-v1:' + owner, ...(notesV2 === undefined ? {} : {notesV2}) } : {}) } })
      }
      if (kind === 'desktop' && authorizeDesktopWrite) await authorizeDesktopWrite(token)
      const input = await json(request)
      if (Object.keys(input).some(key => !['expectedRevision', kind].includes(key))) throw { status: 400 }
      if (kind === 'desktop' && decodeDesktop) decodeDesktop(input.desktop)
      const result = await documents.write(token, kind, input.expectedRevision, input[kind])
      if (result.conflict) return reply(409, { code: 409, msg: result.notesV2 ? '便签已升级，请刷新后使用增量同步' : 'Cloud data has changed', data: { currentRevision: result.currentRevision, ...(result.notesV2 ? {notesV2:true} : {}) } })
      return reply(200, { code: 200, data: { revision: result.revision, initialized: true,
        ...(kind === 'apps' ? { owner: 'ddli-pg-v1:' + result.owner } : {}) } })
    } catch (error) {
      const status = [400,401,403,404,409,413,415].includes(error.status) ? error.status : 502
      return reply(status, { code: status, msg: 'Request rejected' })
    }
  }
}
