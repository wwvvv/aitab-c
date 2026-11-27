
const guests=new Set(['reader','readerLegacy','notes','appcenter']);
const protectedDefaults=new Set(['gallery','pdfConvert']);
export function isAppFrameIntent(row,component,external=[]){
 const id=component||row?.component;
 if(row?.iframeSrc!==undefined&&row.iframeSrc!==null&&row.iframeSrc!=='')return true;
 return (row?.insetType==='iframe'&&id!=='speedtest')||external.includes(id);
}
export function appPolicy(row,component,widgets){
 const id=component||row?.component;
 const match=widgets?.find(item=>item.component===id);
 if(protectedDefaults.has(id)||row?.requiresLogin===true||match?.requiresLogin===true)return {kind:'protected'};
 if(!id||guests.has(id)||(match&&match.requiresLogin===false))return {kind:'free'};
 return {kind:'unknown'};
}
export function createGateController({getApp,loadCatalog,session,update,external=[],resolveFrame=()=>null}){
 let active=false, generation=0;
 async function refresh(){
  if(!active)return;
  const ticket=++generation, current=()=>active&&ticket===generation;
  try {
   const {row,component}=getApp();
   const frameIntent=isAppFrameIntent(row,component,external);
   if(frameIntent&&!resolveFrame(component||row?.component,row?.iframeSrc)){
    update({kind:'invalid'});return;
   }
   let policy=appPolicy(row,component,undefined);
   if(policy.kind==='unknown'||(frameIntent&&policy.kind!=='protected'))policy=appPolicy(row,component,await loadCatalog());
   if(!current())return;
   if(policy.kind==='unknown'){update({kind:'error'});return;}
   if(policy.kind==='free'){update({kind:'free'});return;}
   const user=await session();
   if(!current())return;
   const id=user?.userId||null;
   update(id?{kind:'ready',identity:id}:{kind:'guest'});
  }catch{if(current())update({kind:'error'});}
 }
 return {start(){active=true;void refresh();},refresh,stop(){active=false;generation++;}};
}
export async function readCookieSession(fetchImpl=fetch){
 const response=await fetchImpl('/dtab/auth/session',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Dtab-Client':'newtab-v1'}});
 if(response.status===401)return null;
 if(!response.ok)throw Error('session unavailable');
 const body=await response.json(),data=body?.data;
 if(body?.code!==200||!data?.authenticated||!data.user?.userId||!data.csrfToken)throw Error('invalid session');
 return data.user;
}
