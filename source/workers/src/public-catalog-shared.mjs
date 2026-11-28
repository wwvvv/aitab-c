import {createHash} from 'node:crypto';
import {parseWebsiteQuery} from '../../webos/ddli-lite/src/website-contract.mjs';
import {parseWallpaperQuery,wallpaperCategories} from '../../webos/ddli-lite/src/wallpaper-contract.mjs';
import {parseWidgetQuery} from '../../webos/ddli-lite/src/widget-contract.mjs';
import {isItabDestination,unavailableWidget} from './catalog-policy.mjs';
import {widgetDescription,widgetCover} from '../../webos/ddli-lite/src/widgets.mjs';
import {nativeIconUrl} from '../../webos/ddli-lite/src/app-icons.mjs';

const search=(q,...values)=>!q||values.some(value=>String(value??'').toLowerCase().includes(q.toLowerCase()));
const page=(rows,current,size)=>({code:200,data:rows.slice((current-1)*size,current*size),count:rows.length,page:current,size,pages:Math.ceil(rows.length/size)});
const usable=row=>row.published&&!unavailableWidget(row.original);
const widget=row=>({...row.original,_id:row.id,name:row.name,description:widgetDescription(row.original?.component,row.description),src:nativeIconUrl(row.original?.component,row.icon),cover_image:widgetCover(row.original),categorys:row.categories,requiresLogin:row.requires_login,tier:row.tier});
export const wallpaperOrder=(a,b)=>(b.first_published_at??-1)-(a.first_published_at??-1)||(a.latest_rank??Infinity)-(b.latest_rank??Infinity)||a.id.localeCompare(b.id);

export function publicWebsites(rows,params){
 const {category,name,page:current,size}=parseWebsiteQuery(params);
 const filtered=rows.filter(row=>row.published&&!isItabDestination(row.url)&&(!category||row.categories.includes(category))&&search(name,row.name,row.url,row.description))
  .sort((a,b)=>a.sort_order-b.sort_order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 return {code:200,data:filtered.slice((current-1)*size,current*size).map(row=>({_id:row.id,name:row.name,url:row.url,imgSrc:row.icon||'/icon/icon_192.png',src:row.icon||'/icon/icon_192.png',description:row.description,backgroundColor:row.background_color||'',type:'icon'})),count:filtered.length,total:filtered.length,provenance:'AiTab public website library'};
}
export function publicWidgets(rows,params){
 const {category,q,page:current,size,sortKey}=parseWidgetQuery(params);
 const filtered=rows.filter(row=>usable(row)&&(!category||row.categories.includes(category))&&search(q,row.name,row.description))
  .sort((a,b)=>(sortKey==='downloadCount'?Number(b.original.downloadCount||0)-Number(a.original.downloadCount||0):0)||a.sort_order-b.sort_order||a.id.localeCompare(b.id));
 return page(filtered.map(widget),current,size);
}
export function publicRandomWidgets(rows){
 const filtered=rows.filter(row=>usable(row)&&row.recommended);
 for(let i=filtered.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[filtered[i],filtered[j]]=[filtered[j],filtered[i]];}
 return {code:200,data:filtered.slice(0,6).map(widget)};
}
export function publicWallpaperCategories(){return {code:200,data:wallpaperCategories};}
export function publicRandomWallpaper(rows){
 const filtered=rows.filter(row=>row.published),row=filtered[Math.floor(Math.random()*filtered.length)];
 return row?{code:200,data:row.raw,thumb:row.thumb||row.raw}:{code:200,data:'',thumb:''};
}
export function publicWallpapers(rows,params,now=Date.now()){
 const {category,page:current,size,sortKey,seed}=parseWallpaperQuery(params);
 const filtered=rows.filter(row=>row.published&&(!category||row.categories.includes(category)));
 if(sortKey==='random'){
  const salt=seed||String(now);
  filtered.sort((a,b)=>createHash('md5').update(a.id+salt).digest('hex').localeCompare(createHash('md5').update(b.id+salt).digest('hex'))||a.id.localeCompare(b.id));
 }else if(sortKey==='useTotal')filtered.sort((a,b)=>(a.hot_rank??Infinity)-(b.hot_rank??Infinity)||(a.first_published_at??Infinity)-(b.first_published_at??Infinity)||a.id.localeCompare(b.id));
 else filtered.sort(wallpaperOrder);
 return page(filtered.map(row=>({_id:row.id,raw:row.raw,thumb:row.thumb||row.raw,...(row.name?{name:row.name}:{})})),current,size);
}
