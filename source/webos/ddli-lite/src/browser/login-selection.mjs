import {comparableDesktop,hasSnapshotEdits} from './sync-snapshot-change.mjs';
const recoveryMessages=new Set(['请先导出本机恢复副本','无法确认登录状态','退出登录失败','登录状态已变化，请刷新','请使用原缓存所属账号登录','本机身份已变化，请刷新','仍有便签恢复记录，请先导出并核对','本机恢复副本格式异常','账号已切换']);
const recoveryError=(error,fallback)=>recoveryMessages.has(error?.message)?error.message:fallback;

// Coordinates the choice without writing either side until the user confirms.
const stable=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const noteContent=rows=>rows.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync').map(row=>({id:String(row.id),title:row.title||'',content:row.content??'',fixed:!!row.fixed,ct:row.ct,conflictOf:row.conflictOf??null})).sort((a,b)=>a.id.localeCompare(b.id));
function comparable(value,v2=false){return {baseConfig:comparableDesktop(value.desktop).baseConfig,navConfig:value.desktop.navConfig,unionConfig:value.desktop.unionConfig||[],notes:v2?noteContent(value.notes):value.notes.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync').map(row=>({...row,id:String(row.id)})).sort((a,b)=>a.id.localeCompare(b.id)),todo:value.apps.todo,todoFolder:value.apps.todoFolder};}
const revision=value=>[value.revision,value.desktop?.revision,value.apps?.revision];
const snapshotShape=(value,v2)=>{
 const {baseConfig,navConfig,unionConfig,...apps}=comparable(value,v2);
 return {desktop:{baseConfig,navConfig,unionConfig},apps};
};
const changed=(a,b,v2)=>stable(revision(a))!==stable(revision(b))||hasSnapshotEdits(snapshotShape(a,v2),snapshotShape(b,v2));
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
  if(changed(before,local,v2))forceChoice=true;
  const same=eligible&&stable(comparable(local,v2))===stable(comparable(cloud,v2));
  const automatic=!forceChoice&&(same||Number(cloud.timestamp||0)>=Number(localTimestamp||0));
  const choice=automatic?'cloud':await choose({eligible,cloud,local});
  await check();
  if(choice==null||choice==='cancel')throw Object.assign(Error('已取消，原有数据未被替换'),{code:'DDLI_LOGIN_CANCELLED'});
  if(choice!=='cloud'&&(choice!=='local'||!eligible))throw Error('无法使用此本机数据');
  pause();
  const current=await recapture();await check();
  if(changed(local,current,v2)){local=current;forceChoice=true;continue;}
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
  if(changed(local,afterWrite,v2)){local=afterWrite;forceChoice=true;continue;}
  const result=await read();await check();
  const afterRead=await recapture();await check();
  if(changed(local,afterRead,result.expected.notesEnabled)){local=afterRead;forceChoice=true;continue;}
  return result;
 }
}
let previousInert,editingMask;
export function pauseLoginEditing(silent=false){
 if(previousInert!==undefined)return;
 previousInert=document.body.inert;document.body.inert=true;
 if(silent)return;
 editingMask=document.createElement('div');editingMask.setAttribute('role','status');editingMask.textContent='正在处理登录数据，请稍候…';
 editingMask.style.cssText='position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:var(--ddli-app-surface,var(--el-bg-color,#fff));color:var(--d-main,var(--el-text-color-primary,#222));font:16px system-ui';
 document.documentElement.append(editingMask);
}
export function resumeLoginEditing(){if(previousInert===undefined)return;document.body.inert=previousInert;previousInert=undefined;editingMask?.remove();editingMask=null;}

