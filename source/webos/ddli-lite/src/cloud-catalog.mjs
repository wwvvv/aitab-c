import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import pg from 'pg'
import {buildConfig} from './config.mjs'
import {appCenterCatalog} from './app-center-catalog.mjs'
import {hasExternalIframe} from './external-iframe-components.mjs'
import {DEFAULT_SITE_BASICS} from './site-settings.mjs'
export const catalogTables=Object.freeze(['public_websites','public_wallpapers','public_widgets','app_center_apps','site_settings'])
const legacyTables=catalogTables.filter(table=>table!=='app_center_apps')
const dataTables=catalogTables.filter(table=>table!=='site_settings')
const initialSiteBasics=DEFAULT_SITE_BASICS
const keys={
 public_websites:['id','name','url','icon','category','description','sort_order','published','categories','background_color'],
 public_wallpapers:['id','name','raw','thumb','categories','published','latest_rank','hot_rank','first_published_at'],
 public_widgets:['id','original','name','description','icon','categories','sort_order','published','recommended','review_note','requires_login','tier'],
 app_center_apps:['id','name','description','url','allow_iframe','show_cursor','featured','tags','icon_url','cover_image','media','is_live','source','published','sort_order','created_at','updated_at'],
 site_settings:['singleton','registration_open','default_desktop','revision','site_basics'],
}
const legacyWidgetKeys=keys.public_widgets.filter(key=>key!=='requires_login'&&key!=='tier')
const seedWidgets=[
 {id:'00000000000000000000dd11',original:{_id:'00000000000000000000dd11',component:'reader',name:'阅读',description:'个人书架、EPUB/TXT 阅读与继续阅读',type:'component',insetType:'',src:'',backgroundColor:'#e8eee5',size:'2x2',config:{}},name:'阅读',description:'导入 EPUB / TXT，章节阅读与进度同步。',icon:'',categories:['efficiency','tool'],sort_order:0,published:true,recommended:true,review_note:'AiTab 原生阅读组件；Epub.js 0.3.93 / TXT',requires_login:false,tier:'free'},
 {id:'00000000000000000000dd12',original:{_id:'00000000000000000000dd12',component:'appcenter',name:'App Center',description:'浏览应用，添加到桌面后点击图标运行',type:'component',insetType:'',src:'',backgroundColor:'',size:'2x2',config:{}},name:'App Center',description:'浏览应用，添加到桌面后点击图标运行',icon:'',categories:['efficiency','tool'],sort_order:1,published:true,recommended:true,review_note:'dalios 网页应用目录；原生弹窗运行',requires_login:false,tier:'free'},
]
const seedApps=appCenterCatalog.map((app,index)=>({
 id:app.id,name:app.name,description:app.description,url:app.url,allow_iframe:app.allowIframe,
 show_cursor:app.showCursor,featured:app.featured,tags:app.tags,icon_url:app.icon_url,
 cover_image:app.cover_image,media:app.media,is_live:app.is_live,source:app.source??null,
 published:app.is_live!==false,sort_order:index,
}))
const seedAppKeys=keys.app_center_apps.filter(key=>key!=='created_at'&&key!=='updated_at')
function orderedApps(rows){return [...rows].sort((a,b)=>String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0)}
function pristineApps(rows){
 return rows.every(row=>row.created_at===row.updated_at)&&
  checksum(orderedApps(rows.map(row=>Object.fromEntries(seedAppKeys.map(key=>[key,row[key]])))))===seedChecksum
}
const fail=code=>{throw Object.assign(Error(code),{code})}
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value
const checksum=tables=>createHash('sha256').update(JSON.stringify(canonical(tables))).digest('hex')
const seedChecksum=checksum(orderedApps(seedApps))
const ordered=tables=>Object.fromEntries(catalogTables.map(table=>[table,[...tables[table]].sort((a,b)=>String(a.id??'')<String(b.id??'')?-1:String(a.id??'')>String(b.id??'')?1:0)]))
export function validateCatalogArchive(archive){
 const tables=archive?.format==='ddli-public-catalog-v1'?legacyTables:archive?.format==='ddli-public-catalog-v2'?catalogTables:null
 if(!tables||!archive.tables||Object.keys(archive.tables).length!==tables.length||Object.keys(archive.tables).some(table=>!tables.includes(table)))fail('CATALOG_ARCHIVE_INVALID')
 for(const table of tables){
  const rows=archive.tables[table]
  if(!Array.isArray(rows)||rows.length>(table==='site_settings'?1:100000)||rows.some(row=>{
   if(!row||typeof row!=='object'||Array.isArray(row))return true
   const actual=Object.keys(row),allowed=table==='public_widgets'&&actual.length===legacyWidgetKeys.length?legacyWidgetKeys:keys[table]
   return actual.length!==allowed.length||actual.some(key=>!allowed.includes(key))
  }))fail('CATALOG_ARCHIVE_INVALID')
 }
 if(archive.tables.site_settings.length!==1||archive.tables.site_settings[0].singleton!==true)fail('CATALOG_SETTINGS_INVALID')
 if(checksum(archive.tables)!==archive.sha256)fail('CATALOG_CHECKSUM_MISMATCH')
 return archive
}
async function snapshot(client){
 const tables={}
 for(const table of catalogTables)tables[table]=(await client.query('SELECT to_jsonb(t) AS row FROM aitab_lite.'+table+' t')).rows.map(result=>result.row)
 return ordered(tables)
}
export async function exportPublicCatalog(pool){
 const client=await pool.connect()
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  await client.query("SET LOCAL TIME ZONE 'UTC'")
  const tables=await snapshot(client)
  const archive={format:'ddli-public-catalog-v2',exportedAt:new Date().toISOString(),tables,sha256:checksum(tables)}
  validateCatalogArchive(archive);await client.query('COMMIT');return archive
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
}
export async function importPublicCatalog(pool,input){
 const archive=validateCatalogArchive(input),tables=structuredClone(archive.tables)
 tables.public_widgets=tables.public_widgets.map(row=>({requires_login:false,tier:'free',...row}))
 // Cloud preview starts with self-registration closed regardless of the source setting.
 tables.site_settings[0].registration_open=false
 const client=await pool.connect()
 try{
  await client.query('BEGIN')
  await client.query("SET LOCAL TIME ZONE 'UTC'")
  await client.query("SELECT pg_advisory_xact_lock(hashtext('ddli-public-catalog-v1'))")
  await client.query('LOCK TABLE '+catalogTables.map(table=>'aitab_lite.'+table).join(',')+' IN SHARE ROW EXCLUSIVE MODE')
  const before=await snapshot(client)
  // V1 predates the app catalogue: preserve the target's migration seed.
  if(archive.format==='ddli-public-catalog-v1')tables.app_center_apps=before.app_center_apps
  const expected=checksum(ordered(tables))
  if(checksum(before)===expected){await client.query('COMMIT');return {imported:false,alreadyPresent:true,sha256:expected}}
  if(archive.format==='ddli-public-catalog-v2'&&tables.app_center_apps.some(row=>row.published))fail('CATALOG_EXTERNAL_APP_PUBLISHED')
  if(tables.public_widgets.some(row=>row.published&&hasExternalIframe(row.original)))fail('CATALOG_EXTERNAL_APP_PUBLISHED')
  const settings=before.site_settings[0]
  if(before.public_websites.length||before.public_wallpapers.length||checksum(before.public_widgets)!==checksum(seedWidgets)||!pristineApps(before.app_center_apps)||!settings||settings.registration_open||settings.default_desktop!==null||Number(settings.revision)!==1||JSON.stringify(canonical(settings.site_basics))!==JSON.stringify(canonical(initialSiteBasics)))fail('CATALOG_TARGET_NOT_EMPTY')
  await client.query('DELETE FROM aitab_lite.public_widgets')
  if(archive.format==='ddli-public-catalog-v2')await client.query('DELETE FROM aitab_lite.app_center_apps')
  for(const table of dataTables){
   if(table==='app_center_apps'&&archive.format==='ddli-public-catalog-v1')continue
   await client.query('INSERT INTO aitab_lite.'+table+' SELECT * FROM jsonb_populate_recordset(NULL::aitab_lite.'+table+',$1::jsonb)',[JSON.stringify(tables[table])])
  }
  const site=tables.site_settings[0]
  await client.query('UPDATE aitab_lite.site_settings SET registration_open=false,default_desktop=$1::jsonb,revision=$2,site_basics=$3::jsonb WHERE singleton',[site.default_desktop===null?null:JSON.stringify(site.default_desktop),site.revision,JSON.stringify(site.site_basics)])
  if(checksum(await snapshot(client))!==expected)fail('CATALOG_IMPORT_MISMATCH')
  await client.query('COMMIT')
  return {imported:true,alreadyPresent:false,counts:Object.fromEntries(catalogTables.map(table=>[table,tables[table].length])),registrationOpen:false,sha256:expected}
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
}
export async function runCatalogCli(argv=process.argv.slice(2),{Pool=pg.Pool,stdout=console.log,stderr=console.error}={}){
 let pool
 try{
  const [operation,flag,configFile,fileFlag,file]=argv
  if(argv.length!==5||!['export','import'].includes(operation)||flag!=='--config'||fileFlag!==(operation==='export'?'--out':'--file'))fail('CATALOG_ARGUMENTS_INVALID')
  const config=buildConfig(JSON.parse(await readFile(configFile,'utf8')))
  if(operation==='import'&&config.mode!=='api')fail('CATALOG_API_TARGET_REQUIRED')
  if(['postgres','root'].includes(config.poolOptions.user))fail('CATALOG_RUNTIME_ROLE_REQUIRED')
  const archive=operation==='import'?validateCatalogArchive(JSON.parse(await readFile(file,'utf8'))):null
  pool=new Pool(config.poolOptions)
  if(operation==='export'){
   const exported=await exportPublicCatalog(pool);await writeFile(file,JSON.stringify(exported,null,2)+'\n',{flag:'wx',mode:0o600})
   stdout(JSON.stringify({exported:true,counts:Object.fromEntries(catalogTables.map(table=>[table,exported.tables[table].length])),sha256:exported.sha256,privateTablesExported:false}))
  }else stdout(JSON.stringify(await importPublicCatalog(pool,archive)))
  return 0
 }catch(error){stderr(JSON.stringify({passed:false,reason:/^CATALOG_[A-Z_]+$/.test(error.code||'')?error.code:'CATALOG_OPERATION_FAILED'}));return 1}
 finally{if(pool)await pool.end()}
}
