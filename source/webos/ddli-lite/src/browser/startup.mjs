import {identityGuard,watchIdentity} from './identity-guard.mjs';
import {startLayout} from './layout-sync.mjs';
import {waitForLoginTransition} from './login-selection.mjs';
// Run before any native store initializes: never display a former account's cache.
export const ownerKey='ddli2331-cache-owner';
const sessionHeaders={Accept:'application/json'};

export async function prepareNativeSession({fetchImpl=fetch,storage=localStorage,clearCache}){
 let response,body;
 try{
  response=await fetchImpl('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:sessionHeaders});
  if(response.status!==401)body=await response.json();
 }catch{throw Error('无法确认登录状态，请刷新重试');}
 if(response.status!==401&&!response.ok)throw Error('无法确认登录状态，请刷新重试');
 const raw=response.status===401?null:body?.data?.user;
 if(response.status!==401&&(!raw||typeof raw.id!=='string'||!raw.id||typeof body?.data?.csrfToken!=='string'||!body.data.csrfToken))throw Error('登录状态响应不完整');
 const user=raw?{...raw,userId:raw.id}:null;
 const owner=storage.getItem(ownerKey),next=user?.userId||null;
 // A new platform account never inherits a previous local cache, and a guest
 // never sees a signed-in account's cache. Old server-side data is untouched.
 if(owner!==next||(!next&&storage.getItem('token')))await clearCache();
 if(next){
  storage.setItem(ownerKey,next);storage.setItem('token',JSON.stringify('aitab-session'));
 }else{
  storage.removeItem(ownerKey);storage.removeItem('token');
 }
 return user;
}
export async function prepare(){
 // Legacy native stores use the same unversioned keys and IndexedDB names.
 // Never initialize or clear them in an existing browser storage partition.
 if(localStorage.getItem('aitab-storage-generation')!=='s4b'){
  const databases=await indexedDB.databases();
  if(localStorage.length||databases.length){
   const owner=localStorage.getItem(ownerKey);
   if(!owner||localStorage.getItem('token')!==JSON.stringify('aitab-session'))throw Error('此浏览器保留有旧站数据，请使用新的浏览器个人资料打开桌面');
   const response=await fetch('/api/v1/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:sessionHeaders});
   if(!response.ok||(await response.json()).data?.user?.id!==owner)throw Error('无法确认本地数据所属账号，请使用新的浏览器个人资料打开桌面');
  }
  localStorage.setItem('aitab-storage-generation','s4b');
 }
 await waitForLoginTransition();
 prepareSiteSettings();
 const {default:database}=await import('/chunks/indexdb-WNwWzq2q.js');
 const user=await prepareNativeSession({clearCache:async()=>{
  const [{appStoreNotes:notesTable},{clearPersonalCache}]=await Promise.all([import('/chunks/indexdbAppStore-DQsLbYMY.js'),import('./personal-cache.mjs')]);
  return clearPersonalCache({storage:localStorage,database,notesTable});
 }});
 identityGuard.bind(user);watchIdentity();
 if(!user)await seedGuestTemplate({storage:localStorage});
 else if(!await startLayout(user.userId)){
  const response=await fetch('/ddli.cn/default-layout.json',{credentials:'omit',redirect:'error'});
  if(!response.ok)throw Error('默认桌面加载失败');
  const layout=await response.json();
  if(localStorage.getItem(ownerKey)!==user.userId)throw Error('账号已切换，请刷新页面');
  for(const key of ['baseConfig','navConfig','unionConfig'])localStorage.setItem(key,JSON.stringify(layout[key]??[]));
 }
 const [{retireMiniGamesNav},{removeRetiredNav,removedComponents},{ensureDesktopEntries}]=await Promise.all([
  import('/ddli.cn/app-center-games-cutover.mjs'),import('/ddli.cn/retired-components.mjs'),import('/ddli.cn/desktop-entries.mjs')]);
 migrateStoredComponents(localStorage,{retireMiniGamesNav,removeRetiredNav,removedComponents,ensureDesktopEntries});
 upgradeBuiltInWallpaper(localStorage);
 localizeStoredAssets(localStorage);
 await localizeStoredPicture(database);
 return user;
}
// Saved desktops outlive a build, so their icon URLs keep the old CDN host. Point
// every stored copy at this site once; the gateway answers whatever the mirror lacks.
function convertDesktopCache(value){
 if(!/(?:\/__ddli\/|\/itab-assets\/|\/itab-home-widgets\/|["']itab:\/\/|"itabWallOrigin")/.test(value))return value;
 const assets=new Set(['src','imgSrc','icon','iconUrl','icon_url','cover','coverImage','cover_image','raw','thumb','thumbnail','wallpaper','backgroundImage','preview','media','screenshots']);
 function convert(node,key){
  if(typeof node==='string'){
   if(['url','href','link'].includes(key))return node.replace(/^itab:\/\//,'aitab://');
   return assets.has(key)?node.replace(/^\/__ddli\//,'/ddli.cn/').replace(/^\/ddli\.cn\/itab-home-widgets\//,'/ddli.cn/aitab-home-widgets/').replace(/^\/itab-assets\//,'/aitab-assets/'):node;
  }
  if(Array.isArray(node))return node.map(item=>convert(item,key));
  if(node&&typeof node==='object'){
   if(Object.hasOwn(node,'itabWallOrigin')){
    if(!Object.hasOwn(node,'aitabWallOrigin'))node.aitabWallOrigin=node.itabWallOrigin;
    delete node.itabWallOrigin;
   }
   for(const field of Object.keys(node))node[field]=convert(node[field],field);
  }
  return node;
 }
 try{return JSON.stringify(convert(JSON.parse(value),''));}catch{return value;}
}
export function localizeStoredAssets(storage){
 const hosts=['https://files.itab.link/','http://files.itab.link/'],local='/aitab-assets/live/';
 const bing=/https?:\/\/cn\.bing\.com\/(?:\/?)th([?#])/g;
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i),value=storage.getItem(key);
  if(typeof value!=='string')continue;
  const files=value.includes('files.itab.link/'),picture=value.includes('cn.bing.com/');
  let next=['navConfig','baseConfig','unionConfig'].includes(key)?convertDesktopCache(value):value;
  if(!files&&!picture&&next===value)continue;
  if(picture)next=next.replace(bing,(whole,sep)=>'/bing-assets/th'+sep);
  for(const host of hosts)next=next.split(host).join(local);
  if(next!==value)storage.setItem(key,next);
 }
}
// The daily picture is cached in IndexedDB and reused until its date changes, so
// the stored copy also needs the same-origin address before the widget reads it.
export async function localizeStoredPicture(database){
 let row;
 try{row=await database.get('todayBing');}catch{return false;}
 if(!row||typeof row!=='object')return false;
 let changed=false;
 for(const key of ['thumb','fullSrc','raw']){
  const value=row[key];
  if(typeof value!=='string'||!value.includes('cn.bing.com/'))continue;
  const next=value.replace(/https?:\/\/cn\.bing\.com\/(?:\/?)th([?#])/g,(whole,sep)=>'/bing-assets/th'+sep);
  if(next!==value){row[key]=next;changed=true;}
 }
 if(changed)await database.set('todayBing',row);
 return changed;
}
export function migrateStoredComponents(storage,{retireMiniGamesNav,removeRetiredNav,removedComponents,ensureDesktopEntries=value=>value}){
 const savedNav=storage.getItem('navConfig');
 if(savedNav){const previous=JSON.parse(savedNav),next=ensureDesktopEntries(removeRetiredNav(retireMiniGamesNav(previous)));if(next!==previous)storage.setItem('navConfig',JSON.stringify(next));}
 storage.removeItem('app-games');
 for(const id of removedComponents)storage.removeItem(`app-${id}`);
}
// The bundled wallpaper changed; stored desktops still point at the retired
// promotional photo. Only that address is upgraded, so a picked wallpaper stays.
export const builtInWallpaper=Object.freeze({
 src:'https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_2560,h_1440/quality,Q_94/format,webp',
 thumb:'https://files.itab.link/wallpaper/wallspic/166228.jpg?x-oss-process=image/resize,limit_1,w_307,h_172/quality,Q_93/format,webp'
});
const retiredWallpaper=['itab/defaultWallpaper/defaultWallpaper.webp','8eb9e5e11675ad415ac7092262207ea6.webp','d3a188110d57718e959db9c1c8287466.webp'];
export function upgradeBuiltInWallpaper(storage){
 let config;
 try{config=JSON.parse(storage.getItem('baseConfig')||'null');}catch{return false;}
 const wallpaper=config?.wallpaper,src=wallpaper?.src;
 if(!wallpaper||typeof src!=='string'||!retiredWallpaper.some(token=>src.includes(token)))return false;
 config.wallpaper={...wallpaper,...builtInWallpaper};
 storage.setItem('baseConfig',JSON.stringify(config));
 return true;
}
export async function seedGuestTemplate({fetchImpl=fetch,storage}){
 // Retain guest edits; only initialize a fresh or identity-cleared desktop.
 if(storage.getItem('navConfig'))return false;
 const response=await fetchImpl('/ddli.cn/default-layout.json',{credentials:'same-origin',cache:'no-store',redirect:'error'});
 const value=await response.json();
if(!response.ok||!Array.isArray(value?.navConfig)||!value.baseConfig||typeof value.baseConfig!=='object')throw Error('默认桌面加载失败');
 storage.setItem('baseConfig',JSON.stringify(value.baseConfig));
 storage.setItem('navConfig',JSON.stringify(value.navConfig));
 storage.setItem('unionConfig',JSON.stringify(value.unionConfig||[]));
 return true;
}

// Public metadata only: no personal data request, no cache of an old endpoint.
export function prepareSiteSettings({document=globalThis.document,scope=globalThis}={}){
 let basics={name:'AiTab',icon:'',description:'AiTab 个性化新标签页',helpUrl:'',contactUrl:''};
 if(document.querySelector('meta[name="aitab-brand"]')?.getAttribute?.('content')==='dtab'){
  basics={...basics,name:'DTab',description:'DTab 个性化新标签页',title:'DTab 新标签页'};
 }
 const title=basics.title||(basics.name==='AiTab'?'AiTab 新标签页':basics.name);
 scope.__DDLI_SITE_BASICS__=Object.freeze({...basics,title});
 document.title=title;
 document.querySelector('meta[name="description"]')?.setAttribute('content',basics.description);
 document.querySelector('link[rel="icon"]')?.setAttribute('href',basics.icon||'/ddli.cn/brand/aitab.svg');
 document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href',basics.icon||'/ddli.cn/brand/aitab-180.png');
 return basics;
}