export async function showLoginChoice({eligible}){
 resumeLoginEditing();
 const [{AccountDataChoice},{y:h,as:render}]=await Promise.all([import('/chunks/create_login-dQijezXJ.js'),import('/chunks/vendor-vue-Nq1w0RH7.js')]);
 // Separate render root: the login form may already be mounted on document.body.
 const host=document.createElement('div');
 return new Promise(resolve=>{
  const finish=choice=>{render(null,host);resolve(choice);};
  render(h(AccountDataChoice,{modelValue:true,allowLocal:eligible,'aria-label':'选择账号数据',
   closeOnPressEscape:true,closeOnClickModal:true,onClosed:()=>finish('cancel'),
   onSubmit:value=>finish(value===2?'cloud':value===1&&eligible?'local':'cancel')}),host);
 });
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
 const {hasPendingNotesCheckpoints}=await import('./personal-cache.mjs');
 if(hasPendingNotesCheckpoints(localStorage))throw Error('本机还有未合并的便签恢复记录，请先在原页面保存');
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

export const loginTransitionKey='ddli2331-login-transition-v1';
let ownTransition=null;
export function foreignLoginTransition(storage=globalThis.localStorage){
 const marker=storage?.getItem(loginTransitionKey);
 return !!marker&&marker!==ownTransition;
}
export function markLoginTransitionDestructive(){
 if(!ownTransition||localStorage.getItem(loginTransitionKey)!==ownTransition)throw Error('登录状态已变化，请重新操作');
 ownTransition=JSON.stringify({...JSON.parse(ownTransition),destructive:true});
 localStorage.setItem(loginTransitionKey,ownTransition);
}
export async function withLoginTransition(task){
 if(!navigator.locks)throw Error('当前浏览器不支持安全的跨标签登录，请使用支持 Web Locks 的浏览器');
 return navigator.locks.request(loginTransitionKey,{ifAvailable:true},async lock=>{
  if(!lock||localStorage.getItem(loginTransitionKey))throw Error('另一页面正在处理登录或尚有待恢复的登录数据');
  const marker=JSON.stringify({id:crypto.randomUUID(),owner:localStorage.getItem('ddli2331-cache-owner')});
  ownTransition=marker;localStorage.setItem(loginTransitionKey,marker);
  let keep=false;
  try{return await task();}
  catch(error){keep=!!error.ddliKeepLoginTransition;throw error;}
  finally{resumeLoginEditing();if(!keep&&localStorage.getItem(loginTransitionKey)===ownTransition)localStorage.removeItem(loginTransitionKey);ownTransition=null;}
 });
}

// Do not initialize native stores while another tab may replace their shared cache.
// A crashed transition stays owner-bound until explicitly recovered.
export async function waitForLoginTransition({storage=localStorage,locks=navigator.locks,target=window,document=globalThis.document}={}){
 while(storage.getItem(loginTransitionKey)){
  if(!locks)throw Error('登录恢复需要支持 Web Locks 的浏览器');
  const active=await locks.request(loginTransitionKey,{ifAvailable:true},lock=>!lock);
  if(active){
   await new Promise(resolve=>{
    const timer=setInterval(()=>{if(!storage.getItem(loginTransitionKey)){clearInterval(timer);target.removeEventListener('storage',changed);resolve();}},500);
    function changed(event){if(event.key===loginTransitionKey&&!event.newValue){clearInterval(timer);target.removeEventListener('storage',changed);resolve();}}
    target.addEventListener('storage',changed);
   });
   continue;
  }
  const marker=storage.getItem(loginTransitionKey);let state;
  try{state=JSON.parse(marker);}catch{throw Error('登录恢复状态损坏，请保留本机数据');}
  const {default:database}=await import('/chunks/indexdb-WNwWzq2q.js');
  const records=await database.get('ddli2331-login-recovery-v1')||[];
  if(!Array.isArray(records))throw Error('无法读取登录恢复副本，请保留本机数据');
  async function clearInterruptedCache(){
   const [{clearPersonalCache,hasPendingNotesCheckpoints},{appStoreNotes:notesTable}]=await Promise.all([
    import('./personal-cache.mjs'),import('/chunks/indexdbAppStore-DQsLbYMY.js')]);
   if(hasPendingNotesCheckpoints(storage))throw Error('仍有便签恢复记录，请先导出并核对');
   await clearPersonalCache({storage,database,notesTable});
  }
  await new Promise(resolve=>{
   const panel=document.createElement('main');panel.style.cssText='padding:2rem;max-width:42rem;margin:auto;font:16px system-ui;line-height:1.6';
   const title=document.createElement('h1');title.textContent='登录尚未完成';
   const text=document.createElement('p');text.textContent=state.destructive?'本机替换中断，请导出副本；恢复后通过设置中的导入功能手动还原。':'本机数据已保留。请先导出恢复副本；如其他页面正在登录，请完成该页面后刷新。';
   const download=document.createElement('button');download.type='button';download.textContent='导出本机恢复副本';
   let downloaded=false;
   download.onclick=()=>{const record=records.filter(record=>record.transitionId===state.id&&record.originOwner===state.owner).at(-1);if(record){downloadLoginRecovery(record.snapshot);downloaded=true;}else text.textContent='尚未创建恢复副本，本机缓存仍然保留。';};
   panel.append(title,text,download);
   if(state.owner===null){
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent=state.destructive?'退出登录并手动导入副本':'取消登录并恢复游客数据';
    cancel.onclick=async()=>{
     cancel.disabled=true;
     try{
      if(state.destructive&&!downloaded)throw Error('请先导出本机恢复副本');
      const session=await fetch('/dtab/auth/session',{credentials:'same-origin',cache:'no-store',headers:{'X-Dtab-Client':'newtab-v1'}});
      if(session.status!==401){const body=await session.json();if(!session.ok||body.code!==200||typeof body.data?.csrfToken!=='string')throw Error('无法确认登录状态');
       const out=await fetch('/dtab/auth/logout',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Dtab-Client':'newtab-v1','X-Dtab-CSRF':body.data.csrfToken},body:'{}'});
       if(!out.ok)throw Error('退出登录失败');}
      if(storage.getItem(loginTransitionKey)!==marker)throw Error('登录状态已变化，请刷新');
      if(state.destructive)await clearInterruptedCache();
      storage.removeItem(loginTransitionKey);panel.remove();resolve();
     }catch(error){text.textContent=recoveryError(error,'恢复未完成，请检查网络后重试')+'；请保留本机数据。';cancel.disabled=false;}
    };panel.append(cancel);
   }
   else {
    const form=document.createElement('form');
    const user=document.createElement('input');user.name='username';user.autocomplete='username';user.placeholder='原账号用户名';user.required=true;
    const password=document.createElement('input');password.name='password';password.type='password';password.autocomplete='current-password';password.placeholder='原账号密码';password.required=true;
    const recover=document.createElement('button');recover.type='submit';recover.textContent=state.destructive?'登录原账号并手动导入副本':'登录原账号并恢复本机数据';
    form.append(user,password,recover);panel.append(form);
    form.onsubmit=async event=>{
     event.preventDefault();recover.disabled=true;
     try{
      if(state.destructive&&!downloaded)throw Error('请先导出本机恢复副本');
      const response=await fetch('/dtab/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Dtab-Client':'newtab-v1'},body:JSON.stringify({username:user.value,password:password.value})});
      const body=await response.json();password.value='';
      if(!response.ok||body.code!==200||body.data?.user?.userId!==state.owner)throw Error('请使用原缓存所属账号登录');
      const cacheOwner=storage.getItem('ddli2331-cache-owner');
      if(storage.getItem(loginTransitionKey)!==marker||!state.destructive&&cacheOwner!==state.owner)throw Error('本机身份已变化，请刷新');
      if(state.destructive)await clearInterruptedCache();
      if(state.destructive||cacheOwner===null)storage.setItem('ddli2331-cache-owner',state.owner);
      storage.removeItem(loginTransitionKey);panel.remove();resolve();
     }catch(error){text.textContent=recoveryError(error,'恢复未完成，请检查网络后重试')+'；请保留本机数据和恢复副本。';recover.disabled=false;}
    };
   }
   document.body.replaceChildren(panel);download.focus();
  });
 }
}

