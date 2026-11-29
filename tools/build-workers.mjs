import {buildCreatorGuide} from './build-creator-guide.mjs';
import {buildPreviewGames} from './local-preview/game-packages.mjs';
import {syncPackageSizeDocs} from './sync-package-size-docs.mjs';
import {readFile,writeFile,mkdir,rename,readdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {removeInstallVersionCheck,rewriteLocalMediaParameters} from '../source/webos/ddli-lite/src/itab-2331-outbound.mjs';
import {checkPublicWidgetOutput} from './check-public-widget-output.mjs';
import {dedupeDesktopChunks} from './dedupe-desktop-chunks.mjs';
import {optimizeObservedDesktopMedia,addFontDisplaySwap} from './desktop-media.mjs';
import {slimDesktopEntry} from './slim-desktop-entry.mjs';
import {fingerprintDesktop} from './fingerprint-desktop.mjs';
import {desktopBudget} from './check-desktop-budget.mjs';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildItab2331Assets,isItab2331PublicAsset} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {loadItab2331Defaults} from '../source/webos/ddli-lite/src/itab-2331-defaults.mjs';
import {catalogSeedRows} from '../source/workers/src/catalog-seed.mjs';
import {verifyItab2331Inventory} from '../source/webos/ddli-lite/src/itab-2331-inventory.mjs';
import {readIconDeliveryArchive,readNativeAppAssetsArchive} from '../source/webos/ddli-lite/scripts/icon-delivery.mjs';
import {nativeIconReplacements} from '../source/webos/ddli-lite/src/app-icons.mjs';
import {createRequire} from 'node:module';
import {productVersion} from '../source/webos/ddli-lite/src/product-version.mjs';
await import('./build-brand.mjs');
const {build:bundle}=createRequire(new URL('../source/workers/package.json',import.meta.url))('esbuild');
const creatorRequire=createRequire(new URL('../source/admin/apps/creator/package.json',import.meta.url));
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.resolve(root,process.env.AITAB_WORKERS_OUTPUT||'artifacts/workers'),stage=out+'-build-'+Date.now();
const localPreview=path.basename(out)==='local-preview-web';
function buildClient(script, key, client){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[path.join(root,'tools',script)],{env:{...process.env,[key]:path.join(stage,'public',client)},stdio:'inherit'});
  child.once('error',reject);
  child.once('exit',code=>code===0 ? resolve() : reject(Error(`${client} build failed (${code})`)));
 });
}
const json=async p=>JSON.parse(await readFile(path.join(root,p),'utf8'));
const directory=path.join(root,'source/vendor/itab-2.3.31');
async function inventoryFiles(dir,prefix=''){
 const files=[];
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const relative=prefix+entry.name,file=path.join(dir,entry.name);
  if(entry.isDirectory())files.push(...await inventoryFiles(file,relative+'/'));
  else if(entry.isFile()){const bytes=await readFile(file);files.push({path:relative,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
  else throw Error('INVALID_VENDOR_ENTRY');
 }
 return files;
}
const inventory=verifyItab2331Inventory({version:'2.3.31',entry:'newtab.html',files:(await inventoryFiles(directory)).sort((a,b)=>a.path.localeCompare(b.path,'en'))});
const initialDesktop=await loadItab2331Defaults(directory);
const icons=await readIconDeliveryArchive(path.join(root,'source/vendor/itab-public-icons-2.3.31.tar.gz'),'');
const nativeAssets=await readNativeAppAssetsArchive(path.join(root,'source/vendor/native-app-assets-1.0.tar.gz'));
const built=icons.mirror.rewriteAssets(await buildItab2331Assets({directory,inventory,nativeAssets}));
// Runtime CDN references use the restricted same-origin gateway; path validation
// and the remote host are enforced by the Worker handler.
const livePrefix='/aitab-assets/live/';
const toLive=text=>text.replace(/https?:\/\/files\.itab\.link\//gi,livePrefix).replaceAll('x-oss-process','variant');
// The palette helper only looks at media it recognises. Teach it the same-origin
// form, so a local wallpaper still gets its accent colour without an off-site call.
const paletteAlias=['["files.codelife.cc","files.itab.link"]','["files.codelife.cc","files.itab.link","/aitab-assets/live/"]'];
// Usage events would otherwise leave for a third-party collector. They keep their
// shape locally and the same-origin endpoint answers 204 without storing anything.
const analyticsHost=['https://www.google-analytics.com/g/collect','/ddli.cn/analytics/collect'];
// Bing pictures arrive inside /api/bing responses and saved desktops, so the host
// is rewritten wherever the front end would build a request from data.
const bingPicture=[/https?:\/\/cn\.bing\.com\/(?:\/?)th([?#])/g,'/bing-assets/th$1'];
// Addresses the front end assembles from data are not part of the entry bundle.
const {assets:mediaAssets,report:mediaReport}=await optimizeObservedDesktopMedia(new Map([...icons.files].map(([name,data])=>['/aitab-assets/'+name,data])));
const mediaNames=new Map(mediaReport.map(v=>[path.basename(v.source),path.basename(v.output)]));
// Rewrite every shipped text asset, then leave the manifest and hashes untouched.
async function localizeShipped(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  // Mirrored payloads and Worker-only assets are also part of the output.
  const file=path.join(dir,entry.name);
  if(entry.isDirectory()){await localizeShipped(file);continue;}
  if(!/\.(?:js|mjs|css|html|webmanifest|json|svg|map)$/i.test(entry.name))continue;
  const text=await readFile(file,'utf8');
  const chunkText=dir.endsWith(path.sep+'chunks')?removeInstallVersionCheck(entry.name,text):text;
  const next=toLive(rewriteLocalMediaParameters(entry.name,chunkText)).replace(/[a-f0-9]{32}\.(?:jpg|png)/g,name=>mediaNames.get(name)??name)
   .replaceAll(paletteAlias[0],paletteAlias[1])
   .split(analyticsHost[0]).join(analyticsHost[1])
   .replace(bingPicture[0],bingPicture[1])
   .replaceAll(String.raw`^https:\/\/files\.itab\.link\/`,String.raw`^\/aitab-assets\/live\/`)
   .replaceAll(String.raw`^https?:\/\/files\.itab\.link\/`,String.raw`^\/aitab-assets\/live\/`)
   .replaceAll(String.raw`^https:\/\/[a-z]+\.itab\.link`,String.raw`^\/aitab-assets\/live`)
   .replace(/(<meta name="referrer" content=")no-referrer(")/gi,'$1same-origin$2')
   .replace(/(?:https?:)?\/\/(?:base|api|widget|extension|www)\.itab\.link\/?/gi,'/')
   .replace(/(?:https?:)?\/\/itab\.link\/?/gi,'/')
   .replace(/files\.itab\.link\/?/gi,livePrefix)
   .replace(/itab\.link\/logo\//gi,'brand/logo/')
   .replace(/\b(?:www\.)?itab\.link\b/gi,'iTab');
  if(next!==text)await writeFile(file,next);
 }
}
const assets=new Map(built);
for(const [name,bytes] of built){
 if(!/\.(?:js|mjs|css|html)$/.test(name)||name==='/ddli.cn/desktop-icon-map.mjs')continue;
 const text=bytes.toString('utf8'),next=toLive(text);
 if(next!==text)assets.set(name,Buffer.from(next));
}
await mkdir(path.join(stage,'public'),{recursive:true});
for(const [name,bytes] of mediaAssets){
 const target=path.join(stage,'public',name);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
}
const largeAssets={};
for(const [url,bytes] of assets){
 if(!isItab2331PublicAsset(url))continue;
 if(bytes.length>25*1024*1024){
  const sha256=createHash('sha256').update(bytes).digest('hex'),key='runtime/'+sha256+path.extname(url),file='r2-static/'+key;
  const target=path.join(stage,file);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
  largeAssets[url]={key,file,size:bytes.length,sha256,type:path.extname(url)==='.wasm'?'application/wasm':'application/octet-stream'};continue;
 }
 const target=path.join(stage,'public',url.slice(1));await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
}
// Cloud builds keep the existing client placeholders until release is approved.
for(const [dir,title] of [['admin','管理端'],...(!localPreview ? [['lightread','阅读器'],['memora','相册']] : [])]){
 const target=path.join(stage,'public',dir);
 await mkdir(target,{recursive:true});
 await writeFile(path.join(target,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${title}</title><main><h1>${title}</h1><p>暂不可用</p></main></html>`);
}
if(localPreview)await Promise.all([
 buildClient('build-lightread.mjs','AITAB_LIGHTREAD_OUTPUT','lightread'),
 buildClient('build-memora-web.mjs','AITAB_MEMORA_OUTPUT','memora'),
]);
const snapshot=await json('source/workers/assets/widget-snapshot.json');
const extra={
 websites:await json('source/workers/assets/website-snapshot.json'),
 wallpapers:await json('source/workers/assets/wallpaper-snapshot.json'),
};
const rows=catalogSeedRows(initialDesktop,snapshot,extra);
// Keep the original catalog values; only known mirrored and bundled icons change origin.
const iconReplacements=Object.entries(nativeIconReplacements);
const localize=text=>{
 for(const [from,to] of iconReplacements)text=text.replaceAll(from,to);
 return toLive(icons.mirror.localize(text.replaceAll('/__ddli/','/ddli.cn/'))).replaceAll('x-oss-process','variant');
};
const bundledCatalog=localize(JSON.stringify({widgets:rows.widgets,websites:rows.websites,wallpapers:rows.wallpapers}));
const bundledDesktop=localize(JSON.stringify(initialDesktop));
await writeFile(path.join(stage,'public-catalog.json'),bundledCatalog);
await writeFile(path.join(stage,'default-desktop.json'),bundledDesktop);
await writeFile(path.join(stage,'public/ddli.cn/default-layout.json'),bundledDesktop);
// Native widget previews and desktop placement share this build-time trusted list.
const nativeCatalog={widgets:rows.widgets.map(({id,original,categories,recommended,requires_login,tier})=>({...original,_id:id,categorys:categories,recommended,requiresLogin:requires_login,tier}))};
await writeFile(path.join(stage,'public/ddli.cn/app-center-native-catalog.json'),localize(JSON.stringify(nativeCatalog)));
await writeFile(path.join(stage,'public/ddli.cn/app-icons.mjs'),await readFile(path.join(root,'source/webos/ddli-lite/src/app-icons.mjs')));
// The worker maps outgoing JSON with this table; it has no file system of its own.
const iconMap=Object.fromEntries(Object.entries(JSON.parse(icons.manifestBytes.toString('utf8'))).map(([url,name])=>[url.replace(/^https?:\/\/files\.itab\.link\//,'').replace(/([?&])x-oss-process=/g,'$1variant='),name]));
const iconMapBytes=Buffer.from(JSON.stringify(iconMap));
await writeFile(path.join(stage,'icon-map.json'),iconMapBytes);
const workerAssets=path.join(stage,'public/__worker');
await mkdir(workerAssets,{recursive:true});
await writeFile(path.join(workerAssets,'public-catalog.json'),bundledCatalog);
await writeFile(path.join(workerAssets,'default-desktop.json'),bundledDesktop);
await writeFile(path.join(workerAssets,'large-assets.json'),JSON.stringify(largeAssets));
await writeFile(path.join(workerAssets,'icon-map.json'),iconMapBytes);
await writeFile(path.join(stage,'large-assets.json'),JSON.stringify(largeAssets));
const {build:buildCreator}=await import(pathToFileURL(creatorRequire.resolve('vite')).href);
await buildCreator({configFile:path.join(root,'source/admin/apps/creator/vite.config.mjs'),build:{outDir:path.join(stage,'public/creator')}});
const checker = path.join(stage, 'public/creator/aitab-check.mjs');
await mkdir(path.dirname(checker), {recursive: true});
await bundle({entryPoints:[fileURLToPath(new URL('./aitab-check.mjs',import.meta.url))],outfile:checker,bundle:true,platform:'node',format:'esm',target:'node24',legalComments:'none'});
await syncPackageSizeDocs();
await buildCreatorGuide(root,path.dirname(checker));
if(localPreview)await buildPreviewGames(path.join(stage,'preview-games'));
await writeFile(path.join(stage,'public/_headers'),'/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n/admin/*\n  Cache-Control: no-store\n');
const {fingerprintCreator}=await import('./fingerprint-creator.mjs');
const fontCss=path.join(stage,'public/webfont/index.css');
await writeFile(fontCss,addFontDisplaySwap(await readFile(fontCss,'utf8')));
console.log('Desktop WebP:',JSON.stringify(mediaReport));
await localizeShipped(stage);
console.log('Desktop inline SVG:',await slimDesktopEntry(path.join(stage,'public')));
console.log('Desktop duplicate chunks:',await dedupeDesktopChunks(path.join(stage,'public')));
const limits=JSON.parse(await readFile(new URL('./desktop-budget.json',import.meta.url),'utf8'));
console.log('Desktop gzip budget:',await desktopBudget(path.join(stage,'public'),limits));
console.log('Desktop content-addressed files:',await fingerprintDesktop(path.join(stage,'public')));
await fingerprintCreator(path.join(stage,'public/creator'));
await buildCreator({configFile:path.join(root,'source/admin/apps/dashboard/vite.config.ts'),build:{outDir:path.join(stage,'public/dashboard')}});
await writeFile(path.join(stage,'build.json'),JSON.stringify({builtAt:new Date().toISOString(),sourceVersion:'2.3.31',product:'AiTab',version:productVersion,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0,assets:assets.size},null,2));
const scanned=await checkPublicWidgetOutput(stage);
console.log(`Public output scan: ${scanned} files; itab.link occurrences: 0`);
try{await rename(out,out+'-previous-'+Date.now());}catch(error){if(error.code!=='ENOENT')throw error;}
await rename(stage,out);
console.log(JSON.stringify({built:true,output:out,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0}));
