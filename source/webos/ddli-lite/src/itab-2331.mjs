import {frameSources} from './external-iframe-components.mjs';
import {nativeApps,nativeAppRegistryPaths,adaptNativeAppRegistry,nativeAppFiles,nativeAppVendorUrl,validateNativeApps,desktopIconFile} from './itab-2331-native-apps.mjs';
import {assetUploadModulePath,customIconModulePath,assetWebsiteModulePath,assetWallpaperModulePath,adaptItabAssetUpload,adaptItabCustomIcon,adaptItabAssetWebsite,adaptItabAssetWallpaper} from './itab-2331-assets.mjs';
import {notesSyncModulePath,adaptItabNotesSync} from './itab-2331-notes-sync.mjs';
import {websitePanelModulePath,adaptItabWebsitePanel} from './itab-2331-websites.mjs';
import {addIconPanelModulePath,homeContextMenuModulePath,addIconShortcutModulePath,adaptItabAddIconPanel,adaptItabHomeContextMenu,adaptItabAddIconShortcut} from './itab-2331-add-entry.mjs';
import {retiredRegistryPaths,adaptRetiredRegistry} from './itab-2331-retired-components.mjs';
import {restoredToolFrameModulePath,restoredToolFrameChunkPaths,adaptRestoredToolFrames} from './itab-2331-restored-tool-frames.mjs';
import {restoredUtilityChunkPaths,adaptRestoredUtilityChunk} from './itab-2331-restored-utilities.mjs';
import {restoredMediaModulePath,adaptRestoredMedia,loadRestoredMediaFiles} from './itab-2331-restored-media.mjs';
import {sidebarModulePaths,adaptItabSidebarModule} from './itab-2331-sidebar.mjs';
import {settingsPanelPaths,adaptItabSettingsPanel} from './itab-2331-panels.mjs';
import {wallpaperPanelModulePath,adaptItabWallpaperPanel} from './itab-2331-wallpapers.mjs';
import {wallpaperGuardModulePath,adaptItabWallpaperGuard} from './itab-2331-wallpaper-guard.mjs';
import {siteModulePaths,adaptItabSiteModule,adaptItabWebSearch} from './itab-2331-site.mjs';
import {linkModulePath,adaptItabLinks} from './itab-2331-links.mjs';
import {resetModulePath,resetConfigModulePath,adaptItabResetModule,adaptItabResetConfig} from './itab-2331-reset.mjs';
import {unionModulePath,adaptItabUnionModule} from './itab-2331-union.mjs';
import {accountModulePath,backupModulePath,adaptItabAccountModule,adaptItabBackupModule} from './itab-2331-account.mjs';
import {syncModulePath,adaptItabSyncModule,statisticsModulePath,adaptItabStatisticsModule} from './itab-2331-sync.mjs';
import {groupsModulePath,adaptItabGroupsModule,dragInputModulePath,adaptItabDragInput,adaptItabDesktopPaging,gridWheelModulePath,adaptItabGridWheel} from './itab-2331-groups.mjs';
import {saveModulePath,adaptItabSaveModule} from './itab-2331-save.mjs';
import {notesStoreModulePath,adaptItabNotesStore,notesContentModulePath,adaptItabNotesContent} from './itab-2331-notes.mjs';
import {todoContentModulePath,adaptItabTodoContent,todoStoreModulePath,adaptItabTodoStore} from './itab-2331-todo.mjs';
import {verifyItab2331Inventory} from './itab-2331-inventory.mjs';
import {componentSettingsModulePath,adaptItabComponentSettings,adaptItabDesktopLaunchers,adaptItabFolderMenu} from './itab-2331-components.mjs';
import {stockFeedbackChunkPaths,adaptStockFeedbackChunk} from './itab-2331-stock-feedback.mjs';
import {componentTransportModulePath,adaptItabComponentTransport,componentBarModulePath,adaptItabComponentBar,componentContentModulePath,adaptItabComponentContent,sportContentModulePath,adaptItabSportContent,weatherStoreModulePath,adaptItabWeatherStore} from './itab-2331-components.mjs';
import {appCoverUrl} from './app-cover-art.mjs';
import {nativeIconComponents,nativeIconDefaults,nativeIconReplacements} from './app-icons.mjs';
import {projectBrandAssets,applyProjectLabels} from './project-brand.mjs';
import {windowModulePath,dialogHostPath,recordingBarPath,adaptItabWindow,adaptItabDialogHost,adaptItabStandaloneGate,adaptItabStandaloneFlag} from './itab-2331-window.mjs';
// Version-specific native asset loader. Originals are read-only; no legacy build dependency.
import { readFile, readdir, realpath, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {identityModulePath,adaptItabIdentityModule} from './itab-2331-identity.mjs';
import { loginModulePath, adaptItabLoginModule } from './itab-2331-login.mjs';
import {sponsorModulePath,adaptItabSponsor} from './itab-2331-sponsor.mjs';
import { requestModulePath, adaptItabRequestModule } from './itab-2331-request.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const types = { '.txt':'text/plain; charset=utf-8', '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.wasm':'application/wasm', '.css':'text/css; charset=utf-8', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.ico':'image/x-icon', '.woff':'font/woff', '.woff2':'font/woff2', '.mp3':'audio/mpeg', '.wav':'audio/wav' };
function requireValid(ok) { if (!ok) throw Error('ITAB_2331_INPUT_REJECTED'); }
function webpDimensions(bytes) {
  if(bytes.length<30||bytes.toString('ascii',0,4)!=='RIFF'||bytes.readUInt32LE(4)!==bytes.length-8||bytes.toString('ascii',8,12)!=='WEBP')return null;
  const kind=bytes.toString('ascii',12,16);
  if(kind==='VP8X')return [1+bytes.readUIntLE(24,3),1+bytes.readUIntLE(27,3)];
  if(kind==='VP8L'&&bytes[20]===0x2f){const bits=bytes.readUInt32LE(21);return [(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];}
  if(kind==='VP8 '&&bytes[23]===0x9d&&bytes[24]===0x01&&bytes[25]===0x2a)return [bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff];
  return null;
}
async function list(root, prefix = '') {
  const result = [];
  for (const entry of await readdir(path.join(root, prefix), { withFileTypes:true })) {
    requireValid(!entry.isSymbolicLink());
    const name = prefix + entry.name;
    if (entry.isDirectory()) result.push(...await list(root, name + '/'));
    else { requireValid(entry.isFile()); result.push(name); }
  }
  return result;
}
export async function buildItab2331Assets({ directory, inventory, nativeAssets }) {
  inventory = verifyItab2331Inventory(inventory);
  const root = await realpath(directory);
  requireValid(inventory?.version === '2.3.31' && inventory.entry === 'newtab.html' && Array.isArray(inventory.files));
  requireValid(inventory.files.length > 0 && inventory.files.length <= 2048);
  const assets = new Map(); let total = 0;
  for (const item of inventory.files) {
    requireValid(typeof item.path === 'string' && !/[\\:%?#\x00-\x1f]/.test(item.path) && item.path.split('/').every(p => p && p !== '.' && p !== '..'));
    requireValid(!assets.has('/' + item.path) && /^[a-f0-9]{64}$/.test(item.sha256));
    const file = path.resolve(root, item.path);
    requireValid(file.startsWith(root + path.sep) && await realpath(file) === file);
    const stat = await lstat(file); requireValid(stat.isFile() && stat.size <= 8_000_000);
    const bytes = await readFile(file); total += bytes.length;
    requireValid(total <= 64_000_000 && bytes.length === item.bytes && hash(bytes) === item.sha256);
    assets.set('/' + item.path, bytes);
  }
  requireValid(JSON.stringify((await list(root)).sort()) === JSON.stringify(inventory.files.map(f => f.path).sort()));
  const manifest = JSON.parse(assets.get('/manifest.json')?.toString() || '{}');
  requireValid(manifest.version === '2.3.31' && manifest.chrome_url_overrides?.newtab === inventory.entry && assets.has('/newtab.html'));
  // Adapt in memory only after the complete original package is verified.
  for(const name of siteModulePaths)assets.set(name,adaptItabSiteModule(name,assets.get(name)));
  for(const name of settingsPanelPaths)assets.set(name,adaptItabSettingsPanel(name,assets.get(name)));
  assets.set(windowModulePath,adaptItabWindow(assets.get(windowModulePath)));
  assets.set(websitePanelModulePath,adaptItabWebsitePanel(assets.get(websitePanelModulePath)));
  assets.set(addIconPanelModulePath,adaptItabAddIconPanel(assets.get(addIconPanelModulePath)));
  assets.set(wallpaperPanelModulePath,adaptItabWallpaperPanel(assets.get(wallpaperPanelModulePath)));
  assets.set(wallpaperGuardModulePath,adaptItabWallpaperGuard(assets.get(wallpaperGuardModulePath)));
  assets.set(wallpaperGuardModulePath,adaptItabWebSearch(assets.get(wallpaperGuardModulePath)));
  assets.set(linkModulePath,adaptItabLinks(assets.get(linkModulePath)));
  assets.set(componentTransportModulePath,adaptItabComponentTransport(assets.get(componentTransportModulePath)));
  assets.set(componentBarModulePath,adaptItabComponentBar(assets.get(componentBarModulePath)));
  assets.set(componentContentModulePath,adaptItabComponentContent(assets.get(componentContentModulePath)));
  assets.set(sportContentModulePath,adaptItabSportContent(assets.get(sportContentModulePath)));
  assets.set(weatherStoreModulePath,adaptItabWeatherStore(assets.get(weatherStoreModulePath)));
  assets.set(componentSettingsModulePath,adaptItabComponentSettings(assets.get(componentSettingsModulePath)));
  assets.set(requestModulePath, adaptItabRequestModule(assets.get(requestModulePath)));
  assets.set(accountModulePath,adaptItabAccountModule(assets.get(accountModulePath)));
  assets.set(backupModulePath,adaptItabBackupModule(assets.get(backupModulePath)));
  assets.set(resetModulePath,adaptItabResetModule(assets.get(resetModulePath)));
  assets.set(resetConfigModulePath,adaptItabResetConfig(assets.get(resetConfigModulePath)));
  assets.set(unionModulePath,adaptItabUnionModule(assets.get(unionModulePath)));
  assets.set(syncModulePath,adaptItabSyncModule(assets.get(syncModulePath)));
  assets.set(statisticsModulePath,adaptItabStatisticsModule(assets.get(statisticsModulePath)));
  assets.set(groupsModulePath,adaptItabGroupsModule(assets.get(groupsModulePath)));
  assets.set(dragInputModulePath,adaptItabDragInput(assets.get(dragInputModulePath)));
  assets.set(gridWheelModulePath,adaptItabGridWheel(assets.get(gridWheelModulePath)));
  assets.set(saveModulePath,adaptItabSaveModule(assets.get(saveModulePath)));
  assets.set(notesSyncModulePath,adaptItabNotesSync(assets.get(notesSyncModulePath)));
  // These routes are translated by the local browser bridge, never sent to iTab.
  for(const [name,routes] of [[notesSyncModulePath,['notes/sync','notes/push']],['/chunks/user-B9Qd8TFe.js',['config','update']]]){
    let js=assets.get(name).toString();
    for(const route of routes){
      const old=`"/itab/${route}"`;
      requireValid(js.split(old).length===2);
      js=js.replace(old,`"/aitab/${route}"`);
    }
    assets.set(name,Buffer.from(js));
  }
  assets.set(notesStoreModulePath,adaptItabNotesStore(assets.get(notesStoreModulePath)));
  assets.set(notesContentModulePath,adaptItabNotesContent(assets.get(notesContentModulePath)));
  assets.set(todoContentModulePath,adaptItabTodoContent(assets.get(todoContentModulePath)));
  assets.set(todoStoreModulePath,adaptItabTodoStore(assets.get(todoStoreModulePath)));
  assets.set(identityModulePath,adaptItabIdentityModule(assets.get(identityModulePath)));
  assets.set(loginModulePath, adaptItabLoginModule(assets.get(loginModulePath)));
  assets.set(sponsorModulePath,adaptItabSponsor(assets.get(sponsorModulePath)));
  for(const name of ['sponsor-wechat.png','sponsor-alipay.png'])assets.set('/ddli.cn/'+name,await readFile(new URL('./browser/'+name,import.meta.url)));
  assets.set(homeContextMenuModulePath,adaptItabHomeContextMenu(assets.get(homeContextMenuModulePath)));
  assets.set(addIconShortcutModulePath,adaptItabAddIconShortcut(assets.get(addIconShortcutModulePath)));
  {
    const path='/chunks/homeIcon-B8DFh3jj.js',source=assets.get(path).toString();
    const before='m=(o,n,s,t)=>{s.splice(o,1)';
    requireValid(source.split(before).length===2);
    assets.set(path,Buffer.from('import {containsProtectedDesktopEntry as DDLI_containsProtected} from "/ddli.cn/desktop-entries.mjs";\n'+source.replace(before,'m=(o,n,s,t)=>{if(DDLI_containsProtected(n))return;s.splice(o,1)')));
  }
  for(const name of sidebarModulePaths)assets.set(name,adaptItabSidebarModule(name,assets.get(name)));
  assets.set(assetUploadModulePath,adaptItabAssetUpload());
  assets.set(customIconModulePath,adaptItabCustomIcon(assets.get(customIconModulePath)));
  assets.set(assetWebsiteModulePath,adaptItabAssetWebsite(assets.get(assetWebsiteModulePath)));
  assets.set(assetWallpaperModulePath,adaptItabAssetWallpaper(assets.get(assetWallpaperModulePath)));
  assets.set('/ddli.cn/native-asset-upload.mjs',await readFile(new URL('./browser/native-asset-upload.mjs',import.meta.url)));
  assets.set('/ddli.cn/platform-files.mjs',await readFile(new URL('./browser/platform-files.mjs',import.meta.url)));
  validateNativeApps(nativeApps);
  assets.set(desktopIconFile[0],await readFile(new URL(desktopIconFile[1],import.meta.url)));
  for(const name of nativeAppRegistryPaths)assets.set(name,adaptNativeAppRegistry(name,assets.get(name)));
  for(const name of restoredToolFrameChunkPaths)assets.set(name,adaptRestoredToolFrames(name,assets.get(name)));
  for(const name of retiredRegistryPaths)assets.set(name,adaptRetiredRegistry(name,assets.get(name)));
  assets.set(dialogHostPath,adaptItabDialogHost(assets.get(dialogHostPath)));
  assets.set('/chunks/app-BFeJIycl.js',adaptItabStandaloneGate(assets.get('/chunks/app-BFeJIycl.js')));
  assets.set(recordingBarPath,adaptItabStandaloneFlag(assets.get(recordingBarPath)));
  for(const name of restoredUtilityChunkPaths)assets.set(name,adaptRestoredUtilityChunk(name,assets.get(name)));
  assets.set('/chunks/main-Cgoff0cd.js',adaptItabDesktopPaging(adaptItabDesktopLaunchers(assets.get('/chunks/main-Cgoff0cd.js'))));
  const folderMenu='/chunks/IconFolderDialog-Clk3npvd.js';
  assets.set(folderMenu,adaptItabFolderMenu(assets.get(folderMenu)));
  for(const name of stockFeedbackChunkPaths)assets.set(name,adaptStockFeedbackChunk(name,assets.get(name)));
  assets.set(restoredMediaModulePath,adaptRestoredMedia(restoredMediaModulePath,assets.get(restoredMediaModulePath)));
  for(const [url,bytes] of await loadRestoredMediaFiles())assets.set(url,bytes);
  const coverRoot=new URL('../../../../artifacts/native-covers/',import.meta.url);
  const coverManifest=nativeAssets?.coverManifest??JSON.parse(await readFile(new URL('manifest.json',coverRoot),'utf8'));
  requireValid(coverManifest.provider==='openai-codex'&&coverManifest.model==='gpt-image-2-codex');
  requireValid(coverManifest.covers&&typeof coverManifest.covers==='object'&&!Array.isArray(coverManifest.covers)&&Object.keys(coverManifest.covers).length===nativeIconComponents.length);
  for(const component of nativeIconComponents){
    const entry=Object.hasOwn(coverManifest.covers,component)&&coverManifest.covers[component];
    requireValid(entry?.file===component+'.webp'&&entry.width===768&&entry.height===432&&typeof entry.sha256==='string'&&/^[a-f0-9]{64}$/.test(entry.sha256));
    const bytes=nativeAssets?.covers.get(entry.file)??await readFile(new URL(entry.file,coverRoot));
    const dimensions=webpDimensions(bytes);
    requireValid(hash(bytes)===entry.sha256&&dimensions?.[0]===768&&dimensions[1]===432);
    assets.set(appCoverUrl(component),bytes);
  }
  const iconRoot=new URL('../../../../artifacts/native-icons/',import.meta.url);
  const iconManifest=nativeAssets?.iconManifest??JSON.parse(await readFile(new URL('manifest.json',iconRoot),'utf8'));
  requireValid(iconManifest.provider==='openai-codex'&&iconManifest.model==='gpt-image-2-codex');
  for(const component of nativeIconComponents){
    const entry=iconManifest.icons?.[component];
    requireValid(entry?.file===component+'/'+component.toLowerCase()+'.png'&&entry.webp===component+'/tmp/work/'+component+'.webp'&&entry.width===1024&&entry.height===1024);
    for(const [file,digest,ext] of [[entry.file,entry.sha256,'png'],[entry.webp,entry.webpSha256,'webp']]){
      requireValid(/^[a-f0-9]{64}$/.test(digest));
      const bytes=nativeAssets?.icons.get(file)??await readFile(new URL(file,iconRoot));
      requireValid(hash(bytes)===digest);
      assets.set('/ddli.cn/app-icons/'+component+'.'+ext,bytes);
    }
  }
  assets.set('/ddli.cn/desktop-icon-map.mjs',Buffer.from('export const nativeIconDefaults='+JSON.stringify(nativeIconDefaults)+';export const nativeIconReplacements='+JSON.stringify(nativeIconReplacements)+';'));
  assets.set('/ddli.cn/memora-license.txt',await readFile(new URL('../../../apps/memora/LICENSE',import.meta.url)));
  assets.set(restoredToolFrameModulePath,await readFile(new URL('./browser/restored-tool-frame.mjs',import.meta.url)));
  assets.set('/ddli.cn/zip-storage.mjs',await readFile(new URL('./browser/zip-storage.mjs',import.meta.url)));
  assets.set('/ddli.cn/restored-utility-speed.mjs',await readFile(new URL('./browser/restored-utility-speed.mjs',import.meta.url)));
  for(const app of nativeApps){
    for(const [url,file] of nativeAppFiles(app)){
      const bytes=await readFile(new URL(file,import.meta.url));
      // Reader pages are served one level deeper than the source tree.
      assets.set(url,url==='/ddli.cn/apps/reader/reader-api.mjs'
        ?Buffer.from(bytes.toString().replace("'../identity-api.mjs'","'/ddli.cn/identity-api.mjs'")):bytes);
    }
    if(app.vendor){
      const vendor=JSON.parse(await readFile(new URL('../vendor/'+app.vendor+'/provenance.json',import.meta.url),'utf8'));
      for(const entry of vendor.files){
        requireValid(/^[A-Za-z0-9._-]+$/.test(entry.file));
        const bytes=await readFile(new URL('../vendor/'+app.vendor+'/'+entry.file,import.meta.url));
        requireValid(bytes.length===entry.bytes&&hash(bytes)===entry.sha256);
        assets.set(nativeAppVendorUrl(app,entry.file),bytes);
      }
    }
    for(const [from,to] of Object.entries(app.legacyUrls??{})){requireValid(assets.has(to)&&!assets.has(from));assets.set(from,assets.get(to));}
  }
  assets.set('/ddli.cn/api-client.mjs', await readFile(new URL('./browser/api-client.mjs', import.meta.url)));
  assets.set('/ddli.cn/creator-return.mjs', await readFile(new URL('./browser/creator-return.mjs', import.meta.url)));
  for (const name of ['session-client.mjs','identity-api.mjs','native-bridge.mjs','cloud-sync.mjs','sync-local.mjs','web-compat.js','personal-cache.mjs','startup.mjs','registration.mjs','identity-guard.mjs','save-scheduler.mjs','desktop-reset.mjs','history-controller.mjs','history-ui.mjs','account-profile.mjs','login-selection.mjs','app-login-gate.mjs','app-login-logic.mjs']) assets.set('/ddli.cn/' + name, await readFile(new URL('./browser/' + name, import.meta.url)));
  assets.set('/ddli.cn/layout-sync.mjs',await readFile(new URL('./browser/layout-sync.mjs',import.meta.url)));
  assets.set('/ddli.cn/product-feedback.mjs',await readFile(new URL('./browser/product-feedback.mjs',import.meta.url)));
  assets.set('/ddli.cn/feedback-icon.svg',await readFile(new URL('./browser/feedback-icon.svg',import.meta.url)));
  assets.set('/ddli.cn/product-version.mjs',await readFile(new URL('./product-version.mjs',import.meta.url)));
  assets.set('/ddli.cn/window-viewport.mjs',await readFile(new URL('./browser/window-viewport.mjs',import.meta.url)));
  assets.set('/ddli.cn/app-center-login.mjs',await readFile(new URL('./browser/app-center-login.mjs',import.meta.url)));
  for(let row=1;row<=3;row++)for(let tile=1;tile<=5;tile++){
    const file=`itab-home-widgets/icon-${row}-${tile}.webp`;
    assets.set('/ddli.cn/aitab-home-widgets/'+file.split('/')[1],await readFile(new URL('../vendor/'+file,import.meta.url)));
  }
  assets.set('/ddli.cn/sync-snapshot-change.mjs',await readFile(new URL('./browser/sync-snapshot-change.mjs',import.meta.url)));
  assets.set('/ddli.cn/native-preferences.mjs',await readFile(new URL('./browser/native-preferences.mjs',import.meta.url)));
  for(const name of ['desktop-navigation.mjs','desktop-paging.mjs','desktop-pagination.mjs','desktop-notices.mjs'])assets.set('/ddli.cn/'+name,await readFile(new URL('./browser/'+name,import.meta.url)));
  assets.set('/ddli.cn/retired-components.mjs',await readFile(new URL('./retired-components.mjs',import.meta.url)));
  assets.set('/ddli.cn/desktop-entries.mjs',await readFile(new URL('./desktop-entries.mjs',import.meta.url)));
  for(const name of ['desktop-sidebar.css','desktop-notices.css','app-visual.css'])assets.set('/ddli.cn/'+name,await readFile(new URL('./browser/'+name,import.meta.url)));
  for(const [url,bytes] of await projectBrandAssets())assets.set(url,bytes);
  applyProjectLabels(assets);
  // Normalize upstream storage keys, Vue injection keys, events and channels before delivery.
  for(const [url,bytes] of assets)if(!url.startsWith('/ddli.cn/')&&/\.(?:m?js|css|html)$/.test(url)){
    const text=bytes.toString(),next=text.replace(/\bitab(?=-visitorid\b|-city\b|-tomato\b|-wallpaper\b|-overlay\b|-key-btn\b|OverlayCanShow\b|OverlayVisible\b)/g,'aitab')
      .replaceAll('__itab_overlay_injected__','__aitab_overlay_injected__');
    if(next!==text)assets.set(url,Buffer.from(next));
  }
  for(const [url,bytes] of assets)if(/\.(?:m?js)$/.test(url)&&url!=='/ddli.cn/desktop-icon-map.mjs'){
    let text=bytes.toString().replaceAll('https://files.itab.link/blog/avatar/default-avatar.png','/ddli.cn/brand/aitab-192.png');
    if(url.startsWith('/chunks/'))text=text.replace(/(?<![A-Za-z0-9+.-])itab:\/\//g,'aitab://').replace(/(["'`])\/itab\/(?!temp\/web-icon(?:[/"'`]|$))/g,'$1/aitab/');
    if(url==='/chunks/staleAssetReload-C9PvwRHb.js')text=text.replaceAll('__itab_stale_asset_reloaded__','__aitab_stale_asset_reloaded__');
    for(const [original,replacement] of Object.entries(nativeIconReplacements))text=text.replaceAll(original,replacement);
    if(text!==bytes.toString())assets.set(url,Buffer.from(text));
  }
  // Keep the verified upstream documents, but allow browser and pinch zoom.
  const restrictedViewport='<meta name="viewport" content="width=device-width,minimum-scale=1.0,maximum-scale=1.0,user-scalable=no">';
  for(const [name,bytes] of assets)if(name.endsWith('.html')){
    const html=bytes.toString();
    if(['/newtab.html','/index.html','/app.html','/share.html'].includes(name))requireValid(html.split(restrictedViewport).length===2);
    if(html.includes(restrictedViewport))assets.set(name,Buffer.from(html.replaceAll(restrictedViewport,'<meta name="viewport" content="width=device-width,initial-scale=1.0">')));
  }
  for (const name of ['/newtab.html','/index.html','/app.html']) {
    if (!assets.has(name)) continue;
    const framePolicy=["frame-src 'self'",...frameSources()].join(' ');
    const modules=[];
    let html=assets.get(name).toString().replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/g,(_,src)=>{requireValid(src.startsWith('/chunks/')&&assets.has(src));modules.push(src);return '';});
    html=html.replace('<title>新标签页</title>','<title>AiTab 新标签页</title>');
    html=html.replace('<link rel="apple-touch-icon" href="logo/logo.svg">','<link rel="apple-touch-icon" href="/ddli.cn/brand/aitab-180.png">')
      .replace('<link rel="mask-icon" href="logo/logo.svg" color="#00aba9">','<link rel="mask-icon" href="/favicon-mask.svg" color="#5B7CFA">');
    requireValid(modules.length>0);
    const entry='/ddli.cn/start'+name.replace('.html','.mjs');
    const startup=modules.at(-1);
    // The entry module's ESM imports load its own dependencies. The upstream HTML also
    // listed them as scripts; replaying that list serially delayed the first render.
    assets.set(entry,Buffer.from(`import {prepare} from "/ddli.cn/startup.mjs";
import {installWindowViewport} from "/ddli.cn/window-viewport.mjs";
installWindowViewport();
try{const user=await prepare();await import(${JSON.stringify(startup)});
if(new URL(location.href).searchParams.get('login')==='creator'){
 if(user){const {resumeCreatorLogin}=await import('/ddli.cn/creator-return.mjs');resumeCreatorLogin(location,sessionStorage);}
 else {const {default:open}=await import('/chunks/create_login-dQijezXJ.js');open('login');}
}
if(sessionStorage.getItem('ddli-open-app-after-login')){const {resumeAppAfterLogin}=await import("/ddli.cn/app-login-gate.mjs");await resumeAppAfterLogin(user);}
if(new URL(location.href).searchParams.has('appCenterDetail')){const {restoreAppCenterLogin}=await import("/ddli.cn/app-center-login.mjs");await restoreAppCenterLogin();}
}catch(error){console.error(error);document.body.textContent="页面加载未完成，请刷新重试。";}`));
    requireValid(html.split('<head>').length===2);
    html=html.replace('<head>',`<head><meta http-equiv="Content-Security-Policy" content="${framePolicy}"><link rel="modulepreload" href="${startup}"><script src="/ddli.cn/web-compat.js"></script><link rel="stylesheet" href="/ddli.cn/desktop-sidebar.css"><script type="module" src="${entry}"></script>`);
    html=html.replace('</head>','<link rel="stylesheet" href="/assets/create_login-BZuh3O-3.css"><link rel="stylesheet" href="/assets/d-tabs-x-Bm-clECi.css"><link rel="stylesheet" href="/assets/d-button-CwmpYApa.css"><link rel="stylesheet" href="/ddli.cn/app-visual.css"><link rel="stylesheet" href="/ddli.cn/desktop-notices.css"></head>');
    assets.set(name,Buffer.from(html));
  }
  return assets;
}
export function isItab2331PublicAsset(name) {
  return !(/^\/(?:_metadata|_locales|dtab|api|admin)(?:\/|$)/.test(name) || ['/manifest.json','/background.js','/CNAME','/privacy.html'].includes(name));
}
export async function loadItab2331({ directory, inventory, origin, icons = null }) {
  requireValid(new URL(origin).origin === origin);
  const assets = await buildItab2331Assets({directory,inventory});
  return createItab2331AssetHandler(icons ? icons.rewriteAssets(assets) : assets,origin);
}
export function createItab2331AssetHandler(assets,origin) {
  requireValid(new URL(origin).origin === origin);
  return request => {
    const url = new URL(request.url);
    const headers = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer' };
    if (url.origin !== origin) return new Response(null, {status:403, headers});
    if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status:405, headers:{...headers,Allow:'GET, HEAD'}});
    const name = url.pathname === '/' ? '/newtab.html' : url.pathname;
    // Extension metadata and implementation scripts are not public web routes.
    if (!isItab2331PublicAsset(name)) return new Response(null, {status:404, headers});
    const bytes = assets.get(name);
    if (!bytes) return new Response(null, {status:404, headers});
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(bytes), { headers:{...headers,'Content-Type':types[path.extname(name)] || 'application/octet-stream'} });
  };
}









