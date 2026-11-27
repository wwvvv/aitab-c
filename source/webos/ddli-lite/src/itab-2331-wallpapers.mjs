import {createHash} from 'node:crypto';
export const wallpaperPanelModulePath='/chunks/index-CEPrUn3D.js';
export function adaptItabWallpaperPanel(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='1d4cbf20676b420944e8bf25ab4cab5fde09ae9b590a02027a40edea3d8ab057')throw Error('ITAB_WALLPAPER_PANEL_CHANGED');
 let source=bytes.toString();
 const replacements=[
  ['const e=await t.getItem(lo),a=Array.isArray(null==e?void 0:e.data)?e.data:[];','const e=null,a=[];'],
  ['a.length&&(s.value=a,t.set(lo,a,432e6))','a.length&&(s.value=a)'],
  ['url:"wallpaper/list",params:D(l),cache:"random"!=D(l).sortKey','url:"wallpaper/list",params:D(l),cache:!1'],
  ['r=z([{label:"热门",id:""},{label:"极简主义",id:"id:2278"},{label:"日漫",id:"id:1"},{label:"Cosplay",id:"id:12757"},{label:"图案",id:"id:869"},{label:"风景",id:"id:711"},{label:"自然",id:"id:37"},{label:"4K",id:"id:65348"}]),l=z(0),i=T({sr:ve(),page:1,size:24,q:""});return async function(){let o="wallhavenCategory";const a=await t.getItem(o);a.data&&(r.value=a.data);a.isExp&&e().then(e=>{let a=e.data||[];a.length&&(r.value=a,t.set(o,a,1728e5))})}(),','r=z(["pc","bd","fj","lai","miku","mikump","moe","moemp","mp","tx","xhl","ys","ysmp"].map(id=>({label:id,id}))),l=z(0),i=T({category:"pc",page:1,size:24});return '],
  ['e.id&&(i.q=e.id),l.value=o,a.value.reload(!0)','i.category=e.id,l.value=o,a.value.reload(!0)'],
  ['url:"wallpaper/wallhaven",params:D(i)','url:"/wallpaper/alcy",params:D(i),cache:!1'],
  ['{name:"官方壁纸",source:"wallspic"},{name:"deepin",source:"deepin"}','{name:"官方壁纸",source:"wallspic"},{name:"栗次元",source:"wallhaven",icon:"photo"},{name:"deepin",source:"deepin"}'],
  ['function r(e){var r;o.value=[{name:"纯色",source:"color",type:"3",icon:"circle"}','function r(e){var r;let found=!1;e=(Array.isArray(e)?e:[]).flatMap(item=>{if(String(item?.source).toLowerCase()!=="wallhaven")return[item];if(found)return[];found=!0;return[{...item,name:"栗次元",source:"wallhaven"}]});found||e.push({name:"栗次元",source:"wallhaven",icon:"photo"});o.value=[{name:"纯色",source:"color",type:"3",icon:"circle"}'],
 ];
 // Keep the native components and personal caches; replace only the provider seams.
 for(const [before,after]of replacements){if(source.split(before).length!==2)throw Error('ITAB_WALLPAPER_PANEL_SEAM_CHANGED');source=source.replace(before,after);}
 return Buffer.from(source);
}