export function createLoginRecoveryComponent(h){
 return {
  props:{identity:String},
  data(){return {state:'loading',records:[],error:'',generation:0}},
  mounted(){this.load();},beforeUnmount(){this.generation++;},
  watch:{identity(){this.records=[];this.load();}},
  methods:{
   async check(identity){const {profileRequest}=await import('./account-profile.mjs');await profileRequest(identity,'read');},
   async load(){
    const generation=++this.generation,identity=this.identity;this.state='loading';this.records=[];this.error='';
    try{
     await this.check(identity);
     const {default:database}=await import('/chunks/indexdb-WNwWzq2q.js');
     const records=await database.get('ddli2331-login-recovery-v1')||[];
     if(!Array.isArray(records))throw Error('本机恢复副本格式异常');
     await this.check(identity);if(generation!==this.generation||identity!==this.identity)return;
     this.records=records.filter(record=>record?.owner===identity&&record.snapshot?.desktop&&record.snapshot?.apps);
     this.state='ready';
    }catch(error){if(generation===this.generation){this.state='error';this.error=recoveryError(error,'读取恢复副本失败，请重试');}}
   },
   async download(record){
    const generation=this.generation,identity=this.identity;
    try{await this.check(identity);if(generation!==this.generation||identity!==this.identity||record.owner!==identity)throw Error('账号已切换');
     downloadLoginRecovery(record.snapshot);await this.check(identity);
    }catch(error){if(generation===this.generation){this.error=recoveryError(error,'导出失败，请重试');}}
   }
  },
  render(){return h('section',{class:'setting-panel ddli-settings-card'},[
   h('h3',{class:'ddli-settings-card-title'},'登录前本机副本'),
   this.state==='loading'?h('p',{role:'status'},'正在读取…'):null,
   this.state==='ready'&&!this.records.length?h('p',{class:'ddli-settings-card-desc'},'暂无本账号的登录前副本'):null,
   ...this.records.map(record=>h('div',{class:'ddli-settings-actions'},[
    h('span',{class:'ddli-settings-card-desc'},new Date(record.createdAt).toLocaleString()),
    h('button',{type:'button',class:'ddli-settings-action',onClick:()=>this.download(record)},'导出登录前副本')])),
   this.error?h('p',{role:'alert'},this.error):null,
   this.state==='error'?h('button',{type:'button',class:'ddli-settings-action',onClick:this.load},'重试'):null
  ]);}
 };
}
