import {readFile,writeFile,mkdir,rename,cp,readdir} from 'node:fs/promises';
import path from 'node:path';
import {removeBuiltInItabLinks} from '../source/webos/ddli-lite/src/itab-2331-outbound.mjs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildItab2331Assets,isItab2331PublicAsset} from '../source/webos/ddli-lite/src/itab-2331.mjs';
import {readIconDelivery} from '../source/webos/ddli-lite/scripts/icon-delivery.mjs';
import {loadItab2331Defaults} from '../source/webos/ddli-lite/src/itab-2331-defaults.mjs';
import {buildAdminAssets} from '../source/webos/ddli-lite/src/admin-assets.mjs';
import {catalogSeedRows} from '../source/workers/src/catalog-seed.mjs';
import {nativeIconReplacements} from '../source/webos/ddli-lite/src/app-icons.mjs';
import {productVersion} from '../source/webos/ddli-lite/src/product-version.mjs';
await import('./build-brand.mjs');
const root=fileURLToPath(new URL('../',import.meta.url)),out=path.resolve(root,process.env.AITAB_WORKERS_OUTPUT||'artifacts/workers'),stage=out+'-build-'+Date.now();
const json=async p=>JSON.parse(await readFile(path.join(root,p),'utf8'));
const directory=path.join(root,'source/vendor/itab-2.3.31'),inventory=await json('artifacts/itab-2.3.31/original-inventory.json');
const initialDesktop=await loadItab2331Defaults(directory);
// Mirrored icons stay on this site's origin, so the same static build serves every host.
const icons=await readIconDelivery(path.join(root,'artifacts/itab-icons'),'');
const built=icons.mirror.rewriteAssets(await buildItab2331Assets({directory,inventory}));
// A few addresses are assembled from data at run time, so no manifest entry can name
// them. Point the remaining prefix at the same-origin gateway; bare directory prefixes
// and the extension download keep their original host.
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
async function localizeShipped(dir,prebuilt=false){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  if(entry.name==='aitab-assets')continue;
  const file=path.join(dir,entry.name);
  if(entry.isDirectory()){await localizeShipped(file,prebuilt||(dir===path.join(stage,'public')&&['admin','lightread','memora'].includes(entry.name)));continue;}
  if(!/\.(?:js|mjs|css|html|webmanifest)$/.test(entry.name)||file.endsWith(path.join('ddli.cn','desktop-icon-map.mjs')))continue;
  const text=await readFile(file,'utf8');
  let next=toLive(dir.endsWith(path.sep+'chunks')?removeBuiltInItabLinks(entry.name,text):text)
   .replaceAll(paletteAlias[0],paletteAlias[1])
   .split(analyticsHost[0]).join(analyticsHost[1])
   .replace(bingPicture[0],bingPicture[1]);
  if(prebuilt)next=next.replaceAll('/__ddli/','/ddli.cn/');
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
const adminSource=process.env.AITAB_ADMIN_ASSETS||path.join(root,'artifacts/admin-workers');
await buildAdminAssets(adminSource);await cp(adminSource,path.join(stage,'public/admin'),{recursive:true});
await cp(path.join(root,'artifacts/lightread-web'),path.join(stage,'public/lightread'),{recursive:true});
// The album surface is compiled from Memora's Vue SFCs, not the native host bridge.
const memoraSource=path.join(root,'artifacts/memora-web');
await readFile(path.join(memoraSource,'index.html'));
await cp(memoraSource,path.join(stage,'public/memora'),{recursive:true});
const current=await json('artifacts/itab-2.3.31/widget-import/current-snapshot.json');
if(!/^artifacts\/itab-2\.3\.31\/widget-import\/snapshot-\d+\/snapshot\.json$/.test(current.snapshot))throw Error('Invalid widget snapshot path');
const snapshot=await json(current.snapshot);
const extra={};
for(const [key,directory] of [['websites','website-import'],['wallpapers','wallpaper-import']]){
 const current=await json('artifacts/itab-2.3.31/'+directory+'/current-snapshot.json');
 if(typeof current.snapshot!=='string'||!current.snapshot.startsWith('artifacts/itab-2.3.31/'+directory+'/snapshot-')||!current.snapshot.endsWith('/snapshot.json'))throw Error('Invalid catalog snapshot path');
 extra[key]=await json(current.snapshot);
}
const rows=catalogSeedRows(initialDesktop,snapshot,extra);
// Bundled component icons already exist locally; the remote copies are gone (404).
// Replace those first, then map every remaining mirrored address to this site.
const iconReplacements=Object.entries(nativeIconReplacements);
const localize=text=>{
 for(const [from,to] of iconReplacements)text=text.replaceAll(from,to);
 return icons.mirror.localize(text).replaceAll('/__ddli/','/ddli.cn/');
};
const quote=v=>v===null?'NULL':typeof v==='boolean'?String(+v):typeof v==='number'?String(v):"'"+String(typeof v==='object'?JSON.stringify(v):v).replaceAll("'","''")+"'";
const insert=(table,rows)=>rows.map(row=>'INSERT OR IGNORE INTO '+table+'('+Object.keys(row).join(',')+') VALUES('+Object.values(row).map(quote).join(',')+');');
const seed=[...insert('public_widgets',rows.widgets),...insert('app_center_apps',rows.apps),...insert('public_websites',rows.websites||[]),...insert('public_wallpapers',rows.wallpapers||[]),"UPDATE site_settings SET default_desktop="+quote(initialDesktop)+' WHERE singleton=1 AND default_desktop IS NULL;'];
const bundledDesktop=localize(JSON.stringify(initialDesktop));
await writeFile(path.join(stage,'default-desktop.json'),bundledDesktop);
await writeFile(path.join(stage,'public/ddli.cn/default-layout.json'),bundledDesktop);
// Native widget previews and desktop placement share this build-time trusted list.
const nativeCatalog={widgets:rows.widgets.map(({id,original,categories,recommended})=>({...original,_id:id,categorys:categories,recommended}))};
await writeFile(path.join(stage,'public/ddli.cn/app-center-native-catalog.json'),localize(JSON.stringify(nativeCatalog)));
await writeFile(path.join(stage,'public/ddli.cn/app-icons.mjs'),await readFile(path.join(root,'source/webos/ddli-lite/src/app-icons.mjs')));
// The worker maps outgoing JSON with this table; it has no file system of its own.
await writeFile(path.join(stage,'icon-map.json'),icons.manifestBytes.toString('utf8'));
await writeFile(path.join(stage,'large-assets.json'),JSON.stringify(largeAssets));
await writeFile(path.join(stage,'seed.sql'),localize(seed.join('\n'))+'\n');
await writeFile(path.join(stage,'public/_headers'),'/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/admin/*\n  Cache-Control: no-store\n');
await patchInitWallpaper(path.join(stage,'public/js/init.js'));
await localizeShipped(path.join(stage,'public'));
await writeFile(path.join(stage,'build.json'),JSON.stringify({builtAt:new Date().toISOString(),sourceVersion:'2.3.31',product:'AiTab',version:productVersion,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0,assets:assets.size},null,2));
try{await rename(out,out+'-previous-'+Date.now());}catch(error){if(error.code!=='ENOENT')throw error;}
await rename(stage,out);
console.log(JSON.stringify({built:true,output:out,widgets:rows.widgets.length,webApps:rows.apps.length,websites:rows.websites?.length||0,wallpapers:rows.wallpapers?.length||0}));
