import {createSessionClient} from './session-client.mjs';

const clone=value=>JSON.parse(JSON.stringify(value));
const desktopOf=data=>data?.desktop??null;
function apply(storage,desktop){
 if(!desktop||desktop.schemaVersion!==1||!desktop.baseConfig||!Array.isArray(desktop.navConfig))throw Error('云端桌面布局无效');
 storage.setItem('baseConfig',JSON.stringify(desktop.baseConfig));
 storage.setItem('navConfig',JSON.stringify(desktop.navConfig));
 if(Object.hasOwn(desktop,'unionConfig'))storage.setItem('unionConfig',JSON.stringify(desktop.unionConfig));else storage.removeItem('unionConfig');
}
export function createLayoutSync({client=createSessionClient(),storage=globalThis.localStorage,sessionStorage=globalThis.sessionStorage,confirm=message=>globalThis.confirm(message),reload=()=>location.reload(),uuid=()=>crypto.randomUUID()}={}){
 let userId=null,revision=null,operationId=null,bodyPending=null,conflicted=false,starting=null,tail=Promise.resolve();
 const owner=()=>storage.getItem('ddli2331-cache-owner');
 const draftKey=()=>`ddli2331-layout-conflict:${userId}`;
 const ensure=()=>{if(!userId||owner()!==userId)throw Error('账号已切换，请刷新页面');};
 async function pull(){ensure();const session=await client.refresh();ensure();if(!session||session.userId!==userId)throw Error('账号已切换，请刷新页面');const data=await client.sync('pull');ensure();if(!Number.isSafeInteger(data?.revision)||data.revision<0)throw Error('云端布局版本无效');revision=data.revision;return desktopOf(data);}
 async function start(id){
  userId=id||null;revision=null;operationId=null;bodyPending=null;conflicted=false;
  if(!userId)return null;
  if(starting)return starting;
  starting=(async()=>{const session=await client.refresh();if(!session||session.userId!==userId||owner()!==userId)throw Error('账号已切换，请刷新重试');const data=await client.sync('pull');ensure();if(!Number.isSafeInteger(data?.revision)||data.revision<0)throw Error('云端布局版本无效');revision=data.revision;
   const draft=sessionStorage.getItem(draftKey());if(draft){const saved=JSON.parse(draft);apply(storage,saved);conflicted=true;}
   else if(data.desktop)apply(storage,data.desktop);
   return data.desktop??null;
  })();
  try{return await starting;}finally{starting=null;}
 }
 let reloading=false;
 async function resolveConflict(snapshot){
  sessionStorage.setItem(draftKey(),JSON.stringify(snapshot));
  const accept=await confirm('云端桌面布局已更新。是否放弃本页修改并载入云端布局？');
  ensure();
  if(accept){const remote=await pull();if(remote)apply(storage,remote);sessionStorage.removeItem(draftKey());reloading=true;reload();}
  throw Object.assign(Error('布局版本冲突'),{code:'LAYOUT_CONFLICT',userConfirmed:!!accept});
 }
 async function save(desktop){
  const snapshot=clone(desktop),run=async()=>{ensure();if(reloading)throw Object.assign(Error('正在载入云端布局'),{code:'LAYOUT_CONFLICT'});if(revision===null)throw Error('云端布局尚未载入');
   const session=await client.refresh();ensure();if(!session||session.userId!==userId)throw Error('账号已切换，请刷新页面');
   if(conflicted)return resolveConflict(snapshot);
   let body=bodyPending||snapshot,op=operationId||uuid();bodyPending=body;operationId=op;
   try{
    for(;;){
     const sent=body,data=await client.sync('push',{expectedRevision:revision,operationId:op,desktop:sent});ensure();
     if(!Number.isSafeInteger(data?.revision)||data.revision<=revision)throw Error('云端布局回执无效');
     revision=data.revision;operationId=null;
     if(JSON.stringify(sent)===JSON.stringify(snapshot)){bodyPending=null;return data;}
     body=snapshot;op=uuid();bodyPending=body;operationId=op;
    }
   }catch(error){ensure();if(error.status!==409)throw error;conflicted=true;operationId=null;bodyPending=null;return resolveConflict(snapshot);}
  };
  const job=tail.then(run,run);tail=job.catch(()=>{});return job;
 }
 return {start,save,get revision(){return revision;},get conflicted(){return conflicted;}};
}
const singleton=createLayoutSync();
export function startLayout(userId){return singleton.start(userId);}
export function saveLayout(desktop){return singleton.save(desktop);}
export {apply as applyLayout};
