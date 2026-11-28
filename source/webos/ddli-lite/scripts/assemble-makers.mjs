import {buildAdminAssets} from '../src/admin-assets.mjs'
import { readFile, writeFile, mkdir, realpath, lstat, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { loadNativeDelivery, loadInitialDesktop } from '../src/native.mjs'
import {loadItab2331Delivery} from '../src/itab-2331-delivery.mjs'
import { createTemplate } from '../src/template.mjs'
import {publicPaths} from '../src/cloud-routes.mjs'
import {readIconDelivery} from './icon-delivery.mjs'
import { publicSourcePins } from '../../ddli-makers/public-module.mjs'
import {cloudConfig} from './makers-region-config.mjs'

const workspace = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const sources = [
  'webos/ddli-lite/src/public.mjs',
  'webos/ddli-lite/src/alcy-wallpapers.mjs',
  'webos/ddli-lite/src/weather.mjs',
  'webos/ddli-lite/src/degrade.mjs',
  'webos/ddli-lite/src/website-contract.mjs',
  'webos/ddli-lite/src/wallpaper-contract.mjs',
  'webos/ddli-lite/src/widget-contract.mjs',
  'webos/ddli-lite/src/reader-contract.mjs',
  'webos/ddli-lite/src/ai-gateway.mjs',
  'webos/ddli-lite/src/app-center-stats-contract.mjs',
  'webos/ddli-lite/src/app-center-games-cutover.mjs','webos/ddli-lite/src/app-center-catalog.mjs',
  'webos/ddli-lite/src/retired-components.mjs',
  'webos/ddli-makers/ai-agent.mjs',
  'webos/ddli-lite/src/desktop-entries.mjs',
  ...['native.mjs','handler.mjs','provenance.json',...Object.keys(publicSourcePins).filter(x=>x!=='bridge.mjs')].map(x=>'webos/ddli-lite/src/public-native/'+x),
  ...['makers-handler.mjs','https-proxy.mjs','component-transport.mjs','service-auth.mjs','cloud-routes.mjs','template.mjs'].map(x=>'webos/ddli-lite/src/'+x),
  'webos/ddli-api/src/lib/contracts.mjs','webos/itab-probe/native-apps-contract.mjs',
  'webos/ddli-makers/native-response.mjs',
]
function reject(code){throw Error(code)}
async function source(root,relative){
  if(typeof relative!=='string'||!relative||/[\\:%?#\x00-\x1f]/.test(relative)||relative.split('/').some(x=>!x||x.startsWith('.')))reject('SOURCE_PATH_INVALID')
  const file=path.resolve(root,relative)
  if(!file.startsWith(root+path.sep)||await realpath(file)!==file||!(await lstat(file)).isFile())reject('SOURCE_INDIRECT')
  return readFile(file)
}
export async function assembleMakers({nativeStage,defaultsFile,origin,output,localCheck=false,mainlandRegion,overseasRegion,iconDirectory,adminDirectory,lightreadDirectory}){
  const functionsConfig=cloudConfig({mainlandRegion,overseasRegion})
  const url=new URL(origin)
  const local=localCheck&&['http://127.0.0.1:18138','http://127.0.0.1:18148'].includes(origin)
  if(url.origin!==origin||url.username||url.password||(!local&&url.protocol!=='https:'))reject('HTTPS_ORIGIN_REQUIRED')
  const stage=await realpath(nativeStage)
  const native=JSON.parse(await source(stage,'native-delivery.json'))
  const current=native.schemaVersion===2
  // New exports are qualified against the current reviewed package and adapters,
  // not against a self-reported output manifest alone.
  if(current){
    const artifacts=path.resolve(workspace,'../artifacts'),out=path.resolve(output)
    if(!stage.startsWith(artifacts+path.sep)||!out.startsWith(artifacts+path.sep)||
      await realpath(path.dirname(out))!==path.dirname(out))reject('PROJECT_ARTIFACT_PATH_REQUIRED')
    const defaultsPath=path.resolve(defaultsFile)
    if(!defaultsPath.startsWith(artifacts+path.sep)&&!defaultsPath.startsWith(workspace+path.sep))reject('PROJECT_DEFAULTS_PATH_REQUIRED')
    const inventory=JSON.parse(await readFile(path.join(artifacts,'itab-2.3.31/original-inventory.json'),'utf8'))
    await loadItab2331Delivery({directory:stage,sourceDirectory:path.join(workspace,'vendor/itab-2.3.31'),inventory,origin})
  }else await loadNativeDelivery({directory:stage,origin})
  // Rewrite only after the reviewed original package has passed strict validation.
  const icons=iconDirectory?await readIconDelivery(iconDirectory,origin):null
  const initialDesktop=await loadInitialDesktop(defaultsFile)
  createTemplate(initialDesktop)
  const bundle=current?null:JSON.parse(await source(stage,'src/generated/makers-native.json'))
  const inputs=[]
  const content=new Map()
  const add=(name,bytes)=>{if(content.has(name))reject('DUPLICATE_OUTPUT');content.set(name,Buffer.from(bytes))}
  for(const name of sources.filter(name=>!current||name!=='webos/ddli-makers/native-response.mjs')){const bytes=await source(workspace,name);add(name,bytes);inputs.push({path:name,sha256:sha(bytes)})}
  const pkg=JSON.parse(await source(workspace,'webos/ddli-lite/package.json'))
  const lock=JSON.parse(await source(workspace,'webos/ddli-lite/package-lock.json'))
  // Build Node and Cloud Functions runtime are distinct platform settings.
  pkg.engines={node:'>=20'};lock.packages[''].engines=pkg.engines
  pkg.scripts={build:'node assert-candidate.mjs'}
  add('package.json',JSON.stringify(pkg,null,2)+'\n');add('package-lock.json',JSON.stringify(lock,null,2)+'\n')
  const nativeAssets=new Map()
  for(const item of native.files.filter(item=>item.path.startsWith('public/'))){
    const bytes=await source(stage,item.path)
    if(bytes.length!==item.bytes||sha(bytes)!==item.sha256)reject('NATIVE_CHANGED')
    nativeAssets.set(item.path,bytes)
  }
  const deliveredAssets=icons?icons.mirror.rewriteAssets(nativeAssets):nativeAssets
  // Keep '/' and /newtab.html byte-identical after the reviewed icon rewrite.
  if(current)deliveredAssets.set('public/index.html',deliveredAssets.get('public/newtab.html'))
  for(const [name,bytes] of deliveredAssets)add(name,bytes)
  let lightreadFiles=0
  if(lightreadDirectory){
    const root=path.resolve(lightreadDirectory),artifacts=path.resolve(workspace,'../artifacts')
    if(!root.startsWith(artifacts+path.sep)||await realpath(root)!==root)reject('PROJECT_LIGHTREAD_ARTIFACT_PATH_REQUIRED')
    const extensions=new Set(['.html','.js','.mjs','.css','.json','.webmanifest','.wasm','.png','.jpg','.jpeg','.webp','.avif','.svg','.ico','.woff','.woff2','.ttf','.ogg','.mp3','.m4a','.txt'])
    const copy=async relative=>{
      for(const name of await readdir(path.join(root,relative))){
        if(name.startsWith('.'))reject('LIGHTREAD_HIDDEN_FILE')
        const file=path.join(relative,name),info=await lstat(path.join(root,file))
        if(info.isSymbolicLink())reject('LIGHTREAD_INDIRECT_FILE')
        if(info.isDirectory()){await copy(file);continue}
        if(!info.isFile()||!extensions.has(path.extname(name).toLowerCase())||info.size>32*1024*1024)reject('LIGHTREAD_ASSET_INVALID')
        add('public/lightread/'+file.split(path.sep).join('/'),await readFile(path.join(root,file)));lightreadFiles++
      }
    }
    await copy('')
    if(!content.has('public/lightread/index.html')||!content.has('public/lightread/manifest.webmanifest')||!content.has('public/lightread/sw.js'))reject('LIGHTREAD_BUILD_INCOMPLETE')
  }
  if(icons)for(const [name,bytes]of icons.files)add('public/aitab-assets/'+name,bytes)
  let adminFiles=0,adminAssetsSHA256=null
  if(current){
    const adminRoot=path.resolve(adminDirectory||path.resolve(workspace,'../artifacts/admin-public'))
    if(adminDirectory&&!adminRoot.startsWith(path.resolve(workspace,'../artifacts')+path.sep))reject('PROJECT_ADMIN_ARTIFACT_PATH_REQUIRED')
    const admin=await buildAdminAssets(adminRoot),inventory=[]
    for(const [route,{bytes}] of admin){
      const name='public'+route;add(name,bytes);inventory.push({path:name,bytes:bytes.length,sha256:sha(bytes)})
    }
    inventory.sort((a,b)=>a.path.localeCompare(b.path));adminFiles=inventory.length;adminAssetsSHA256=sha(JSON.stringify(inventory))
  }
  add('webos/ddli-lite/generated/defaults.mjs','export default '+JSON.stringify(initialDesktop)+'\n')
  // The official CLI transforms import-looking text even inside string literals.
  // Encode the reviewed native payload so only real module imports are scanned.
  if(!current)add('webos/ddli-lite/generated/native.mjs',"export default JSON.parse(Buffer.from('"+Buffer.from(JSON.stringify(bundle)).toString('base64')+"','base64').toString('utf8'))\n")
  // A source-only entry without defaults must NEVER be copied as the final entry.
  add('webos/ddli-lite/generated/entry.mjs',`import {createMakersHandler} from '../src/makers-handler.mjs'
import initialDesktop from './defaults.mjs'
const handler=createMakersHandler({initialDesktop})
export const onRequest=context=>${local?'Promise.resolve(new Response("Local qualification artifact",{status:503}))':'handler(context)'}
`)
  const entry="export {onRequest} from '../../webos/ddli-lite/generated/entry.mjs'\n"
  add('cloud-functions/dtab/[[default]].js',entry)
  add('cloud-functions/catalog/desktop-template.js',entry)
  add('cloud-functions/aitab/[[default]].js',entry)
  for(const route of publicPaths){
    const segments=route.slice(1).split('/')
    add('cloud-functions'+route+'.js',"export {onRequest} from '"+'../'.repeat(segments.length)+"webos/ddli-lite/generated/entry.mjs'\n")
  }
  add('cloud-functions/__dtab_media/[[default]].js',`export const onRequest=({request})=>new Response(request.method==='HEAD'?null:'媒体工具尚未开放',{status:['GET','HEAD'].includes(request.method)?503:405,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Type':'text/plain; charset=utf-8'}})\n`)
  const aiEntry='webos/ddli-makers/ai-agent.mjs'
  const aiExport=method=>local?`export const ${method}=()=>new Response('Local qualification artifact',{status:503})\n`:null
  add('agents/ddli-ai/v1/status.js',aiExport('onRequestGet')||`import {onRequest as handler} from '../../../${aiEntry}'\nexport async function onRequestGet(context){return handler(context)}\n`)
  add('agents/ddli-ai/v1/chat/completions.js',aiExport('onRequestPost')||`import {onRequest as handler} from '../../../../${aiEntry}'\nexport async function onRequestPost(context){return handler(context)}\n`)
  add('.env.example',await source(workspace,'webos/ddli-makers/ai.env.example'))
  if(!current)add('cloud-functions/native-boot.js',`import {nativeResponse} from '../webos/ddli-makers/native-response.mjs'
import bundle from '../webos/ddli-lite/generated/native.mjs'
export const onRequest=context=>{
  if(${local?'true':'false'}||context.env?.DDLI_LITE_ORIGIN!==bundle.origin)return new Response('Origin not qualified',{status:503,headers:{'Cache-Control':'no-store'}})
  const url=new URL(context.request.url);url.pathname='/__dtab_storage_boot.mjs'
  return nativeResponse(new Request(url,context.request),bundle,bundle.origin,'makers')
}
`)
  const securityHeaders=[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
    {key:'X-Frame-Options',value:'SAMEORIGIN'},
    {key:'Strict-Transport-Security',value:'max-age=31536000'}
  ]
  // Direct Upload may serve .mjs as application/octet-stream. Browsers reject that
  // MIME for ES modules, so declare every delivered module's exact public path.
  const moduleHeaders=[...content.keys()].filter(name=>name.startsWith('public/')&&name.endsWith('.mjs')).sort().map(name=>({
    source:name.slice('public'.length),headers:[...securityHeaders,{key:'Content-Type',value:'text/javascript; charset=utf-8'}]
  }))
  add('edgeone.json',JSON.stringify({installCommand:'npm ci --ignore-scripts --no-audit --no-fund',buildCommand:'npm run build',outputDirectory:'public',
    nodeVersion:'22.11.0',rewrites:current?[]:[{source:'/__dtab_storage_boot.mjs',destination:'/native-boot'}],
    redirects:[],
    // https://pages.edgeone.ai/document/edgeone-json : default and specific header rules.
    headers:[{source:'/*',headers:securityHeaders},...moduleHeaders],cloudFunctions:functionsConfig,agents:{}},null,2)+'\n')
  add('assert-candidate.mjs',`import {readFile} from 'node:fs/promises'
const candidate=JSON.parse(await readFile(new URL('./assembly-manifest.json',import.meta.url),'utf8'))
if(candidate.localCheck)throw Error('LOCAL_ARTIFACT_NOT_DEPLOYABLE')
console.log('Source candidate prepared; platform build/runtime qualification still required')
`)
  add('NOT-DEPLOYABLE.txt','Source assembly only. No deployment, platform-route verification, external PG qualification or browser acceptance. Local qualification artifacts always refuse cloud execution.\n')
  const out=path.resolve(output)
  await mkdir(out,{recursive:false}) // Must be a fresh output, never overwrite.
  const files=[]
  for(const [relative,bytes]of content){
    const file=path.join(out,relative);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,bytes,{flag:'wx'})
    files.push({path:relative,bytes:bytes.length,sha256:sha(bytes)})
  }
  const manifest={schemaVersion:current?2:1,nativeVersion:current?'2.3.31':'legacy',rootAlias:current?{from:'/newtab.html',to:'/index.html'}:null,origin,localCheck:local,readyToDeploy:false,platformRoutesVerified:false,
    cloudVerified:false,databaseConnected:false,browserVerified:false,staticFiles:native.staticFiles,adminFiles,adminAssetsSHA256,adminIncluded:adminFiles>0,adminDirectoryExplicit:Boolean(adminDirectory),
    lightreadIncluded:lightreadFiles>0,lightreadFiles,aiRoutes:['/ddli-ai/v1/status','/ddli-ai/v1/chat/completions'],
    defaultsSHA256:sha(JSON.stringify(initialDesktop)),icons:icons?{...icons.summary,staticPrefix:'/aitab-assets/',rewrittenAfterNativeVerification:true}:null,publicRoutes:[...publicPaths],inputs,files,
    gaps:['Official Makers build and rewrite/function precedence qualification','Fixed HTTPS BFF upstream and runtime service credentials qualification','Original browser end-to-end','Other original public APIs not yet implemented',...(!lightreadFiles?['LightRead build not included; use --lightread']:[])]}
  await writeFile(path.join(out,'assembly-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'})
  return {directory:out,files:files.length,staticFiles:native.staticFiles,localCheck:local,readyToDeploy:false}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2),options={}
    for(let i=0;i<args.length;i++){
      if(args[i]==='--local-check'){options.localCheck=true;continue}
      const key={'--native-stage':'nativeStage','--defaults':'defaultsFile','--origin':'origin','--output':'output','--icons':'iconDirectory','--admin':'adminDirectory','--lightread':'lightreadDirectory','--mainland-region':'mainlandRegion','--overseas-region':'overseasRegion'}[args[i]]
      if(!key||!args[i+1]||options[key])reject('ARGUMENTS_INVALID');options[key]=args[++i]
    }
    if(!options.nativeStage||!options.defaultsFile||!options.origin||!options.output)reject('ARGUMENTS_REQUIRED')
    console.log(JSON.stringify(await assembleMakers(options)))
  }catch(error){console.error(JSON.stringify({passed:false,reason:/^[A-Z_]+$/.test(error.message||'')?error.message:'ASSEMBLY_FAILED'}));process.exitCode=1}
}
