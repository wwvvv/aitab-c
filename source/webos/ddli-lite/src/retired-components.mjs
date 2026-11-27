// Legacy aliases, duplicate game entries and the deferred PDF tool stay retired.
// Restored tools remain hidden until their individual catalogue publication.
export const retiredComponents=Object.freeze([
 '2048','aibot','aippt','audioConvert','audioCut','dino','drinkWater',
 'games','pdfConvert','videoConvert','videoCut',
]);
export const removedComponents=Object.freeze(retiredComponents.filter(id=>id!=='games'));
const removed=new Set(removedComponents);
export const isRemovedComponent=id=>removed.has(id);

export function removeRetiredNav(entries){
 if(!Array.isArray(entries))return entries;
 let next=entries;
 for(let index=0;index<entries.length;index++){
  const entry=entries[index];
  if(entry&&typeof entry==='object'&&isRemovedComponent(entry.component)){
   if(next===entries)next=entries.slice(0,index);
   continue;
  }
  const children=entry&&typeof entry==='object'?removeRetiredNav(entry.children):undefined;
  const result=entry&&children!==entry.children?{...entry,children}:entry;
  if(next===entries&&result!==entry)next=entries.slice(0,index);
  if(next!==entries)next.push(result);
 }
 return next;
}
export function removeRetiredDesktop(desktop){
 if(!desktop||typeof desktop!=='object')return desktop;
 const navConfig=removeRetiredNav(desktop.navConfig);
 return navConfig===desktop.navConfig?desktop:{...desktop,navConfig};
}
