import {buildCreatorGuide} from './build-creator-guide.mjs';
import {readFile,writeFile,mkdir,rename,readdir} from 'node:fs/promises';
import path from 'node:path';
import {removeBuiltInItabLinks} from '../source/webos/ddli-lite/src/itab-2331-outbound.mjs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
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
const qrcodeRequire=createRequire(new URL('../source/admin/packages/effects/common-ui/package.json',import.meta.url));
const qrcodeEntry=qrcodeRequire.resolve('qrcode');
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.resolve(root,process.env.AITAB_WORKERS_OUTPUT||'artifacts/workers'),stage=out+'-build-'+Date.now();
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
const toLive=text=>text.replace(/https?:\/\/files\.itab\.link\/([^"'`\s\\)#<>]+)/g,(whole,rest)=>{
 // A template slot is a path assembled at run time (an uploaded icon name, for
 // example). The gateway still checks its first segment, so send it there too.
 if(rest.startsWith('${'))return livePrefix+rest;
 if(rest.endsWith('/')||!rest.includes('/')||rest.startsWith('itabcrx/'))return whole;
 return livePrefix+rest;
});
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
// Rewrite every shipped text asset, then leave the manifest and hashes untouched.
async function localizeShipped(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  if(entry.name==='aitab-assets')continue;
  const file=path.join(dir,entry.name);
  if(entry.isDirectory()){await localizeShipped(file);continue;}
  if(!/\.(?:js|mjs|css|html|webmanifest)$/.test(entry.name)||file.endsWith(path.join('ddli.cn','desktop-icon-map.mjs')))continue;
  const text=await readFile(file,'utf8');
  const next=toLive(dir.endsWith(path.sep+'chunks')?removeBuiltInItabLinks(entry.name,text):text)
   .replaceAll(paletteAlias[0],paletteAlias[1])
   .split(analyticsHost[0]).join(analyticsHost[1])
   .replace(bingPicture[0],bingPicture[1]);
  if(next!==text)await writeFile(file,next);
 }
}
// The first-paint wallpaper layer runs before the app has migrated saved data,
// so an address stored by an earlier build would still leave this site.
async function patchInitWallpaper(file){
 const text=await readFile(file,'utf8');
 const before='let src = wallpaper.type == 2 ? wallpaper.thumb : (wallpaper.thumb || wallpaper.src);';
 if(text.split(before).length!==2)throw Error('INIT_WALLPAPER_SEAM_CHANGED');
 const after=before+'\n        if (typeof src === "string" && src.indexOf("https://files.itab.link/") === 0) src = "/aitab-assets/live/" + src.slice(24);';
 await writeFile(file,text.replace(before,()=>after));
}
const assets=new Map(built);
for(const [name,bytes] of built){
 if(!/\.(?:js|mjs|css|html)$/.test(name)||name==='/ddli.cn/desktop-icon-map.mjs')continue;
 const text=bytes.toString('utf8'),next=toLive(text);
 if(next!==text)assets.set(name,Buffer.from(next));
}
await mkdir(path.join(stage,'public'),{recursive:true});
for(const [name,bytes] of icons.files){
 const target=path.join(stage,'public/aitab-assets',name);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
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
// These legacy clients have no platform API yet; do not publish their bundles.
for(const [dir,title] of [['admin','管理端'],['lightread','阅读器'],['memora','相册']]){
 const target=path.join(stage,'public',dir);
 await mkdir(target,{recursive:true});
 await writeFile(path.join(target,'index.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>${title}</title><main><h1>${title}</h1><p>暂不可用</p></main></html>`);
}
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
 return icons.mirror.localize(text).replaceAll('/__ddli/','/ddli.cn/');
};
const bundledCatalog=localize(JSON.stringify({widgets:rows.widgets,websites:rows.websites,wallpapers:rows.wallpapers}));
const bundledDesktop=localize(JSON.stringify(initialDesktop));
await writeFile(path.join(stage,'public-catalog.json'),bundledCatalog);
await writeFile(path.join(stage,'default-desktop.json'),bundledDesktop);
await writeFile(path.join(stage,'public/ddli.cn/default-layout.json'),bundledDesktop);
// Native widget previews and desktop placement share this build-time trusted list.
const nativeCatalog={widgets:rows.widgets.map(({id,original,categories,recommended})=>({...original,_id:id,categorys:categories,recommended}))};
await writeFile(path.join(stage,'public/ddli.cn/app-center-native-catalog.json'),localize(JSON.stringify(nativeCatalog)));
await writeFile(path.join(stage,'public/ddli.cn/app-icons.mjs'),await readFile(path.join(root,'source/webos/ddli-lite/src/app-icons.mjs')));
// The worker maps outgoing JSON with this table; it has no file system of its own.
await writeFile(path.join(stage,'icon-map.json'),icons.manifestBytes.toString('utf8'));
const workerAssets=path.join(stage,'public/__worker');
await mkdir(workerAssets,{recursive:true});
await writeFile(path.join(workerAssets,'public-catalog.json'),bundledCatalog);
await writeFile(path.join(workerAssets,'default-desktop.json'),bundledDesktop);
await writeFile(path.join(workerAssets,'large-assets.json'),JSON.stringify(largeAssets));
await writeFile(path.join(workerAssets,'icon-map.json'),icons.manifestBytes);
await writeFile(path.join(stage,'large-assets.json'),JSON.stringify(largeAssets));
const creatorIndex = path.join(stage, 'public/creator/index.html');
await mkdir(path.dirname(creatorIndex), {recursive: true});
await writeFile(creatorIndex, await readFile(path.join(root, 'source/admin/apps/creator/index.html')));
const creatorAssets = path.join(stage, 'public/creator/assets');
await bundle({entryPoints:[path.join(root,'source/admin/apps/creator/src/main.ts')],outfile:path.join(creatorAssets,'creator.js'),bundle:true,platform:'browser',format:'esm',target:'es2020',minify:true,nodePaths:[path.join(root,'source/admin/apps/web-antd/node_modules'),path.dirname(path.dirname(path.dirname(qrcodeEntry)))],define:{'process.env.NODE_ENV':'"production"'}});
const checker = path.join(stage, 'public/creator/aitab-check.mjs');
await mkdir(path.dirname(checker), {recursive: true});
await bundle({entryPoints:[fileURLToPath(new URL('./aitab-check.mjs',import.meta.url))],outfile:checker,bundle:true,platform:'node',format:'esm',target:'node24',legalComments:'none'});
await writeFile(path.join(stage,'public/creator/sdk.d.ts'),await readFile(path.join(root,'source/workers/assets/creator/sdk.d.ts')));
await buildCreatorGuide(root,path.dirname(checker));
await writeFile(path.join(stage,'public/_headers'),'/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/admin/*\n  Cache-Control: no-store\n');
await patchInitWallpaper(path.join(stage,'public/js/init.js'));
await localizeShipped(path.join(stage,'public'));
await writeFile(path.join(stage,'build.json'),JSON.stringify({builtAt:new Date().toISOString(),sourceVersion:'2.3.31',product:'AiTab',version:productVersion,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0,assets:assets.size},null,2));
try{await rename(out,out+'-previous-'+Date.now());}catch(error){if(error.code!=='ENOENT')throw error;}
await rename(stage,out);
console.log(JSON.stringify({built:true,output:out,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0}));
