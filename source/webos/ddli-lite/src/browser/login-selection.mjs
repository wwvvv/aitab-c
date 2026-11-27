import {comparableDesktop,hasSnapshotEdits} from './sync-snapshot-change.mjs';
// Cross-tab login transition lock.
//
// A transition only needs to keep other tabs from initializing native stores
// while one tab swaps the account and clears its local cache. It does not read or
// write retired sync snapshots/recovery records: a stale marker is simply
// discarded once no tab holds the lock, leaving existing local data untouched.
export const loginTransitionKey='ddli2331-login-transition-v1';
let ownTransition=null;

export function foreignLoginTransition(storage=globalThis.localStorage){
 const marker=storage?.getItem(loginTransitionKey);
 return !!marker&&marker!==ownTransition;
}

let previousInert,editingMask;
export function pauseLoginEditing(silent=false){
 if(typeof document==='undefined'||!document.body)return;
 if(previousInert!==undefined)return;
 previousInert=document.body.inert;document.body.inert=true;
 if(silent)return;
 editingMask=document.createElement('div');editingMask.setAttribute('role','status');editingMask.textContent='正在处理登录数据，请稍候…';
 editingMask.style.cssText='position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:var(--ddli-app-surface,var(--el-bg-color,#fff));color:var(--d-main,var(--el-text-color-primary,#222));font:16px system-ui';
 document.documentElement.append(editingMask);
}
export function resumeLoginEditing(){if(previousInert===undefined)return;document.body.inert=previousInert;previousInert=undefined;editingMask?.remove();editingMask=null;}

export async function withLoginTransition(task){
 if(!navigator.locks)throw Error('当前浏览器不支持安全的跨标签登录，请使用支持 Web Locks 的浏览器');
 return navigator.locks.request(loginTransitionKey,{ifAvailable:true},async lock=>{
  if(!lock||localStorage.getItem(loginTransitionKey))throw Error('另一页面正在处理登录，请稍后重试');
  const marker=JSON.stringify({id:crypto.randomUUID()});
  ownTransition=marker;localStorage.setItem(loginTransitionKey,marker);
  try{return await task();}
  finally{resumeLoginEditing();if(localStorage.getItem(loginTransitionKey)===ownTransition)localStorage.removeItem(loginTransitionKey);ownTransition=null;}
 });
}

// Do not initialize native stores while another tab is replacing the cache.
export async function waitForLoginTransition({storage=localStorage,locks=navigator.locks,target=window}={}){
 while(storage.getItem(loginTransitionKey)){
  if(!locks)throw Error('登录恢复需要支持 Web Locks 的浏览器');
  const free=await locks.request(loginTransitionKey,{ifAvailable:true},lock=>!lock);
  if(free){
   // No tab owns the lock: the marker is debris from an interrupted transition.
   // Clearing it does not touch cached desktop, notes or account data.
   const marker=storage.getItem(loginTransitionKey);
   if(storage.getItem(loginTransitionKey)===marker)storage.removeItem(loginTransitionKey);
   continue;
  }
  await new Promise(resolve=>{
   const timer=setInterval(()=>{if(!storage.getItem(loginTransitionKey)){clearInterval(timer);target.removeEventListener('storage',changed);resolve();}},500);
   function changed(event){if(event.key===loginTransitionKey&&!event.newValue){clearInterval(timer);target.removeEventListener('storage',changed);resolve();}}
   target.addEventListener('storage',changed);
  });
 }
}

