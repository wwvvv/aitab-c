import {appCenterCatalog} from './app-center-catalog.mjs';
import {ensureDesktopEntries} from './desktop-entries.mjs';

const games=appCenterCatalog.filter(app=>app.source==='itab-mini-games');
const gameUrls=new Set(games.map(app=>app.url)),gameIds=new Set(games.map(app=>app.id));

// Copy only changed branches. Preserve desktop IDs, dimensions, positions and
// unrelated settings; old hub slots become App Center instead of disappearing.
export function retireMiniGamesNav(entries){
 if(!Array.isArray(entries))return entries;
 let next=entries;
 for(let index=0;index<entries.length;index++){
  const entry=entries[index];
  if(!entry||typeof entry!=='object')continue;
  const children=retireMiniGamesNav(entry.children);
  let result=children===entry.children?entry:{...entry,children};
  if(entry.component==='appcenterapp'&&gameIds.has(entry.config?.appId)){
   result={...result,component:'appcenter',name:'App Center',src:'',backgroundColor:'',config:{}};
  }else if(entry.component==='games'){
   const {component,link,title,bgColor,color,...rest}=result;
   if(typeof link==='string'&&link&&!gameUrls.has(link))result={...rest,type:'icon',insetType:'',url:link,name:entry.name||title||'游戏'};
   else result={...rest,type:'component',component:'appcenter',insetType:'',name:'App Center',src:'',backgroundColor:'',config:{}};
  }
  if(result!==entry){if(next===entries)next=entries.slice();next[index]=result;}
 }
 return next;
}

export function retireMiniGamesDesktop(desktop){
 if(!desktop||typeof desktop!=='object')return desktop;
 const navConfig=ensureDesktopEntries(retireMiniGamesNav(desktop.navConfig));
 return navConfig===desktop.navConfig?desktop:{...desktop,navConfig};
}
