// Generated icons replace only known bundled defaults, never administrator URLs.
export const nativeIconComponents=Object.freeze(['reader','gallery','appcenter','mediaBox','daysMatter','notes','todo','calendar','clock','worldClock','countdown','tomato','vgn','topsearch','sport','movieCalendar','translate','sbti','calculator','muyu','exchangerate','stock','weather','speedtest','todayShici','todayEnglish','yiyan','bookmarks','wallpaper','habit','lusun','eat']);
export const nativeIconDefaults=Object.freeze(Object.fromEntries(nativeIconComponents.map(component=>[component,'/ddli.cn/app-icons/'+component+'.webp'])));
export const nativeIconReplacements=Object.freeze(Object.fromEntries(nativeIconComponents.flatMap(component=>{
 const target=nativeIconDefaults[component];
 const ext=['calculator','muyu'].includes(component)?'jpg':'svg';
 return [
  ['https://files.itab.link/icons/'+component+'.'+ext,target],
  ['https://files.itab.link/tools-icon/'+component+'.'+ext,target],
  ['/ddli.cn/app-icons/'+component+'.'+ext,target],
  ...(component==='gallery'?[['/ddli.cn/app-icons/gallery.png',target]]:[])
 ];
})));
export const nativeIconUrl=(component,existing='')=>{
 const target=nativeIconDefaults[component];
 if(!target)return existing;
 return !existing||nativeIconReplacements[existing]===target?target:existing;
};
