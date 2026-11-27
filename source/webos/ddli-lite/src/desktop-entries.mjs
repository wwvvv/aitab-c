const defaults=[
 {id:'ddli-desktop-settings',type:'icon',url:'aitab://setting',name:'设置',src:'/aitab-assets/live/icons/setting.svg',backgroundColor:'#fff'},
 {id:'ddli-desktop-app-center',type:'icon',url:'aitab://add',name:'添加图标',src:'/aitab-assets/live/icons/add.svg'},
 {id:'ddli-desktop-official',type:'icon',url:'https://aitab.de',name:'官方网站',src:'/favicon.ico',backgroundColor:'#fff'},
 {id:'ddli-desktop-feedback',type:'icon',url:'aitab://feedback',name:'产品反馈',src:'/ddli.cn/feedback-icon.svg',backgroundColor:'#fff'}
];
export function isProtectedDesktopEntry(entry){
 return !!entry&&(entry.url==='aitab://setting'||entry.id===defaults[1].id||entry.id===defaults[2].id||entry.id===defaults[3].id);
}
export function containsProtectedDesktopEntry(entry){
 return isProtectedDesktopEntry(entry)||(Array.isArray(entry?.children)&&entry.children.some(containsProtectedDesktopEntry));
}
export function ensureDesktopEntries(nav){
 if(!Array.isArray(nav)||!nav.length||!Array.isArray(nav[0]?.children))return nav;
 const found=defaults.map(()=>false);
 const visit=items=>{let changed=false;const result=[];
  for(const item of items||[]){if(!item||typeof item!=='object'){result.push(item);continue;}
   const selected=item.id===defaults[1].id;
   let next=item;
   if(selected){
    found[1]=true;
    if(item.type!=='icon'||item.url!=='aitab://add'||item.component!==undefined||item.src!==defaults[1].src||item.name!==defaults[1].name){
     const {component,config,...rest}=item;next={...rest,...defaults[1]};changed=true;
    }
   }
   if(item.url==='aitab://setting')found[0]=true;
   if(item.id===defaults[2].id)found[2]=true;
   if(item.id===defaults[3].id){
    found[3]=true;
    if(item.type!=='icon'||item.url!==defaults[3].url||item.component!==undefined||item.src!==defaults[3].src||item.name!==defaults[3].name){
     const {component,config,...rest}=item;next={...rest,...defaults[3]};changed=true;
    }
   }
   if(item.url==='aitab://add'&&item.name==='添加应用'){next={...next,name:'添加图标'};changed=true;}
   if(Array.isArray(item.children)){const children=visit(item.children);if(children!==item.children){next={...next,children};changed=true;}}
   result.push(next);
  }
  return changed?result:items;
 };
 let result=visit(nav);
 const missing=defaults.filter((_,index)=>!found[index]);
 if(!missing.length)return result;
 result=result.slice();result[0]={...result[0],children:[...result[0].children,...missing.map(item=>({...item}))]};return result;
}

// Both native menus pass their own action lists; only remove actions that do not apply.
export function filterDesktopMenu(entry,items){
 const pinned=containsProtectedDesktopEntry(entry);
 const website=(entry?.type==='icon'||entry?.type==='text')&&!entry.component&&
  typeof entry.url==='string'&&/^https?:\/\//i.test(entry.url)&&URL.canParse(entry.url);
 return items.filter(({key})=>key==='open'?website:!(pinned&&(key==='del'||key==='edit')));
}
