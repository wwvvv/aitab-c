import {ensureDesktopEntries} from './desktop-entries.mjs';

// Historical slot identifiers are migration data, not launchable applications.
const gameIds=new Set('28c6f3c6e1460a3132887cff 83f95c85cf423a26382ea4cf 851967d41d9919945109f69f 70ea6ec763e9f9c33608a4ec b7673629aaaac7941ebb71ee 62b0aab175cbebde148ac7af b31ebdb3bf8edba266d07158 2a4b682c3535616c25b90fb5 99ee559b141ad712f1f3c137 1d67fa6d0d5e28c44d5e76e6 188decde54e6a77df2bbfbbc 7aa38f53639eab70c486ee93 b8f0725fc0f86f9fc61e2916'.split(' ').map(id=>'web-'+id));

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
   if(typeof link==='string'&&link&&!gameIds.has(entry.config?.appId??entry.appId??entry.id))result={...rest,type:'icon',insetType:'',url:link,name:entry.name||title||'游戏'};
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
