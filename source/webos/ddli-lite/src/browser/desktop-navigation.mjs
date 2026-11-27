import {paginateDesktopGroups} from './desktop-paging.mjs';

// Input adapter only. Group state and selection remain owned by the native store.
export function nativeDragAction(pointer,event,action,interactable){
 const kind=pointer.pointerType||event.pointerType;
 interactable.options.drag.hold=kind==='touch'||kind==='pen'||event.type.startsWith('touch')?350:0;
 return action;
}

export function installDesktopNavigation({groups,current,select,Grid,publish,blocked=()=>false,doc=document,win=window}){
 const compact=win.matchMedia('(max-width: 900px)');
 let root=null,scope=null,frame=0,signature='',selected='',target='',plan={pages:[],layouts:new Map()};
 const styles=(node,values)=>{for(const [key,value]of Object.entries(values))if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);};
 const schedule=()=>{if(!frame)frame=win.requestAnimationFrame(layout);};
 const resize=new win.ResizeObserver(schedule),mutations=new win.MutationObserver(schedule);
 function detach(){
  if(root){root.removeEventListener('scroll',scroll);root.removeEventListener('pointerdown',interrupt);root.removeEventListener('wheel',interrupt);root.scrollLeft=0;root.removeAttribute('tabindex');}
  resize.disconnect();mutations.disconnect();root=scope=null;
 }
 function layout(){
  frame=0;
  if(!compact.matches){
   detach();signature=selected=target='';if(plan.pages.length){plan={pages:[],layouts:new Map()};publish([], '');}return;
  }
  const host=doc.querySelector('#app-icon-grid-wrap'),next=host?.querySelector('.app-icon-wrap');
  if(!next)return;
  if(next!==root){
   detach();scope=host;root=next;root.tabIndex=0;
   root.addEventListener('scroll',scroll,{passive:true});root.addEventListener('pointerdown',interrupt,{passive:true});root.addEventListener('wheel',interrupt,{passive:true});
   resize.observe(root);mutations.observe(scope,{subtree:true,childList:true,attributes:true,attributeFilter:['style','class']});
  }
  if(blocked())return;
  const native=root.querySelector('.icon-grid-scroll'),grid=native?.querySelector('.app-grid');if(!grid)return;
  const style=win.getComputedStyle(grid),template=style.getPropertyValue('--app-grid-template-columns').match(/repeat\((\d+),\s*([\d.]+)px\)/);
  const width=root.clientWidth,height=root.clientHeight,cell=parseFloat(style.getPropertyValue('--app-grid-auto-rows'));
  const nativeGap=parseFloat(style.getPropertyValue('--icon-gap-y')),gapY=parseFloat(style.getPropertyValue('--icon-gap-x'));
  if(!template||!width||!cell||!Number.isFinite(nativeGap)||!Number.isFinite(gapY))return;
  const columns=Number(template[1]);
  if(columns*cell+(columns-1)*nativeGap>width)return; // Wait for the original responsive grid metrics.
  // Phones keep a 16px page margin; spare width becomes column gap.
  const gapX=columns>1&&width<=600?Math.max(nativeGap,(width-32-columns*cell)/(columns-1)):nativeGap,nativeWidth=columns*cell+(columns-1)*gapX;
  const label=grid.querySelector('.app-item-title')?.getBoundingClientRect().height||20;
  const rows=Math.max(2,Math.floor((height-12-label-6+gapY)/(cell+gapY))),data=groups(),sparse=grid.dataset.layout==='sparse';
  const nextSignature=JSON.stringify([width,height,cell,columns,gapX,gapY,rows,sparse,data.map(g=>[g.id,g.name,(g.children||[]).map(x=>[x.id,x.size,sparse?x.pos?.w:null,sparse?x.pos?.h:null])])]);
  const changed=signature!==nextSignature;
  if(changed){signature=nextSignature;plan=paginateDesktopGroups(data,columns,rows,Grid,sparse);}
  const groupId=String(current()),old=plan.pages.find(p=>p.id===selected);
  const active=old?.groupId===groupId?old:plan.pages.find(p=>p.groupId===groupId);
  if(!active)return;
  const moved=selected!==active.id;selected=active.id;
  const track=`${cell}px ${gapX}px `.repeat(columns-1)+`${cell}px`;
  for(const node of root.querySelectorAll('.icon-grid-scroll')){
   const id=node.id.slice('app-grid_'.length),group=plan.layouts.get(id),content=node.querySelector('.app-grid');if(!group||!content)continue;
   styles(node,{'--ddli-group-width':`${group.count*width}px`});
   styles(content,{'--ddli-content-width':`${(group.count-1)*width+nativeWidth}px`,'--ddli-page-inset':`${(width-nativeWidth)/2}px`,'--ddli-cell-size':`${cell}px`,'--ddli-col-gap':`${gapX}px`,'--ddli-row-gap':`${gapY}px`,'--ddli-grid-rows':`repeat(${rows},${cell}px)`,'--ddli-grid-columns':group.count>1?`repeat(${group.count-1},${track} ${width-nativeWidth}px) ${track}`:track});
   for(const tile of content.querySelectorAll('.app-item[data-dragid]:not(.drag-cloned):not(.drag-placeholder)')){
    const position=group.entries.get(tile.dataset.dragid);if(!position)continue;
    styles(tile,{'--ddli-tile-column':String(position.page*columns*2+(position.x-1)*2+1),'--ddli-tile-row':String(position.y),'--ddli-tile-columns':String(position.w*2-1),'--ddli-tile-rows':String(position.h),'--ddli-tile-width':String(position.w)});
   }
  }
  publish(plan.pages,selected);
  if(changed||moved){target='';root.scrollTo({left:plan.pages.indexOf(active)*width,behavior:'instant'});}
 }
 function interrupt(){target='';}
 function scroll(){
  if(!root||!compact.matches||blocked()||!plan.pages.length)return;
  if(target){const index=plan.pages.findIndex(p=>p.id===target);if(Math.abs(root.scrollLeft-index*root.clientWidth)<=1)target='';return;}
  const index=Math.max(0,Math.min(plan.pages.length-1,Math.round(root.scrollLeft/root.clientWidth))),page=plan.pages[index];
  if(selected===page.id)return;
  selected=page.id;publish(plan.pages,selected);
  if(String(current())!==page.groupId)select(page.groupId);
 }
 function go(id){
  const index=plan.pages.findIndex(p=>p.id===id);if(!root||index<0||blocked())return;
  const page=plan.pages[index],previous=plan.pages.findIndex(p=>p.id===selected);
  selected=target=page.id;publish(plan.pages,selected);
  if(String(current())!==page.groupId)select(page.groupId);
  const smooth=Math.abs(index-previous)===1&&!win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.scrollTo({left:index*root.clientWidth,behavior:smooth?'smooth':'instant'});
 }
 function key(event){
  if(!compact.matches||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||blocked())return;
  if(!['ArrowLeft','ArrowRight'].includes(event.key)||!root)return;
  const node=event.target,control=node.closest?.('input,textarea,select,[contenteditable=\"true\"],[role=\"slider\"],button,a,[role=\"button\"]');
  if(node!==doc.body&&!root.contains(node)||control&&!control.matches('.app-item-icon[role=\"button\"]'))return;
  const index=plan.pages.findIndex(p=>p.id===selected)+(event.key==='ArrowRight'?1:-1);
  if(index>=0&&index<plan.pages.length){event.preventDefault();go(plan.pages[index].id);}
 }
 win.addEventListener('resize',schedule);compact.addEventListener('change',schedule);doc.addEventListener('keydown',key);
 schedule();
 return {refresh:schedule,go,destroy(){detach();if(frame)win.cancelAnimationFrame(frame);win.removeEventListener('resize',schedule);compact.removeEventListener('change',schedule);doc.removeEventListener('keydown',key);}};
}
