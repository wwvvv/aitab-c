// Compare the startup migration's wallpaper aliases without changing the wire
// snapshot, its hash, or any user text. The whole path and query still matter.
export function comparableDesktop(desktop){
 const wallpaper=desktop?.baseConfig?.wallpaper;
 if(!wallpaper||typeof wallpaper!=='object'||Array.isArray(wallpaper))return desktop;
 let copy;
 for(const key of ['src','thumb']){
  const url=wallpaper[key];
  if(typeof url!=='string')continue;
  const local=url.replace(/^https?:\/\/files\.itab\.link\/(?=wallpaper\/)/,'/aitab-assets/live/');
  if(local!==url){copy??={...wallpaper};copy[key]=local;}
 }
 return copy?{...desktop,baseConfig:{...desktop.baseConfig,wallpaper:copy}}:desktop;
}

function positionExtension(before,after){
 if(typeof before!=='string'||typeof after!=='string'||before===after)return false;
 const parse=value=>{
  if(!/^\d+:\d+,\d+(;\d+:\d+,\d+)*$/.test(value))return null;
  const entries=value.split(';').map(part=>part.split(':'));
  const map=new Map(entries);
  return map.size===entries.length?map:null;
 };
 const old=parse(before),next=parse(after);
 return !!old&&!!next&&next.size>old.size&&[...old].every(([column,position])=>next.get(column)===position);
}

// New viewport columns are derived layout caches, not user edits. Existing
// positions, removed columns, item order and all other content remain significant.
export function hasSnapshotEdits(before,after){
 function same(a,b,kind='root'){
  if(Object.is(a,b))return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  if(keys.length!==Object.keys(b).length)return false;
  return keys.every(key=>{
   if(!Object.hasOwn(b,key))return false;
   if(kind==='root'&&key==='desktop')return same(comparableDesktop(a[key]),comparableDesktop(b[key]),'desktop');
   if(kind==='entry'&&key==='pos'&&positionExtension(a[key],b[key]))return true;
   const next=kind==='desktop'&&key==='navConfig'?'nav':kind==='nav'?'entry':kind==='entry'&&key==='children'?'nav':'value';
   return same(a[key],b[key],next);
  });
 }
 return !same(before,after);
}
