import {createSiteTemplate} from './site-template.mjs'
import {createWebsites} from './websites.mjs'
import {createWidgets} from './widgets.mjs'
import {createWallpapers} from './wallpapers.mjs'
import pg from 'pg'
import { createHash } from 'node:crypto'
import { buildConfig, snapshotEnvironment } from './config.mjs'
import { createDatabasePool } from '../vendor/dalios/databaseLifecycle.js'
import { createTemplate, templatePaths } from './template.mjs'
import { createPublic } from './public.mjs'
import { createWeather } from './weather.mjs'
import { validDesktop } from '../../ddli-api/src/lib/contracts.mjs'
const iconDocumentPaths = new Set(['/website/list', '/widget/list', '/widget/random', '/wallpaper/main-category', '/wallpaper/category', '/api/getWeather', '/api/weather/24'])
const unavailable = () => Response.json({ code: 503, msg: 'Service unavailable' }, {
  status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
})
const retired = () => new Response(null,{status:404,headers:{'Cache-Control':'no-store'}})

export async function createRuntime({ env, Pool = pg.Pool, initialDesktop, notesV2 = false, historyRestore = false, icons = null } = {}) {
  if (typeof historyRestore !== 'boolean' || historyRestore && notesV2 !== true) throw Error('HISTORY_REQUIRES_NOTES_V2')
  const config = buildConfig(env)
  if (!validDesktop(initialDesktop)) throw Error('LITE_NATIVE_DEFAULTS_REQUIRED')
  const pool = createDatabasePool(Pool, config.poolOptions, () => {})
  try {
    const version = (await pool.query('SHOW server_version_num')).rows[0]?.server_version_num
    if (Math.floor(Number(version) / 10000) !== 18) throw Error('LITE_PG18_REQUIRED')
    const schema = (await pool.query('SELECT version FROM aitab_lite.schema_version')).rows
    if (schema.length !== 1 || schema[0].version !== 2) throw Error('LITE_SCHEMA_NOT_READY')
    if (notesV2) {
      await pool.query('SELECT owner_id,enabled,cursor,legacy_snapshot FROM aitab_lite.notes_state LIMIT 0')
      await pool.query('SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 LIMIT 0')
      await pool.query('SELECT owner_id,device_id,note_id,client_seq,request_hash,action,result FROM aitab_lite.notes_receipts LIMIT 0')
    }
    if (historyRestore) {
      await pool.query('SELECT owner_id,id,ordinal,label,reason,created_at,snapshot FROM aitab_lite.history_snapshots LIMIT 0')
      await pool.query('SELECT owner_id,request_id,request_hash,action,result,created_at FROM aitab_lite.history_receipts LIMIT 0')
    }
    const template=createTemplate(initialDesktop)
    const siteTemplate=createSiteTemplate({fallback:template,createTemplate,readDefault:async()=>{const row=(await pool.query('SELECT default_desktop FROM aitab_lite.site_settings WHERE singleton')).rows[0];return row?.default_desktop??null}})
    const publicApi=createPublic({origin:config.origin,allowTestOrigin:config.mode==='local'&&config.origin==='http://127.0.0.1:18139',websites:createWebsites({pool}),wallpapers:createWallpapers({pool}),widgets:createWidgets({pool}),weather:createWeather()})
    const route=request=>{
      const path=new URL(request.url).pathname
      if(templatePaths.has(path))return siteTemplate.handle(request)
      if(publicApi.paths.has(path))return publicApi.handle(request)
      return retired()
    }
    let closed=false
    return {config,pool,publicPaths:publicApi.paths,
      async handle(request){
        if(closed)return unavailable()
        const response=await route(request),path=new URL(request.url).pathname
        return icons&&request.method==='GET'&&(iconDocumentPaths.has(path)||templatePaths.has(path))?icons.localizeResponse(response):response
      },
      async close(){if(!closed){closed=true;await pool.end()}},
    }
  }catch(error){await pool.end().catch(()=>{});throw error}
}

// Exactly one runtime per function owner, rather than per request or per env.
// Failed initialization may retry the SAME config; a changed config fails closed.
export function createMakersHandler({ initialDesktop, runtimeFactory = createRuntime } = {}) {
  let fingerprint, initialization, closing, closed = false
  const handler = async context => {
    try {
      if (closed || !(context?.request instanceof Request)) return unavailable()
      const path=new URL(context.request.url).pathname
      if(path.startsWith('/dtab/')||path.startsWith('/ddli-ai/'))return retired()
      const env = snapshotEnvironment(context.env)
      if (env.DDLI_LITE_MODE !== 'makers') return unavailable()
      buildConfig(env)
      const key = createHash('sha256').update(JSON.stringify(env)).digest('hex')
      if (fingerprint && fingerprint !== key) return unavailable()
      if (!initialization) {
        fingerprint = key
        initialization = Promise.resolve().then(() => runtimeFactory({ env, initialDesktop })).catch(error => {
          initialization = undefined
          throw error
        })
      }
      const runtime = await initialization
      if (closed) return unavailable()
      return await runtime.handle(context.request)
    } catch { return unavailable() }
  }
  handler.close = () => {
    closed = true
    return closing ||= Promise.resolve(initialization).then(runtime => runtime?.close(), () => {})
  }
  return handler
}

