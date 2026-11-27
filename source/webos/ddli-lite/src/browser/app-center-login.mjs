const parameter='appCenterDetail';
const validKey=key=>key==='mine'||key==='account'||/^widget-[a-f0-9]{24}$/.test(key||'');

export function appCenterLoginKey(href=location.href){
 const key=new URL(href).searchParams.get(parameter);
 return validKey(key)?key:null;
}

// Keep only a public catalog ID across the existing identity-safe reload.
export function setAppCenterLoginKey(key,{location:loc=location,history:nav=history}={}){
 const url=new URL(loc.href);
 if(key!==null&&!validKey(key))throw Error('无效应用');
 if(key===null){if(!url.searchParams.has(parameter))return;url.searchParams.delete(parameter);}
 else url.searchParams.set(parameter,key);
 nav.replaceState(nav.state,'',url.href);
}

export async function restoreAppCenterLogin(){
 const key=appCenterLoginKey();
 if(!key||!['/','/index.html','/newtab.html'].includes(location.pathname))return;
 const {a3:appWindows}=await import('/chunks/stocksCache-Bg9B71aN.js');
 appWindows.setDialogApp({component:'appcenter',type:'component',name:'应用中心',size:'2x2',config:key==='mine'||key==='account'?{section:'mine'}:{}});
}
