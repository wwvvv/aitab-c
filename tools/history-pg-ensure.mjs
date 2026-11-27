// Minimal state transition, with resource-specific validation and I/O injected.
// It can start only the already-inspected immutable container ID, never create,
// recreate, restart, stop, migrate or change Docker restart policies.
const fail=code=>{throw Object.assign(Error(code),{code});};
export async function ensureCheckedPgRunning({inspectResources,validateResources,startById,waitReady}){
 for(const fn of [inspectResources,validateResources,startById,waitReady])
  if(typeof fn!=='function')fail('HISTORY_ENSURE_ARGUMENT_INVALID');
 let startRequested=false;
 try{
  const first=await inspectResources(),id=first?.pg?.Id;
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))fail('HISTORY_PG_ID_INVALID');
  const initial=validateResources(first,{allowStopped:true});
  if(!['running','exited'].includes(initial?.state))fail('HISTORY_PG_STATE_INVALID');
  if(initial.state==='exited'){
   // Recheck identity, mount, network and state immediately before any start.
   const again=await inspectResources(),checked=validateResources(again,{allowStopped:true});
   if(again?.pg?.Id!==id)fail('HISTORY_PG_ID_CHANGED');
   if(!['running','exited'].includes(checked?.state))fail('HISTORY_PG_STATE_INVALID');
   // Another operator may already have started it; do not restart it.
   if(checked.state==='exited'){startRequested=true;await startById(id);}
  }
  const after=await inspectResources();
  if(after?.pg?.Id!==id)fail('HISTORY_PG_ID_CHANGED');
  const resource=validateResources(after);
  if(resource?.state!=='running')fail('HISTORY_PG_NOT_RUNNING');
  const database=await waitReady();
  return {resource,database,sharedPgStartRequested:startRequested};
 }catch(error){
  // A failed/timed-out docker start may still have started the shared PG.
  // Tell the caller not to assume it stayed stopped or try to roll it back.
  if(startRequested&&error&&typeof error==='object')error.sharedPgStartRequested=true;
  throw error;
 }
}