// Retained for the later sync batch. S4-b never calls these helpers: login and
// logout do not read, compare, upload or restore any local/remote snapshot.
const stable=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const noteContent=rows=>rows.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync').map(row=>({id:String(row.id),title:row.title||'',content:row.content??'',fixed:!!row.fixed,ct:row.ct,conflictOf:row.conflictOf??null})).sort((a,b)=>a.id.localeCompare(b.id));
function comparable(value,v2=false){return {baseConfig:comparableDesktop(value.desktop).baseConfig,navConfig:value.desktop.navConfig,unionConfig:value.desktop.unionConfig||[],notes:v2?noteContent(value.notes):value.notes.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync').map(row=>({...row,id:String(row.id)})).sort((a,b)=>a.id.localeCompare(b.id)),todo:value.apps.todo,todoFolder:value.apps.todoFolder};}
const revision=value=>[value.revision,value.desktop?.revision,value.apps?.revision];
const snapshotShape=(value,v2)=>{
 const {baseConfig,navConfig,unionConfig,...apps}=comparable(value,v2);
 return {desktop:{baseConfig,navConfig,unionConfig},apps};
};
const changedData=(a,b,v2)=>stable(revision(a))!==stable(revision(b))||hasSnapshotEdits(snapshotShape(a,v2),snapshotShape(b,v2));
export function hasLocalSyncEdits(local,baseline){
 return hasSnapshotEdits(snapshotShape(baseline,baseline.expected.notesEnabled),snapshotShape(local,baseline.expected.notesEnabled));
}
// Login and first pull never upload a cache. Preserve unsynced content under
// its original owner before applying the signed-in account's server snapshot.
export async function preserveBeforeCloud({cloud,reference=cloud,capture,backup,owner,user,check}){
 await check();
 const local=await capture();await check();
 if(owner!==null&&owner!==user.userId||hasLocalSyncEdits(local,reference)){
  await backup(local,owner,user.userId);
  await check();
  if(hasLocalSyncEdits(await capture(),{...local,expected:cloud.expected}))throw Error('本机内容已变化，请重新同步');
  await check();
 }
}
export async function chooseLoginData({local,localTimestamp=0,forcePrompt=false,owner,user,read,replace,choose,check,recapture,pause=()=>{}}){
 const eligible=owner===null||owner===user.userId;
 let forceChoice=forcePrompt;
 for(;;){
  const before=local,cloud=await read();await check();
  local=await recapture();await check();
  const v2=cloud.expected.notesEnabled;
  if(changedData(before,local,v2))forceChoice=true;
  const same=eligible&&stable(comparable(local,v2))===stable(comparable(cloud,v2));
  const automatic=!forceChoice&&(same||Number(cloud.timestamp||0)>=Number(localTimestamp||0));
  const choice=automatic?'cloud':await choose({eligible,cloud,local});
  await check();
  if(choice==null||choice==='cancel')throw Object.assign(Error('已取消，原有数据未被替换'),{code:'DDLI_LOGIN_CANCELLED'});
  if(choice!=='cloud'&&(choice!=='local'||!eligible))throw Error('无法使用此本机数据');
  pause();
  const current=await recapture();await check();
  if(changedData(local,current,v2)){local=current;forceChoice=true;continue;}
  if(choice==='cloud')return cloud;
  const desktop={...cloud.desktop,...local.desktop,schemaVersion:1};
  const notes=v2?noteContent(local.notes):local.notes.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync').map(row=>({...row,id:String(row.id)}));
  const apps={...cloud.apps,...local.apps,schemaVersion:1,notes:v2?cloud.apps.notes:notes,
   todo:local.apps.todo.map(row=>({...row,id:String(row.id),folderId:String(row.folderId??'')})),
   todoFolder:local.apps.todoFolder.map(row=>({...row,id:String(row.id)}))};
  try{await replace({desktop,apps,notes,expected:cloud.expected,requestId:crypto.randomUUID()});}
  catch(error){if(error.status!==409)throw error;await check();forceChoice=true;continue;}
  await check();
  const afterWrite=await recapture();await check();
  if(changedData(local,afterWrite,v2)){local=afterWrite;forceChoice=true;continue;}
  const result=await read();await check();
  const afterRead=await recapture();await check();
  if(changedData(local,afterRead,result.expected.notesEnabled)){local=afterRead;forceChoice=true;continue;}
  return result;
 }
}
export function downloadLoginRecovery(snapshot){
 const data=snapshot?.desktop&&snapshot?.apps?{...snapshot.desktop,...snapshot.apps,notes:snapshot.notes}:snapshot;
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='aitab-login-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function captureNativeChoice(){
 const [{useNotesStore},{u:useTodoStore},{a:useBase,b:useNav}]=await Promise.all([
  import('/chunks/store-CuC1e9UV.js'),import('/chunks/store-s8m-GpnK.js'),import('/chunks/stocksCache-Bg9B71aN.js')]);
 const notes=useNotesStore(),todos=useTodoStore(),base=useBase(),nav=useNav();
 await notes.init();await todos.init();
 const union=JSON.parse(localStorage.getItem('unionConfig')||'[]');
 return JSON.parse(JSON.stringify({desktop:{schemaVersion:1,baseConfig:base.value,navConfig:nav.value,unionConfig:union},
  apps:{schemaVersion:1,todo:todos.getPlainList(),todoFolder:todos.getPlainFolders()},notes:notes.getPlainList()}));
}
export async function saveLoginRecovery(snapshot,owner,accountOwner=null){
 const {default:database}=await import('/chunks/indexdb-WNwWzq2q.js');
 const key='ddli2331-login-recovery-v1';
 const previous=await database.get(key);
 if(previous!=null&&!Array.isArray(previous))throw Error('本机恢复记录格式异常，无法安全替换数据');
 await database.set(key,[...(previous||[]),{owner:owner??accountOwner,originOwner:owner,transitionId:ownTransition?JSON.parse(ownTransition).id:null,createdAt:new Date().toISOString(),snapshot}]);
}

// The retired import endpoint is kept as a visible, honest state for the account
// page. It never reads former recovery snapshots or offers a fake restore.
export function createLoginRecoveryComponent(h){
 return {
  props:{identity:String},
  render(){return h('section',{class:'setting-panel ddli-settings-card'},[
   h('h3',{class:'ddli-settings-card-title'},'登录前本机副本'),
   h('p',{class:'ddli-settings-card-desc'},'旧版本机副本暂不可用；新平台不会读取或上传旧缓存。')
  ]);}
 };
}
