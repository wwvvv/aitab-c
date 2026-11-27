import {readerRoute,READER_UPLOAD_LIMIT} from './reader-contract.mjs'
import {appCenterStatsRoute} from './app-center-stats-contract.mjs'
// Shared, dependency-free transport allowlist. Runtime handlers still enforce auth,
// CSRF, query schemas and application validation; this module never selects a host.
export const JSON_RESPONSE_LIMIT=1024*1024
export const FILE_RESPONSE_LIMIT=30*1024*1024
export const MULTIPART_REQUEST_LIMIT=16*1024*1024
export const LEGACY_REQUEST_LIMIT=510000
export const publicPaths=new Set([
  '/api/bing','/yiyan/random','/yiyan/info','/todayShici','/tg/app/add','/calendar/getHoliday',
  '/stock/quotes','/stock/kline','/stat/userHm','/stat/engine','/aitab/todayMovie','/aitab/todayEnglish',
  '/api/top/list','/api/top/category','/api/getDate','/aitab/version','/stat/searchEngienList',
  '/countdown/dayoff','/api/getLocation','/api/getWeather','/api/weather/24','/api/weather/city',
  '/wallpaper/category','/wallpaper/random','/wallpaper/unsplash','/wallpaper/unsplash/category',
  '/wallhaven/category','/bing/list','/wallpaper/wallhaven','/widget/list','/widget/random',
  '/translate/supports','/vgn/list','/tomato/audio/list','/exchangerate/list','/exchangerate/query',
  '/exchangerate/history','/xiayigejiaqi/list','/sport/list','/wallpaper/video/list',
  '/wallpaper/list','/wallpaper/alcy','/website/list','/wallpaper/main-category','/compat/status',
  '/wallpaper/use','/wallpaper/video/use','/stat/updateSearchEngien'
])
export const apiMethods=new Map([
  ...[...publicPaths].map(path=>[path,path==='/stat/updateSearchEngien'?['POST']:['GET','HEAD']]),
  ...['/catalog/desktop-template','/aitab/defaultNavConfig','/aitab/defaultBaseConfig',
    '/aitab/defaultUnionConfig','/dtab/site-settings','/dtab/site/help','/dtab/site/contact'].map(path=>[path,['GET','HEAD']]),
  ['/dtab/auth/register',['POST']],['/dtab/auth/registration',['GET']],
  ['/dtab/auth/login',['POST']],['/dtab/auth/logout',['POST']],['/dtab/auth/session',['GET']],
  ['/dtab/auth/password',['POST']],
  ['/dtab/desktop',['GET','PUT']],['/dtab/apps',['GET','PUT']],['/dtab/desktop/reset',['POST']],
  ['/dtab/sync',['GET','POST']],
  ...['list','create','preview','restore','receipt'].map(action=>['/dtab/history/'+action,['POST']]),
  ['/dtab/notes/sync',['POST']],['/dtab/notes/push',['POST']],
  ['/dtab/ai/status',['GET']],
  ['/dtab/storage',['GET']],
  ['/dtab/assets',['GET','POST']],['/dtab/admin/assets',['GET']],['/dtab/admin/assets/remote',['GET']],
  ['/dtab/admin/assets/uploads',['GET']],
  ['/dtab/admin/assets/settings',['GET','PUT']],
  ['/dtab/admin/users',['GET','POST']],['/dtab/admin/settings',['GET','PUT']],
  ['/dtab/admin/websites',['GET','POST']],['/dtab/admin/wallpapers',['GET','POST']],
  ['/dtab/admin/apps',['GET']],['/dtab/admin/backups',['GET']],
  ['/dtab/admin/capabilities',['GET']],['/ddli.cn/probe',['GET']]
])
const prefix='/dtab/components',components=new Map()
for(const name of ['status','subscriptions','orders','pdf/getCovertStatus'])components.set(prefix+'/'+name,['GET'])
for(const name of ['subscribe','pay','uploadFile','downloadFile','records/getPage',
  ...['pdfConversion','pdfConversionImage','imageToPdfConversion','wordConversion','excelConversion',
    'pptConversion','mergeMorePdf','splitPdf','pdfEncrypt','pdfDecrypt','ocrImage'].map(x=>'pdf/'+x)])components.set(prefix+'/'+name,['POST'])
