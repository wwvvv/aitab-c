import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {exportPublicCatalog,importPublicCatalog,validateCatalogArchive} from '../src/cloud-catalog.mjs'
import {appCenterCatalog} from '../src/app-center-catalog.mjs'
import {DEFAULT_SITE_BASICS} from '../src/site-settings.mjs'

const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value
const checksum=tables=>createHash('sha256').update(JSON.stringify(canonical(tables))).digest('hex')
const settings={singleton:true,registration_open:false,default_desktop:null,revision:1,site_basics:DEFAULT_SITE_BASICS}
const widget={id:'a',original:{component:'clock'},name:'Clock',description:'',icon:'',categories:['tool'],sort_order:0,published:true,recommended:false,review_note:''}
const seedWidgets=[
 {id:'00000000000000000000dd11',original:{_id:'00000000000000000000dd11',component:'reader',name:'阅读',description:'个人书架、EPUB/TXT 阅读与继续阅读',type:'component',insetType:'',src:'',backgroundColor:'#e8eee5',size:'2x2',config:{}},name:'阅读',description:'导入 EPUB / TXT，章节阅读与进度同步。',icon:'',categories:['efficiency','tool'],sort_order:0,published:true,recommended:true,review_note:'AiTab 原生阅读组件；Epub.js 0.3.93 / TXT',requires_login:false,tier:'free'},
 {id:'00000000000000000000dd12',original:{_id:'00000000000000000000dd12',component:'appcenter',name:'App Center',description:'浏览应用，添加到桌面后点击图标运行',type:'component',insetType:'',src:'',backgroundColor:'',size:'2x2',config:{}},name:'App Center',description:'浏览应用，添加到桌面后点击图标运行',icon:'',categories:['efficiency','tool'],sort_order:1,published:true,recommended:true,review_note:'dalios 网页应用目录；原生弹窗运行',requires_login:false,tier:'free'},
]
const app={id:'web-custom',name:'App',description:'Description',url:'https://example.com',allow_iframe:true,show_cursor:false,featured:true,tags:['tool'],icon_url:'',cover_image:'',media:[],is_live:true,source:null,published:false,sort_order:2,created_at:'2026-01-01T00:00:00+00:00',updated_at:'2026-01-01T00:00:00+00:00'}
const seed=appCenterCatalog.map((item,index)=>({id:item.id,name:item.name,description:item.description,url:item.url,allow_iframe:item.allowIframe,show_cursor:item.showCursor,featured:item.featured,tags:item.tags,icon_url:item.icon_url,cover_image:item.cover_image,media:item.media,is_live:item.is_live,source:item.source??null,published:item.is_live!==false,sort_order:index,created_at:app.created_at,updated_at:app.updated_at}))
function pool(initial={public_websites:[],public_wallpapers:[],public_widgets:seedWidgets,app_center_apps:seed,site_settings:[settings]}){
 const tables=structuredClone({app_center_apps:[],...initial})
 const client={release(){},async query(sql,params=[]){
  if(sql.startsWith('SELECT to_jsonb(t)')){const table=sql.match(/aitab_lite\.(\w+)/)[1];return {rows:structuredClone(tables[table]).map(row=>({row}))}}
  if(sql.startsWith('INSERT INTO aitab_lite.')){const table=sql.match(/aitab_lite\.(\w+)/)[1];tables[table]=JSON.parse(params[0]);return {rows:[]}}
  if(sql==='DELETE FROM aitab_lite.app_center_apps'){tables.app_center_apps=[];return {rows:[]}}
  if(sql==='DELETE FROM aitab_lite.public_widgets'){tables.public_widgets=[];return {rows:[]}}
  if(sql.startsWith('UPDATE aitab_lite.site_settings')){tables.site_settings[0]={...tables.site_settings[0],registration_open:false,default_desktop:params[0]===null?null:JSON.parse(params[0]),revision:params[1],site_basics:JSON.parse(params[2])}}
  return {rows:[]}
 }}
 return {connect:async()=>client}
}
test('legacy v1 checksum is validated before defaults without mutating the archive',async()=>{
 const tables={public_websites:[],public_wallpapers:[],public_widgets:[widget],site_settings:[settings]}
 const archive={format:'ddli-public-catalog-v1',tables,sha256:checksum(tables)},before=structuredClone(archive),target=pool()
 assert.equal(validateCatalogArchive(archive),archive)
 const tampered=structuredClone(archive);tampered.tables.public_widgets[0].name='Changed'
 assert.throws(()=>validateCatalogArchive(tampered),{code:'CATALOG_CHECKSUM_MISMATCH'})
 assert.equal((await importPublicCatalog(target,archive)).imported,true)
 assert.deepEqual(archive,before)
 assert.deepEqual((await exportPublicCatalog(target)).tables.public_widgets,[{...widget,requires_login:false,tier:'free'}])
 assert.equal((await importPublicCatalog(target,archive)).alreadyPresent,true)
})
test('policy metadata survives catalog export and import without overwriting existing data',async()=>{
 const source=pool({public_websites:[],public_wallpapers:[],public_widgets:[{...widget,requires_login:true,tier:'free'}],site_settings:[settings]})
 const archive=await exportPublicCatalog(source),target=pool()
 assert.equal((await importPublicCatalog(target,archive)).imported,true)
 assert.deepEqual((await exportPublicCatalog(target)).tables,archive.tables)
 const other=pool({public_websites:[],public_wallpapers:[],public_widgets:[{...widget,requires_login:false,tier:'free'}],site_settings:[settings]})
 await assert.rejects(importPublicCatalog(other,archive),{code:'CATALOG_TARGET_NOT_EMPTY'})
})
test('v2 archives carry apps and replace only a pristine seed',async()=>{
 const source=pool({public_websites:[],public_wallpapers:[],public_widgets:[],app_center_apps:[app],site_settings:[settings]})
 const archive=await exportPublicCatalog(source)
 assert.equal(archive.format,'ddli-public-catalog-v2')
 assert.deepEqual(archive.tables.app_center_apps,[app])
 const target=pool({public_websites:[],public_wallpapers:[],public_widgets:seedWidgets,app_center_apps:seed,site_settings:[settings]})
 assert.equal((await importPublicCatalog(target,archive)).imported,true)
 assert.deepEqual((await exportPublicCatalog(target)).tables,archive.tables)
 assert.equal((await importPublicCatalog(target,archive)).alreadyPresent,true)
 for(const edited of [
  seed.map((row,index)=>index===0?{...row,name:'Edited'}:row),
  seed.map((row,index)=>index===0?{...row,updated_at:'2026-02-01T00:00:00+00:00'}:row),
  seed.slice(1),
  [],
  [...seed,app]
 ]){
  const occupied=pool({public_websites:[],public_wallpapers:[],public_widgets:seedWidgets,app_center_apps:edited,site_settings:[settings]})
  await assert.rejects(importPublicCatalog(occupied,archive),{code:'CATALOG_TARGET_NOT_EMPTY'})
  assert.deepEqual((await exportPublicCatalog(occupied)).tables.app_center_apps.length,edited.length)
 }
})
test('catalog import rejects published external applications without changing stored data',async()=>{
 for(const changed of [
  {app_center_apps:[{...app,published:true,allow_iframe:true}]},
  {app_center_apps:[{...app,published:true,allow_iframe:false}]},
  {public_widgets:[{...widget,original:{component:'timestamp'}}]},
  {public_widgets:[{...widget,original:{component:'clock',iframeSrc:'https://evil.example/'}}]},
  {public_widgets:[{...widget,original:{component:'clock',iframeSrc:'/\t/evil.example/'}}]},
 ]){
  const source=pool({public_websites:[],public_wallpapers:[],public_widgets:[],app_center_apps:[],site_settings:[settings],...changed});
  const archive=await exportPublicCatalog(source),target=pool(),before=await exportPublicCatalog(target);
  await assert.rejects(importPublicCatalog(target,archive),{code:'CATALOG_EXTERNAL_APP_PUBLISHED'});
  assert.deepEqual((await exportPublicCatalog(target)).tables,before.tables);
 }
})
test('historical archives preserve seeded apps and enforce version-specific shapes',async()=>{
 const tables={public_websites:[],public_wallpapers:[],public_widgets:[widget],site_settings:[settings]}
 const legacy={format:'ddli-public-catalog-v1',tables,sha256:checksum(tables)}
 const target=pool({public_websites:[],public_wallpapers:[],public_widgets:seedWidgets,app_center_apps:seed,site_settings:[settings]})
 assert.equal((await importPublicCatalog(target,legacy)).imported,true)
 assert.equal((await exportPublicCatalog(target)).tables.app_center_apps.length,seed.length)
 assert.equal((await importPublicCatalog(target,legacy)).alreadyPresent,true)
 for(const invalid of [
  {...legacy,format:'ddli-public-catalog-v2'},
  {...legacy,format:'ddli-public-catalog-v3'},
  {...legacy,tables:{...tables,app_center_apps:[]}}
 ])assert.throws(()=>validateCatalogArchive(invalid),{code:'CATALOG_ARCHIVE_INVALID'})
 const current=await exportPublicCatalog(pool())
 current.tables.app_center_apps=[{...app,unexpected:true}]
 current.sha256=checksum(current.tables)
 assert.throws(()=>validateCatalogArchive(current),{code:'CATALOG_ARCHIVE_INVALID'})
})
