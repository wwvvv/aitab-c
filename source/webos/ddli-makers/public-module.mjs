// Build-time extraction of the reviewed bridge data plane. Generated ESM has
// no eval, server listener, identity adapter, local-file config or polling task.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
export const publicSourcePins = Object.freeze({
  'bridge.mjs':'911e15efcd542ee6f0c30b5311277110269691efe8fba053e744339ce7816343',
  'public-only-policy.mjs':'12c7ab3024a4e1e714b8d6f7a94c2501161e7e51580f3ee1f8eacabebabb5f31',
  'native-holiday-contract.mjs':'c45021ced1500f96806f15d1eaaa4ce850b252589dba8b71c51c287b0512abc9',
  'native-wallpaper-contract.mjs':'4b822604fd3adc3251316960462ff4e5b1333407c2332eac207546b92c45d763',
  'native-settings-contract.mjs':'bea807f5e5f5b092b3d58afd77f67f0779c8e50a42385e60fe3cb9c2624e2e56',
  'native-preview-contract.mjs':'ebb41d2357843523551733d1c0ccd3c1496116f3d46335cf384079da029e5a24',
  'native-exchange-contract.mjs':'34b82475fd49d288505029bd8c3412c2f1a2eddfd08aecca4e9abd0355352afa',
  'native-stock-kline-contract.mjs':'4aa7d77a280e62fde001b1b716abe0ec7224ee7f1faf0120ce383183e1f7404f',
})
export const publicDigest = value => createHash('sha256').update(value).digest('hex')
function section(source,start,end) {
  assert.equal(source.split(start).length,2,'PUBLIC_SOURCE_BOUNDARY_CHANGED')
  const from=source.indexOf(start),to=source.indexOf(end,from)
  assert.ok(to>from && source.indexOf(end,to+end.length)===-1,'PUBLIC_SOURCE_BOUNDARY_CHANGED')
  return source.slice(from,to)
}
export function publicModule(bytes) {
  assert.equal(publicDigest(bytes),publicSourcePins['bridge.mjs'],'PUBLIC_SOURCE_PIN_CHANGED')
  const source=bytes.toString('utf8')
  const data=section(source,"const PUBLIC_ORIGIN = 'https://base.itab.link'",'// Configured services')
    .replace(/const PUBLIC_TTL =[\s\S]*?(?=const WEATHER_PATHS)/, '')
    .replace(/  const now = Date\.now\(\)\n  const hit = publicCache[^\n]*\n[^\n]*return hit\.data\n/, '')
    .replace(/  const cacheTime = PUBLIC_TTL[\s\S]*?(?=  return json)/, '')
    .replace(/    \/\/ Previously confirmed public data[\s\S]*?(?=    throw error)/, '')
  const catalog=section(source,'const NATIVE_CATALOG_PATHS = new Set([','function num(')
    .replace(/^.*(?:nativeCatalogCache|const random = wallpaperQuery|existing\?\.expires).*\n/gm, '')
  const absolute=section(source,'function absolute(v, base) {','async function requestJson(')
  const pathBlock=section(source,'const PUBLIC_ENDPOINTS = new Set([','const PUBLIC_TTL = new Map([')
  const paths=[...pathBlock.matchAll(/'([^']+)'/g)].map(m=>m[1])
  assert.equal(paths.length,40,'PUBLIC_ROUTES_CHANGED')
  assert.equal(new Set(paths).size,paths.length,'DUPLICATE_PUBLIC_ROUTE')
  for(const p of paths)assert.match(p,/^\/[A-Za-z][A-Za-z0-9/]*$/,'INVALID_PUBLIC_ROUTE')
  const imports=source.split('\n').filter(line=>/^import /.test(line)&&Object.keys(publicSourcePins).some(name=>line.includes("from './"+name+"'"))).map(line=>line.replace('publicOnlyEnabled, ','').replace('nativeWallpaperQuery, validNativeWallpaperResponse','nativeWallpaperQuery, validNativeWallpaperResponse, validWallpaperTelemetryQuery')).join('\n')
  const generated=`// Generated from pinned bridge.mjs ${publicSourcePins['bridge.mjs']}; do not edit.\n${imports}\nexport function createNativePublic({fetchImpl=globalThis.fetch,clock=globalThis.Date}={}) {\n  const PUBLIC_ONLY=true,Date=clock;\n  const fetch=(input,options)=>{\n    const url=new URL(input);\n    if(url.origin!=='https://base.itab.link'||url.username||url.password||url.hash||!(PUBLIC_ENDPOINTS.has(url.pathname)||url.pathname==='/wallpaper/video/list'))throw Error('PUBLIC_TRANSPORT_REJECTED');\n    return fetchImpl(url.href,{...options,method:'GET',headers:{Accept:'application/json'},redirect:'error',credentials:'omit',cache:'no-store'});\n  };\n${data}\n${catalog}\n${absolute}\n  const paths=Object.freeze([...PUBLIC_ENDPOINTS,'/wallpaper/video/list']);\n  return {paths,validateRequest:publicRequestStatus,validWallpaperTelemetryQuery,\n    get(path,query){if(PUBLIC_ENDPOINTS.has(path))return nativePublic(path,query);if(path==='/wallpaper/video/list')return nativeCatalog(path,query);throw Error('PUBLIC_ROUTE_REJECTED')}};\n}\n`
  assert.doesNotMatch(generated,/createServer|\.listen\(|auth-service|loadLocalProviderConfig|setInterval|GOTAB_API_ORIGIN|readFile|process\.env/,'LEGACY_RUNTIME_LEAK')
  return {source:generated,paths:Object.freeze([...paths,'/wallpaper/video/list']),sourceHash:publicSourcePins['bridge.mjs']}
}
export const publicLocalPaths=Object.freeze(['/compat/status','/wallpaper/use','/wallpaper/video/use','/stat/updateSearchEngien'])
export function publicRouteFiles(paths) {
  assert.equal(new Set(paths).size,paths.length,'DUPLICATE_PUBLIC_ROUTE')
  return paths.map(route=>{
    assert.match(route,/^\/[A-Za-z][A-Za-z0-9/]*$/,'INVALID_PUBLIC_ROUTE')
    assert.ok(!/^\/(?:dtab|admin|cms-api|internal|catalog|_next|store)(?:\/|$)/.test(route),'CORE_ROUTE_COLLISION')
    assert.ok(!['/health','/website/list','/wallpaper/list','/itab/defaultNavConfig','/itab/defaultBaseConfig','/itab/defaultUnionConfig'].includes(route),'CORE_ROUTE_COLLISION')
    const segments=route.slice(1).split('/')
    return {route,path:'src/app/'+segments.join('/')+'/route.ts',content:`// Generated exact public route, never an arbitrary forward proxy.\nimport {makersPublic} from '${'../'.repeat(segments.length+1)}lib/makers-public.mjs'\nexport const runtime = 'nodejs'\nexport const dynamic = 'force-dynamic'\nexport const GET = makersPublic\nexport const HEAD = makersPublic\nexport const POST = makersPublic\nexport const PUT = makersPublic\nexport const PATCH = makersPublic\nexport const DELETE = makersPublic\nexport const OPTIONS = makersPublic\n`}
  })
}
