// Coordinates native UI actions; dependencies use the original stores/renderers.
export function createHistoryController({bridge,flush,capture,confirm,refresh,randomUUID=()=>crypto.randomUUID()}){
 let busy=false,finished=false;
 async function run(task){
  if(busy||finished)throw Error('历史操作尚未完成，请等待或重新打开页面');
  busy=true;try{return await task();}finally{busy=false;}
 }
 const stable=value=>{if(typeof value!=='string')throw Error('无法核对当前编辑内容');return value;};
 return {
  list:()=>run(()=>bridge.history('list')),
  create:(label='')=>run(async()=>{
   await flush();
   const before=stable(await capture());
   const value=await bridge.history('create',{requestId:randomUUID(),label});
   // Creation does not discard subsequent edits. Tell the user if it raced one.
   return {...value,changedDuringSave:stable(await capture())!==before};
  }),
  restore:snapshotId=>run(async()=>{
   await flush();
   const before=stable(await capture());
   const preview=await bridge.history('preview',{snapshotId});
   if(stable(await capture())!==before)throw Error('预览期间内容已改变，请重新预览');
   const selected=await confirm(structuredClone(preview));
   if(selected===null||selected===false)return {cancelled:true};
   if(!Array.isArray(selected)||!selected.length||new Set(selected).size!==selected.length||selected.some(s=>!['desktop','notes','todos'].includes(s)))throw Error('请选择要恢复的内容');
   if(stable(await capture())!==before)throw Error('确认期间内容已改变，请重新预览');
   // Flush queued saves once more; never overwrite edits made while confirming.
   await flush();
   if(stable(await capture())!==before)throw Error('确认期间内容已改变，请重新预览');
   const result=await bridge.history('restore',{requestId:randomUUID(),snapshotId,scopes:[...selected],expected:preview.expected},preview.userId);
   finished=true; // A refresh failure cannot make the restore button repeat a commit.
   await refresh({result,scopes:[...selected],before});
   return {cancelled:false,...result};
  }),
 };
}

// Logout must not revoke the session and clear the only copy of a pending edit.
// All network flushes happen BEFORE bridge.logout enters its transition queue.
export function createLogoutController({initialize,capture,persistNotes,persistTodos,flushConfig,probe,flushV2,hasLegacyChanges,saveLegacy,verifyCache,logout}){
 let busy=false;
 const failed=error=>Object.assign(Error('退出前同步未完成，请保留当前页面，待同步完成后重试。'),{code:'DDLI_LOGOUT_SAVE_PENDING',cause:error});
 return async(complete=logout)=>{
  if(busy)throw Error('退出操作尚未完成，请稍候');
  busy=true;
  try{
   let before,legacy;
   try{
    await initialize();before=await capture();if(typeof before!=='string')throw Error('无法核对当前内容');
    await persistNotes();await persistTodos();await flushConfig();
    legacy=await probe();if(legacy!==true&&legacy!==false)throw Error('无法确认便签同步模式');
    if(legacy){if(await hasLegacyChanges())await saveLegacy();}else await flushV2();
    await flushConfig();
    await verifyCache({legacy});
    if(await capture()!==before)throw Error('退出期间内容有变化，请重新操作');
   }catch(error){throw failed(error);}
   // No server writes here: bridge has entered its transition queue. Check
   // the local data again immediately before revoking the server session.
   const beforeRevoke=async()=>{try{await verifyCache({legacy});if(await capture()!==before)throw Error('退出期间内容有变化，请重新操作');}catch(error){throw failed(error);}};
   return await complete({beforeRevoke});
  }finally{busy=false;}
 };
}
