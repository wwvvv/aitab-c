import {createIdentityGuard,identityGuard} from './identity-guard.mjs';
import { createSessionClient } from './session-client.mjs';
import {preserveBeforeCloud,showLoginChoice,captureNativeChoice,saveLoginRecovery,withLoginTransition,markLoginTransitionDestructive,pauseLoginEditing,resumeLoginEditing} from './login-selection.mjs';
import {createCloudSync} from './cloud-sync.mjs';
import {localSyncTimestamp,setLocalSyncTimestamp,recordLocalSnapshot,readConfirmedLocalSnapshot} from './sync-local.mjs';
const bridgeRoutes=new Set(['/aitab/config','/aitab/update','/aitab/notes/sync','/aitab/notes/push']);
export function createNativeBridge({client = createSessionClient(), hydrate = async () => {}, clearCache = async () => {}, setNotesMode = async () => {}, rememberUser = () => {}, guard = createIdentityGuard(),requireLogoutPreflight=false,loginChoice=null,syncClock={read:()=>0,write:()=>{}}} = {}) {
  let desktop, apps, tail = Promise.resolve(), epoch=0, dataEpoch=0, transitioning=false, historyReloadRequired=false;
  const changed=()=>Object.assign(Error('账号正在切换，请等待完成后再操作'),{status:409,code:'DDLI_ACCOUNT_TRANSITION'});
  function enqueue(transition,task){
    if(transitioning)return Promise.reject(changed());
    if(transition){epoch++;transitioning=true;}
    const expected=epoch,check=()=>{if(expected!==epoch)throw changed();};
    const operation=tail.then(()=>{check();return task(check);}).finally(()=>{if(transition&&expected===epoch)transitioning=false;});
    tail=operation.catch(()=>{});return operation;
  }
  const fields = ['baseConfig','navConfig','unionConfig','notes','todo','todoFolder'];
  const result = data => ({code:200,msg:'ok',data});
  const snapshot = () => structuredClone({...desktop.desktop,...apps.apps});
  function accept(value){
    desktop={revision:value.expected.desktopRevision,desktop:value.desktop};
    apps={revision:value.expected.appsRevision,apps:value.apps,notesV2:value.expected.notesEnabled};
    return value;
  }
  async function verifySync(){const user=await client.refresh();guard.check(user);if(!user)throw Object.assign(Error('请先登录'),{status:401});}
  async function applyRemote(value){
    let notes;
    if(value.expected.notesEnabled){
      notes=await client.notes('sync',{since:0});
      if(notes.serverTime!==value.expected.notesCursor)throw Object.assign(Error('便签已更新，请重新同步'),{status:409});
    }
    await verifySync();await setNotesMode(value.expected.notesEnabled);
    const data=structuredClone({...value.desktop,...value.apps});if(notes)delete data.notes;
    // A decision/hydration invalidates payloads already queued against the old
    // content, without invalidating the operation applying the selected data.
    dataEpoch++;
    await hydrate(data,notes?{notes:notes.updates.filter(row=>!row.deleted),cursor:notes.serverTime}:undefined);
    accept(value);
  }
  const sync=createCloudSync({client,capture:()=>loginChoice?loginChoice.capture():Promise.resolve({desktop:desktop.desktop,apps:apps.apps,notes:apps.apps.notes}),
    apply:applyRemote,choose:options=>loginChoice.choose(options),check:verifySync,
    owner:()=>loginChoice?loginChoice.owner():client.user?.userId,localTimestamp:()=>syncClock.read(),
    pause:silent=>loginChoice?.pause?.(silent),resume:()=>loginChoice?.resume?.(),
    backup:(snapshot,owner,account)=>recordLocalSnapshot(snapshot,owner??account),
    recoverBaseline:value=>loginChoice?.baseline?.(value)??null,
    confirmed:async(value,applied)=>{accept(value);if(applied)await loginChoice?.confirm?.(value);syncClock.write(value.timestamp);}});
  async function load() {const value=await client.sync('read');accept(value);sync.seed(value,false);await setNotesMode(true);}
  function nativeUser(user) {
    const aitabAsyncTime=Object.fromEntries(fields.map(key=>[key,['baseConfig','navConfig'].includes(key)?desktop.revision+1:apps.revision+1]));
    const {itabAsyncTime:legacyTimestamp,...currentUser}=user;
    return {...currentUser,_id:user.userId,username:user.username,nickname:user.nickname || user.username,
      ddliDesktopRevision:desktop.revision,aitabAsyncTime};
  }
  async function execute(path, input = {}, check=()=>{}) {
    if (path === '/user/login' || path === '/user/register') {
      const run=async()=>{
        let authenticated=false,user,destructive=false;
        const owner=loginChoice?loginChoice.owner():null;
        try{
          if(path==='/user/register')await client.register(input.username,input.password);
          desktop=apps=undefined;sync.clear();
          user=await client.login(input.username,input.password);authenticated=true;
          guard.bind(user);historyReloadRequired=false;
          const verify=async()=>{check();const current=await client.refresh();check();guard.check(current);if(current?.userId!==user.userId)throw changed();};
          const cloud=await client.sync('read');await verify();
          if(loginChoice){
            loginChoice.pause?.(true);
            await preserveBeforeCloud({cloud,capture:loginChoice.capture,backup:loginChoice.backup,owner,user,check:verify});
          }
          if(loginChoice){loginChoice.markDestructive();destructive=true;}
          accept(cloud);sync.seed(cloud);
          await clearCache();await setNotesMode(typeof apps.notesV2==='boolean');
          await applyRemote(sync.baseline);rememberUser(user);
          await loginChoice?.confirm?.(sync.baseline);syncClock.write(sync.baseline.timestamp);
          return {...result(nativeUser(user)),token:'ddli-cookie-session'};
        }catch(error){
          if(destructive)error.ddliKeepLoginTransition=true;
          if(authenticated){
            if(client.user&&client.user.userId!==user.userId)error.ddliKeepLoginTransition=true;
            else try{await client.logout();guard.bind(null);if(owner!==null)error.ddliKeepLoginTransition=true;}catch{error.ddliKeepLoginTransition=true;}
          }
          throw error;
        }
      };
      return loginChoice?loginChoice.transition(run):run();
    }
    const user=await client.refresh(); check(); guard.check(user);
    if (!user) { desktop=apps=undefined; throw Object.assign(Error('请先登录'),{status:401}); }
    if(historyReloadRequired && ['/aitab/update','/aitab/notes/push'].includes(path))throw Error('历史恢复后请重新打开页面，再继续编辑');
    if (path === '/aitab/notes/sync' || path === '/aitab/notes/push') {
      const operation=path.endsWith('/push')?'push':'sync';
      const data=await client.notes(operation,input);check();
      if(operation==='push'){if(apps)apps.notesV2=true;await setNotesMode(true);await sync.refreshNotes();}
      return result(data);
    }
    if (path === '/user/info') { if(!desktop||!apps)await load(); return result(nativeUser(user)); }
    if (path === '/aitab/config') { if(!desktop||!apps)await load();if(loginChoice)await sync.pull(user);return result(snapshot()); }
    if (path === '/aitab/update') {
      if (!desktop || !apps) throw Error('请先加载账号数据');
      const keys=Object.keys(input);
      if (keys.some(k=>!fields.includes(k)&&k!=='saveType')) throw Error('尚未支持此配置类型');
      const modules={};
      if (keys.some(k=>['navConfig','baseConfig','unionConfig'].includes(k))) {
        const next={...desktop.desktop};
        for(const key of ['navConfig','baseConfig','unionConfig'])if(Object.hasOwn(input,key))next[key]=input[key];
        modules.desktop=next;
      }
      if (keys.some(k=>['notes','todo','todoFolder'].includes(k))) {
        const next={...apps.apps};
        for(const key of ['notes','todo','todoFolder'])if(Object.hasOwn(input,key))next[key]=input[key];
        modules.apps=next;
        if(Object.hasOwn(input,'notes'))modules.notes=input.notes;
      }
      accept(await sync.push(modules,user));
      return result({ddliDesktopRevision:desktop.revision});
    }
    if (path === '/user/update' && Object.keys(input).every(k=>k.startsWith('aitabAsyncTime.'))) {
      // Native timestamps are informational. Server revisions own conflict checks.
      return result({});
    }
    throw Error('此账号功能尚未开放');
  }
  return { handles:path=>path.startsWith('/user/') || bridgeRoutes.has(path),
    syncCheck() { return enqueue(false,async check=>{
      if(transitioning||historyReloadRequired)return;
      const user=await client.refresh();check();guard.check(user);if(!user)return;
      await sync.pull(user);check();
    }); },
    restoreLocal(snapshot) {return enqueue(false,async check=>{
      const user=await client.refresh();check();guard.check(user);if(!user)throw Object.assign(Error('请先登录'),{status:401});
      const before=await loginChoice.capture();await loginChoice.backup(before,user.userId);
      const current=await client.sync('read');check();sync.seed(current);
      const modules={desktop:snapshot.desktop,apps:{...current.apps,...snapshot.apps},notes:snapshot.notes};
      if(!current.expected.notesEnabled)modules.apps.notes=modules.notes;
      const value=await sync.push(modules,user);check();await applyRemote(value);
      return value;
    });},
    previewDesktop() { return enqueue(false,async check=>{
      const user=await client.refresh();check();guard.check(user);
      if(!user)throw Object.assign(Error('请先登录'),{status:401});
      if(!desktop)throw Error('请先加载账号数据');
      return structuredClone({userId:user.userId,revision:desktop.revision,desktop:desktop.desktop});
    }); },
    resetDesktop(selection,expected) { return enqueue(false,async check=>{
      if(historyReloadRequired)throw Error('历史恢复后请重新打开页面');
      const user=await client.refresh();check();guard.check(user);
      if(!user)throw Object.assign(Error('请先登录'),{status:401});
      if(!desktop || expected?.userId!==user.userId || expected.revision!==desktop.revision ||
        JSON.stringify(expected.desktop)!==JSON.stringify(desktop.desktop))throw Error('预览期间账号或桌面已有变化，请重新预览');
      try {
        const value=await client.resetDesktop(selection,expected.revision);check();
        const after=await client.refresh();check();guard.check(after);
        if(!after||after.userId!==user.userId)throw changed();
        // Apply only the desktop; notes/todo and their caches are not reset.
        await hydrate(structuredClone(Object.fromEntries(['baseConfig','navConfig','unionConfig'].filter(key=>Object.hasOwn(value.desktop,key)).map(key=>[key,value.desktop[key]]))));check();
        desktop=value;
        return result({ddliDesktopRevision:value.revision});
      } catch(error) { desktop=undefined;throw error; }
    }); },
    history(action,input={},expectedUserId) { return enqueue(false,async check=>{
      if(historyReloadRequired)throw Error('历史恢复后请重新打开页面');
      const user=await client.refresh();check();guard.check(user);
      if(!user)throw Object.assign(Error('请先登录'),{status:401});
      if(action==='restore' && expectedUserId!==user.userId)throw Error('预览期间账号已有变化，请重新预览');
      try {
        const value=await client.history(action,input);
        if(action==='restore'){historyReloadRequired=true;desktop=apps=undefined;}
        check();
        const after=await client.refresh();check();guard.check(after);
        if(!after||after.userId!==user.userId)throw changed();
        if(action==='restore'){
          // Old native stores must never re-save their pre-restore contents.
          // UI will refresh through the current sync path after flushing edits.
          historyReloadRequired=true;desktop=apps=undefined;
        }
        return {...structuredClone(value),userId:user.userId};
      }catch(error){
        if(action==='restore' && ![400,401,403,404,409,413,415].includes(error.status)){
          historyReloadRequired=true;desktop=apps=undefined;
        }
        throw error;
      }
    }); },
    refreshAfterHistory(expectedUserId) { return enqueue(false,async check=>{
      if(!historyReloadRequired)throw Error('没有待刷新的历史恢复');
      const user=await client.refresh();check();guard.check(user);
      if(!user||user.userId!==expectedUserId)throw changed();
      // Read current server documents, never the historical snapshot itself.
      const nextDesktop=await client.read('desktop');check();
      const nextApps=await client.read('apps');check();
      const after=await client.refresh();check();guard.check(after);
      if(!after||after.userId!==user.userId)throw changed();
      const data={...nextDesktop.desktop,...nextApps.apps};
      if(nextApps.notesV2===true)delete data.notes;
      await hydrate(structuredClone(data));check();
      desktop=nextDesktop;apps=nextApps;
      // Keep save barrier until page reload; V2 is pulled by its own sync store.
      return {userId:user.userId,notesV2:nextApps.notesV2===true};
    }); },
    component(path,options) { return enqueue(false,async check=>{
      const user=await client.refresh();check();guard.check(user);
      if(!user)throw Object.assign(Error('请先登录'),{status:401});
      const value=await client.component(path,options);check();guard.check(client.user);return value;
    }); },
    logout({beforeRevoke,deletion}={}) { return enqueue(true,async()=>{
      const user=await client.refresh();guard.check(user);
      if(deletion&&(!user||deletion.identity!==user.userId))throw changed();
      if(requireLogoutPreflight&&typeof beforeRevoke!=='function')throw Error('退出前尚未核对待保存内容');
      if(beforeRevoke!==undefined){
        if(typeof beforeRevoke!=='function')throw Error('无法核对待保存内容');
        await beforeRevoke();
        const after=await client.refresh();guard.check(after);
        if(!user?.userId||after?.userId!==user.userId)throw changed();
      }
      if(deletion)await client.deleteAccount(deletion.currentPassword);
      else await client.logout();
      guard.bind(null);desktop=apps=undefined;sync.clear();await clearCache();
    }); },
    request(path,input) {
      const expectedData=dataEpoch;
      return enqueue(path==='/user/login'||path==='/user/register',check=>{
        if(path==='/aitab/update'&&expectedData!==dataEpoch)throw Object.assign(Error('同步数据已更新，请刷新后继续编辑'),{code:'DDLI_SYNC_STALE_WRITE',status:409});
        return execute(path,input,check);
      });
    } };
}
export const nativeBridge = createNativeBridge({guard:identityGuard,requireLogoutPreflight:true,
 syncClock:{read:localSyncTimestamp,write:timestamp=>{setLocalSyncTimestamp(timestamp);window.dispatchEvent(new Event('ddli-sync-saved'));}},
 loginChoice:{capture:captureNativeChoice,backup:saveLoginRecovery,choose:showLoginChoice,transition:withLoginTransition,markDestructive:markLoginTransitionDestructive,pause:pauseLoginEditing,resume:resumeLoginEditing,
  baseline:readConfirmedLocalSnapshot,
  confirm:async value=>{
   const owner=localStorage.getItem('ddli2331-cache-owner'),snapshot=await captureNativeChoice();
   if(localStorage.getItem('ddli2331-cache-owner')!==owner)throw Error('账号已切换');
   await recordLocalSnapshot(snapshot,owner,value.dataHash);
  },
  owner:()=>{const owner=localStorage.getItem('ddli2331-cache-owner');if(!owner&&localStorage.getItem('token'))throw Error('无法确认本机缓存所属账号，请先导出并核对数据');return owner;}},
 setNotesMode:async enabled=>{
 const {B:mode}=await import('/chunks/stocksCache-Bg9B71aN.js');
 mode.enableV2=enabled;
 if(enabled)localStorage.setItem('notesEnableV2','true');else localStorage.removeItem('notesEnableV2');
},rememberUser:user=>localStorage.setItem('ddli2331-cache-owner',user.userId),clearCache:async()=>{
 const {clearPersonalCache}=await import('./personal-cache.mjs');
 const {default:database}=await import('/chunks/indexdb-WNwWzq2q.js');
 const {appStoreNotes:notesTable}=await import('/chunks/indexdbAppStore-DQsLbYMY.js');
 await clearPersonalCache({storage:localStorage,database,notesTable});
},hydrate:async(data,remoteNotes)=>{
  const {w:apply} = await import('/chunks/public-api-DXJvg-5P.js');
  await apply(data);
  if(remoteNotes){
    const {useNotesStore}=await import('/chunks/store-CuC1e9UV.js');
    const notes=useNotesStore();await notes.init();
    notes.runSilent(()=>{notes.resetLocalNotes(remoteNotes.notes);notes.setLastSyncSince(remoteNotes.cursor);});
    await notes.persistLocalOnly();
  }
  const {A:nextTick}=await import('/chunks/vendor-vue-Nq1w0RH7.js');await nextTick();
  // The original theme/layout controller normalizes preferences in its next frame.
  // Record the acknowledged cache only after those writes have flushed.
  await new Promise(resolve=>requestAnimationFrame(resolve));await nextTick();
}});





