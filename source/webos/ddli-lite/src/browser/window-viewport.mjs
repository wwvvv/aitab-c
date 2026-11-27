// Visual viewport also changes when a mobile keyboard opens or the page pans.
export function installWindowViewport(win=window,root=document.documentElement){
 const viewport=win.visualViewport;
 const update=()=>{
  const values={x:viewport?.offsetLeft??0,y:viewport?.offsetTop??0,width:viewport?.width??win.innerWidth,height:viewport?.height??win.innerHeight};
  for(const [name,value] of Object.entries(values))root.style.setProperty('--ddli-viewport-'+name,value+'px');
 };
 update();
 win.addEventListener('resize',update);
 viewport?.addEventListener('resize',update);
 viewport?.addEventListener('scroll',update);
 return ()=>{win.removeEventListener('resize',update);viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);};
}
