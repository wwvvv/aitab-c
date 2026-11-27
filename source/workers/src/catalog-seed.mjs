import {createHash} from 'node:crypto';
import {parseWebsite} from '../../webos/ddli-lite/src/website-contract.mjs';
import {parseWallpaper,wallpaperCategories} from '../../webos/ddli-lite/src/wallpaper-contract.mjs';
import {isItabDestination,unavailableWidget} from './catalog-policy.mjs';

function prepareWebsites(snapshot){
 if(!snapshot)return [];
 if(!Array.isArray(snapshot.websites))throw Error('INVALID_WEBSITE_SNAPSHOT');
 const rows=[],ids=new Set(),clean=value=>String(value??'').replace(/\s+/g,' ').trim();
 for(const item of snapshot.websites){
  const raw=item.original;let url=String(raw.url).trim();
  if(/^www\./i.test(url))url='https://'+url;
  if(!/^https?:\/\//i.test(url)||isItabDestination(url))continue;
  const name=clean(raw.name)||new URL(url).hostname,icon=String(raw.imgSrc||raw.src||'').trim();
  const popular=item.memberships.find(m=>m.category==='');
  if(!popular)throw Error('INVALID_WEBSITE_SNAPSHOT');
  const value=parseWebsite({name,url,icon:icon.startsWith('//')?'https:'+icon:icon,categories:item.memberships.filter(m=>m.category).map(m=>m.category),description:clean(raw.description),sortOrder:popular.rank,published:true});
  const background_color=raw.backgroundColor||'';
  if(!/^(?:|#[0-9a-f]{3,8})$/i.test(background_color))throw Error('INVALID_WEBSITE_SNAPSHOT');
  const hash=createHash('sha256').update('ddli-original-website:'+item.originalId).digest('hex'),id=hash.slice(0,8)+'-'+hash.slice(8,12)+'-5'+hash.slice(13,16)+'-a'+hash.slice(17,20)+'-'+hash.slice(20,32);
  if(ids.has(id))throw Error('INVALID_WEBSITE_SNAPSHOT');ids.add(id);
  rows.push({id,name:value.name,url:value.url,icon:value.icon,category:value.category,categories:value.categories,description:value.description,sort_order:value.sortOrder,published:true,background_color});
 }
 return rows;
}
function prepareWallpapers(snapshot){
 if(!snapshot)return [];
 if(!Array.isArray(snapshot.items)||JSON.stringify(snapshot.categories)!==JSON.stringify(wallpaperCategories))throw Error('INVALID_WALLPAPER_SNAPSHOT');
 const ids=new Set();
 return snapshot.items.map(item=>{
  const id=item.original?._id;
  if(!/^[a-f0-9]{24}$/.test(id||'')||ids.has(id))throw Error('INVALID_WALLPAPER_SNAPSHOT');
  ids.add(id);
  const v=parseWallpaper({name:item.original.name||'',raw:item.original.raw,thumb:item.original.thumb,categories:item.categories,published:true});
  return {id,name:v.name,raw:v.raw,thumb:v.thumb,categories:v.categories,published:true,latest_rank:item.latestRank,hot_rank:item.hotRank,first_published_at:null};
 });
}

// Explicit build/bootstrap operation. Never called by a request handler.
export function catalogSeedRows(initialDesktop,snapshot,publicSnapshots={}){
 if(!Array.isArray(snapshot?.items)||!snapshot.items.length)throw Error('NATIVE_WIDGET_SNAPSHOT_REQUIRED');
 const widgets=snapshot.items.filter(({original})=>!unavailableWidget(original)).map(({original,categories,originalRank})=>{
  if(!/^[a-f0-9]{24}$/.test(original?._id||'')||!Array.isArray(categories)||!Number.isInteger(originalRank))throw Error('INVALID_NATIVE_WIDGET_SNAPSHOT');
  return {id:original._id,original,name:original.name,description:original.description||'',icon:original.src||'',categories,sort_order:originalRank,published:true,recommended:true,review_note:'',requires_login:false,tier:'free'};
 });
 const extras=[
  {component:'reader',name:'阅读',description:'导入 EPUB / TXT，章节阅读与进度同步。',size:'2x2'},
  {component:'appcenter',name:'App Center',description:'浏览应用，添加到桌面后点击图标运行',size:'2x2'},
  {component:'gallery',name:'无限相册',description:'珍藏照片，整理相簿与收藏。',size:'2x2'}
 ];
 const fixed={reader:'00000000000000000000dd11',appcenter:'00000000000000000000dd12',gallery:'00000000000000000000dd16'};
 for(const [index,entry] of extras.entries()){const id=fixed[entry.component],original={_id:id,type:'component',insetType:'',src:entry.component==='gallery'?'/ddli.cn/app-icons/gallery.png':'',backgroundColor:'',config:{},...entry};widgets.push({id,original,name:entry.name,description:entry.description,icon:original.src,categories:entry.component==='gallery'?['design','tool']:['efficiency','tool'],sort_order:index,published:true,recommended:true,review_note:'',requires_login:entry.component==='gallery',tier:'free'});}
 const apps=[];
 return {websites:prepareWebsites(publicSnapshots.websites),wallpapers:prepareWallpapers(publicSnapshots.wallpapers),widgets,apps};
}
export function catalogSeedStatements(db,initialDesktop,snapshot,publicSnapshots={}){
 const {websites,wallpapers,widgets,apps}=catalogSeedRows(initialDesktop,snapshot,publicSnapshots);
 const publicStatements=[
  ...websites.map(r=>db.prepare('INSERT OR IGNORE INTO public_websites(id,name,url,icon,category,categories,description,sort_order,published,background_color) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(r.id,r.name,r.url,r.icon,r.category,JSON.stringify(r.categories),r.description,r.sort_order,1,r.background_color)),
  ...wallpapers.map(r=>db.prepare('INSERT OR IGNORE INTO public_wallpapers(id,name,raw,thumb,categories,published,latest_rank,hot_rank,first_published_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(r.id,r.name,r.raw,r.thumb,JSON.stringify(r.categories),1,r.latest_rank,r.hot_rank,r.first_published_at))
 ];
 return [ ...publicStatements, ...widgets.map(r=>db.prepare('INSERT OR IGNORE INTO public_widgets(id,original,name,description,icon,categories,sort_order,published,recommended,review_note,requires_login,tier) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(r.id,JSON.stringify(r.original),r.name,r.description,r.icon,JSON.stringify(r.categories),r.sort_order,+r.published,+r.recommended,r.review_note,+r.requires_login,r.tier)), ...apps.map(r=>db.prepare('INSERT OR IGNORE INTO app_center_apps(id,name,description,url,allow_iframe,show_cursor,featured,tags,icon_url,cover_image,media,is_live,source,published,sort_order,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(r.id,r.name,r.description,r.url,+!!r.allow_iframe,+!!r.show_cursor,+!!r.featured,JSON.stringify(r.tags||[]),r.icon_url||'',r.cover_image||'',JSON.stringify(r.media||[]),+!!r.is_live,r.source,0,r.sort_order,r.created_at,r.updated_at)) ];
}
export async function seedCatalog(db,initialDesktop,snapshot,publicSnapshots={}){const statements=catalogSeedStatements(db,initialDesktop,snapshot,publicSnapshots);for(let i=0;i<statements.length;i+=100)await db.batch(statements.slice(i,i+100));}
