import {createAssetSettings,createConfiguredAssets} from './asset-settings.mjs'
import {createAssetsHandler} from './assets-handler.mjs'
import {createAssetSettingsHandler} from './asset-settings-handler.mjs'
import {createStorage} from './storage.mjs'
import {createStorageHandler} from './storage-handler.mjs'
import {createAppCenterStats} from './app-center-stats.mjs'
import {createAppCenterHandler} from './app-center-handler.mjs'
import {createReader} from './reader.mjs'
import {createReaderHandler} from './reader-handler.mjs'
import {createAiHandler} from './ai-handler.mjs'
import {createSiteTemplate} from './site-template.mjs'
import {createAdmin} from './admin.mjs'
import {createAdminHandler} from './admin-handler.mjs'
import {createWebsites} from './websites.mjs'
import {createWidgets} from './widgets.mjs'
import {createWallpapers} from './wallpapers.mjs'
import {createApplications} from './applications.mjs'
import {createSiteSettingsHandler,siteSettingsPaths} from './site-settings.mjs'
import pg from 'pg'
import { createHash } from 'node:crypto'
import { buildConfig, snapshotEnvironment } from './config.mjs'
import { createDatabasePool } from '../vendor/dalios/databaseLifecycle.js'
import { createDocuments } from './documents.mjs'
import { createHistory } from './history.mjs'
import { createHistoryHandler } from './history-handler.mjs'
import {createSync} from './sync.mjs'
import {createSyncHandler} from './sync-handler.mjs'
import { createNotesV2 } from './notes-v2.mjs'
import { createNotesHandler } from './notes-v2-handler.mjs'
import { createDocumentHandler } from './handler.mjs'
import { validDesktop } from '../../ddli-api/src/lib/contracts.mjs'
import { createTemplate, templatePaths } from './template.mjs'
import { createPublic } from './public.mjs'
import { createWeather } from './weather.mjs'
import { createComponentHandler } from './component-handler.mjs'

// Public lists and desktop reads carry icon URLs; notes and admin data never do.
const iconDocumentPaths = new Set(['/website/list', '/widget/list', '/widget/random', '/wallpaper/main-category', '/wallpaper/category', '/api/getWeather', '/api/weather/24', '/dtab/desktop', '/dtab/app-center/catalog'])
const unavailable = () => Response.json({ code: 503, msg: 'Service unavailable' }, {
  status: 503, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
})

