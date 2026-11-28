import {createIdentityApi} from './identity-api.mjs';

const guests=new Set(['reader','readerLegacy','notes','appcenter']);
const protectedDefaults=new Set(['gallery','pdfConvert']);
export function isAppFrameIntent(row,component,external=[]){
 const id=component||row?.component;
 if(row?.zipAppId)return true;
 if(row?.iframeSrc!==undefined&&row.iframeSrc!==null&&row.iframeSrc!=='')return true;
 return (row?.insetType==='iframe'&&id!=='speedtest')||external.includes(id);
}
export function appPolicy(row,component,widgets){
 const id=component||row?.component;
 if(row?.zipAppId)return {kind:'protected'};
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
   if(frameIntent&&!row?.zipAppId&&!resolveFrame(component||row?.component,row?.iframeSrc)){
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
export async function readCookieSession(fetchImpl=globalThis.fetch){
 try{return (await createIdentityApi({fetchImpl}).session()).user;}
 catch(error){if(error?.status===401)return null;throw Error('session unavailable');}
}
