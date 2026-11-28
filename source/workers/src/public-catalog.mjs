import snapshot from '../../../artifacts/workers/public-catalog.json' with {type:'json'};
import {
 publicWebsites,publicWidgets,publicRandomWidgets,publicWallpaperCategories,publicRandomWallpaper,publicWallpapers,
} from './public-catalog-shared.mjs';

export function createPublicCatalog(data=snapshot){
 const websites=data.websites||[],wallpapers=data.wallpapers||[],widgets=data.widgets||[];
 return {
  paths:new Set(['/website/list','/widget/list','/widget/random','/wallpaper/list','/wallpaper/random','/wallpaper/main-category','/wallpaper/category']),
  get(path,params=new URLSearchParams()){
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
