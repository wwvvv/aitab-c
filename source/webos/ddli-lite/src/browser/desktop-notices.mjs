const selector='.d-toast, .el-message, .el-notification';

// Keep the original Vue/Element Plus notices; only place their rendered nodes.
export function installDesktopNotices(){
 let frame=0;
 const observed=new Set();
 const resize=new ResizeObserver(schedule);
 function schedule(){if(!frame)frame=requestAnimationFrame(layout);}
 function layout(){
  frame=0;
  const notices=[...document.querySelectorAll(selector)].filter(node=>node.getBoundingClientRect().height>0);
  const anchors=[document.querySelector('#app-sidebar.is-bottom'),document.querySelector('#app-main .app-yiyan'),document.querySelector('.ddli-mobile-pagination')].filter(Boolean);
  const wanted=new Set([...notices,...anchors]);
  for(const node of observed)if(!wanted.has(node)){resize.unobserve(node);observed.delete(node);}
  for(const node of wanted)if(!observed.has(node)){resize.observe(node);observed.add(node);}
  let bottom=16;
  for(const node of anchors){
   const rect=node.getBoundingClientRect(),style=getComputedStyle(node);
   if(rect.height&&rect.width&&style.visibility!=='hidden'&&style.display!=='none'&&rect.top>=innerHeight/2&&rect.top<innerHeight)bottom=Math.max(bottom,innerHeight-rect.top+12);
  }
  for(const node of notices){
   node.style.setProperty('--ddli-notice-bottom',`${bottom}px`);
   bottom+=node.getBoundingClientRect().height+8;
  }
 }
 const mutations=new MutationObserver(schedule);
 mutations.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
 window.addEventListener('resize',schedule);window.addEventListener('scroll',schedule,true);
 schedule();
 return ()=>{mutations.disconnect();resize.disconnect();window.removeEventListener('resize',schedule);window.removeEventListener('scroll',schedule,true);if(frame)cancelAnimationFrame(frame);};
}