components.set(prefix+'/records/delete',['DELETE'])
const componentFile=/^\/dtab\/components\/files\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const backupFile=/^\/dtab\/admin\/backups\/(scheduled|manual)\/[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.dump$/
export function componentRoute(path){
  const methods=components.get(path)
  if(methods)return {methods,multipart:path===prefix+'/uploadFile'||path.startsWith(prefix+'/pdf/')&&methods[0]==='POST',file:false}
  return componentFile.test(path)?{methods:['GET'],multipart:false,file:true}:undefined
}
export function transportMethods(path){
  return apiMethods.get(path)||readerRoute(path)?.methods||appCenterStatsRoute(path)?.methods||
    (/^\/dtab\/assets\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(path)?['PATCH','DELETE']:undefined)||
    (/^\/dtab\/admin\/assets\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(path)?['DELETE']:undefined)||
    (/^\/dtab\/admin\/assets\/uploads\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\/cleanup$/.test(path)?['POST']:undefined)||
    (/^\/dtab\/admin\/users\/[A-Za-z0-9_-]{1,120}\/(disabled|password)$/.test(path)?['PUT']:undefined)||
    (/^\/dtab\/admin\/users\/[A-Za-z0-9_-]{1,120}$/.test(path)?['DELETE']:undefined)||
    (/^\/dtab\/admin\/(websites|wallpapers)\/[A-Za-z0-9-]{1,40}$/.test(path)?['PUT','DELETE']:undefined)||
    (/^\/dtab\/admin\/apps\/(?:web|widget)-[a-f0-9]{24}$/.test(path)?['PUT','DELETE']:undefined)||
    (backupFile.test(path)?['GET','DELETE']:undefined)||componentRoute(path)?.methods
}
export function canonicalTransportPath(value){
  const text=String(value)
  if(text.includes('#'))return false
  const raw=text.split('?',1)[0].replace(/^https?:\/\/[^/]+/,'')||'/'
  return raw.startsWith('/')&&!raw.startsWith('//')&&!/[%\\\x00-\x20\x7f]/.test(raw)&&!raw.split('/').some(x=>x==='.'||x==='..')
}
export const requestTimeoutMs=path=>/^\/dtab\/(?:admin\/)?assets(?:\/|$)/.test(path)?60000:12000
export function requestBodyLimit(path,headers){
  if(path==='/dtab/assets')return MULTIPART_REQUEST_LIMIT
  if(path==='/dtab/reader/books')return READER_UPLOAD_LIMIT
  if(readerRoute(path)?.action==='progress')return 8192
  if(readerRoute(path)?.action==='lightread')return 16384
  if(appCenterStatsRoute(path))return 1024
  if(path==='/stat/updateSearchEngien')return 1024
  if(path==='/dtab/sync')return 32*1024*1024
  if(/^\/dtab\/history\/(list|create|preview|restore|receipt)$/.test(path))return 16384
  if(['/dtab/notes/sync','/dtab/notes/push'].includes(path))return 3000000
  return componentRoute(path)?.multipart&&/^multipart\/form-data(?:;|$)/i.test(headers.get('content-type')||'')
    ?MULTIPART_REQUEST_LIMIT:LEGACY_REQUEST_LIMIT
}
export function responseBodyLimit(path,response){
  if(path==='/dtab/sync')return 32*1024*1024+65536
  if(path==='/dtab/notes/sync')return 4*1024*1024
  return (componentRoute(path)?.file||backupFile.test(path)||readerRoute(path)?.action==='file')&&response.ok&&!/\bjson\b/i.test(response.headers.get('content-type')||'')
    ?FILE_RESPONSE_LIMIT:JSON_RESPONSE_LIMIT
}