export async function createRuntime({ env, Pool = pg.Pool, initialDesktop, cookieName = "ddli_web_token", notesV2 = false, historyRestore = false, backups = null, icons = null } = {}) {
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(cookieName)) throw Error("INVALID_COOKIE_NAME")
  if (typeof historyRestore !== 'boolean' || historyRestore && notesV2 !== true) throw Error('HISTORY_REQUIRES_NOTES_V2')
  const config = buildConfig(env)
  if (!validDesktop(initialDesktop)) throw Error('LITE_NATIVE_DEFAULTS_REQUIRED')
  const pool = createDatabasePool(Pool, config.poolOptions, () => {})
  try {
    // Only reads. Migrations and user provisioning must be explicit operations.
    const version = (await pool.query('SHOW server_version_num')).rows[0]?.server_version_num
    if (Math.floor(Number(version) / 10000) !== 18) throw Error('LITE_PG18_REQUIRED')
    const schema = (await pool.query('SELECT version FROM aitab_lite.schema_version')).rows
    if (schema.length !== 1 || schema[0].version !== 2) throw Error('LITE_SCHEMA_NOT_READY')
    if (notesV2) {
      // Explicit opt-in, read-only checks. Never create tables on startup.
      await pool.query('SELECT owner_id,enabled,cursor,legacy_snapshot FROM aitab_lite.notes_state LIMIT 0')
      await pool.query('SELECT owner_id,note_id,cursor,document FROM aitab_lite.notes_v2 LIMIT 0')
      await pool.query('SELECT owner_id,device_id,note_id,client_seq,request_hash,action,result FROM aitab_lite.notes_receipts LIMIT 0')
    }
    if (historyRestore) {
      await pool.query('SELECT owner_id,id,ordinal,label,reason,created_at,snapshot FROM aitab_lite.history_snapshots LIMIT 0')
      await pool.query('SELECT owner_id,request_id,request_hash,action,result,created_at FROM aitab_lite.history_receipts LIMIT 0')
    }
    const [{ createAuth }, { createAuthHandler }] = await Promise.all([import('./auth.mjs'), import('./auth-handler.mjs')])
    const auth = createAuth({ pool })
    const admin = createAdmin({pool})
    const aiHandler=createAiHandler({auth,origin:config.origin,csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'})
    const adminHandler = createAdminHandler({admin,origin:config.origin,csrfSecret:config.csrfSecret,cookieName,backups,notesV2,historyRestore})
    const assetSettings = createAssetSettings({pool,secret:config.csrfSecret})
    const assetSettingsHandler = createAssetSettingsHandler({settings:assetSettings,origin:config.origin,csrfSecret:config.csrfSecret,cookieName})
    const assets = createConfiguredAssets({pool,settings:assetSettings})
    const assetsHandler = createAssetsHandler({assets,admin,origin:config.origin,csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'})
    const siteSettingsHandler=createSiteSettingsHandler({pool,origin:config.origin})
    const authHandler = createAuthHandler({ auth, origin: config.origin, csrfSecret: config.csrfSecret, cookieName, allowLocal: config.mode === 'local' })
    const template = createTemplate(initialDesktop)
    const siteTemplate = createSiteTemplate({fallback:template,createTemplate,readDefault:async()=>{const row=(await pool.query('SELECT default_desktop FROM aitab_lite.site_settings WHERE singleton')).rows[0];return row?.default_desktop??null}})
    const publicApi = createPublic({origin:config.origin,allowTestOrigin:config.mode==='local'&&config.origin==='http://127.0.0.1:18139',websites:createWebsites({pool}),wallpapers:createWallpapers({pool}),widgets:createWidgets({pool}),weather:createWeather()})
    const notesHandler = notesV2 ? createNotesHandler({notes:createNotesV2(pool),origin:config.origin,
      csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'}) : null
    const historyHandler = historyRestore ? createHistoryHandler({history:createHistory(pool),origin:config.origin,
      csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'}) : null
    const syncHandler=notesV2&&historyRestore?createSyncHandler({sync:createSync(pool,{initialDesktop:template.desktop}),origin:config.origin,csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'}):null
    const documentHandler = createDocumentHandler({ loadTemplate:version=>siteTemplate.snapshot(version), documents: createDocuments(pool,{notesV2}),
      origin: config.origin, csrfSecret: config.csrfSecret, cookieName, initialDesktop: template.desktop, allowLocal: config.mode === 'local' })
    const componentHandler = createComponentHandler({ auth, origin: config.origin,
      csrfSecret: config.csrfSecret, cookieName, allowLocal: config.mode === 'local' })
    const readerHandler = createReaderHandler({reader:createReader({pool}),origin:config.origin,csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'})
    const storageHandler = createStorageHandler({storage:createStorage({pool,assetLimits:db=>assetSettings.limits(db)}),origin:config.origin,cookieName,allowLocal:config.mode==='local'})
    const appCenterHandler = createAppCenterHandler({stats:createAppCenterStats({pool}),applications:createApplications({pool}),origin:config.origin,csrfSecret:config.csrfSecret,cookieName,allowLocal:config.mode==='local'})
    let closed = false, closing
    const route = request => {
        const path = new URL(request.url).pathname
        if(siteSettingsPaths.has(path))return siteSettingsHandler(request)
        if (templatePaths.has(path)) return siteTemplate.handle(request)
        if (publicApi.paths.has(path)) return publicApi.handle(request)
        if(path.startsWith('/dtab/ai/'))return aiHandler(request)
        if(path==='/dtab/sync')return syncHandler?syncHandler(request):unavailable()
        if(path==='/dtab/storage')return storageHandler(request)
        if(path==='/dtab/admin/assets/settings')return assetSettingsHandler(request)
        if(/^\/dtab\/(?:admin\/)?assets(?:\/|$)/.test(path))return assetsHandler(request)
        if (path.startsWith('/dtab/admin/')) return adminHandler(request)
        if (notesHandler && path.startsWith('/dtab/notes/')) return notesHandler(request)
        if (path.startsWith('/dtab/history/')) return historyHandler ? historyHandler(request) : unavailable()
        if (path.startsWith('/dtab/reader/')) return readerHandler(request)
        if (path.startsWith('/dtab/app-center/')) return appCenterHandler(request)
        if (path.startsWith('/dtab/components/')) return componentHandler(request)
        return path.startsWith('/dtab/auth/') ? authHandler(request) : documentHandler(request)
    }
    return { config, pool, publicPaths: publicApi.paths,
      async handle(request) {
        if (closed) return unavailable()
        const response = await route(icons ? await icons.delocalizeRequest(request) : request)
        const path = new URL(request.url).pathname
        return icons && request.method === 'GET' && (iconDocumentPaths.has(path) || templatePaths.has(path)) ? icons.localizeResponse(response) : response
      },
      // Caller stops accepting and drains requests before closing this pool.
      close() {
        closed = true
        return closing ||= Promise.resolve().then(async () => {
          try { await componentHandler.close() } finally { await pool.end() }
        })
      },
    }
  } catch (error) {
    await pool.end().catch(() => {})
    throw error
  }
}

// Exactly one runtime per function owner, rather than per request or per env.
// Failed initialization may retry the SAME config; a changed config fails closed.
export function createMakersHandler({ initialDesktop, runtimeFactory = createRuntime } = {}) {
  let fingerprint, initialization, closing, closed = false
  const handler = async context => {
    try {
      if (closed || !(context?.request instanceof Request)) return unavailable()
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
