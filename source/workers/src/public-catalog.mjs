import {
 publicWebsites,publicWidgets,publicRandomWidgets,publicWallpaperCategories,publicRandomWallpaper,publicWallpapers,
} from './public-catalog-shared.mjs';

export function createPublicCatalog(env,data=null){
 let snapshotValue=data;
 async function snapshot(){
  if(snapshotValue)return snapshotValue;
  const response=await env.ASSETS.fetch(new Request('https://assets.invalid/__worker/public-catalog.json'));
  if(!response.ok)throw Error('PUBLIC_CATALOG_UNAVAILABLE');
  snapshotValue=await response.json();
  return snapshotValue;
 }
 return {
  paths:new Set(['/website/list','/widget/list','/widget/random','/wallpaper/list','/wallpaper/random','/wallpaper/main-category','/wallpaper/category']),
  async get(path,params=new URLSearchParams()){
   const data=await snapshot(),websites=data.websites||[],wallpapers=data.wallpapers||[],widgets=data.widgets||[];
   if(path==='/website/list')return publicWebsites(websites,params);
   if(path==='/widget/list')return publicWidgets(widgets,params);
   if(path==='/widget/random')return publicRandomWidgets(widgets);
   if(path==='/wallpaper/main-category'||path==='/wallpaper/category')return publicWallpaperCategories();
   if(path==='/wallpaper/random')return publicRandomWallpaper(wallpapers);
   if(path==='/wallpaper/list')return publicWallpapers(wallpapers,params);
   return null;
  }
 };
}
