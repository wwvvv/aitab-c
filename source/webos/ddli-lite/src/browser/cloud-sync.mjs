import {chooseLoginData,hasLocalSyncEdits,preserveBeforeCloud} from './login-selection.mjs';
import {comparableDesktop} from './sync-snapshot-change.mjs';
export const stableSync=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
// All methods run inside the bridge's account-bound queue. Notes retain their
// incremental protocol; this coordinator replaces them only after a decision.
export function createCloudSync({client,capture,apply,choose,check,owner,backup,localTimestamp=()=>0,confirmed=()=>{},pause=()=>{},resume=()=>{},recoverBaseline=async()=>null}){
 let baseline=null,state='idle',applied=false;
 const modulesOf=value=>({desktop:value.desktop,apps:value.apps,notes:value.notes});
 const accept=value=>{baseline=structuredClone(value);return baseline;};
 async function read(conditional=false){
  const value=await client.sync('read',conditional?baseline:undefined);await check();
  if(value.notModified){if(!baseline)throw Error('同步基线已丢失');return {...baseline,...value};}
  return value;
 }
 async function write(value,base=baseline){
  if(!base)throw Error('请先读取云端同步版本');
  const modules={};
  for(const key of ['desktop','apps','notes']){
   if(!Object.hasOwn(value,key))continue;
   const comparable=module=>stableSync(key==='desktop'?comparableDesktop(module):module);
   if(comparable(value[key])!==comparable(base[key]))modules[key]=value[key];
  }
  if(!Object.keys(modules).length)return base;
  const result=await client.sync('push',{requestId:crypto.randomUUID(),baseTimestamp:base.timestamp,baseDataHash:base.dataHash,expected:base.expected,modules,timestamp:Math.max(Date.now(),base.timestamp+1)});await check();
  return {...base,...modules,...result};
 }
 async function resolve({user,forcePrompt=false,first}={}){
  state='pulling';let remote=first;
  try{
   const local=await capture();let lastLocal=local;await check();
   forcePrompt=forcePrompt||Boolean(baseline&&hasLocalSyncEdits(local,baseline));
   const selected=await chooseLoginData({local,owner:owner(),user,localTimestamp:localTimestamp(),forcePrompt,
    read:async()=>{remote=remote||await read();const value=remote;remote=null;return value;},
    replace:async value=>{const current=await read();if(stableSync(current.expected)!==stableSync(value.expected))throw Object.assign(Error('云端数据已更新'),{status:409});return write(modulesOf(value),current);},
    choose:async options=>{state='awaiting-decision';return choose(options);},check,recapture:async()=>{lastLocal=await capture();return lastLocal;},pause});
   await check();if(hasLocalSyncEdits(await capture(),{...lastLocal,expected:selected.expected}))throw Error('本机内容已变化，请重新同步');
   await apply(selected);await check();accept(selected);applied=true;await confirmed(selected,true);state='ready';return selected;
  }catch(error){state=error.status===401?'idle':'paused';throw error;}
  finally{resume();}
 }
 return {
  seed(value,isApplied=true){accept(value);applied=isApplied;state='ready';return value;},
  clear(){baseline=null;applied=false;state='idle';},
  get baseline(){return baseline;},get state(){return state;},
  async pull(user){
   const paused=state==='paused'||state==='awaiting-decision';
   const remote=await read(Boolean(baseline)&&applied);
   if(!applied){
    state='pulling';
    try{
     const reference=await recoverBaseline(remote)||remote;
     pause(true);
     await preserveBeforeCloud({cloud:remote,reference,capture,backup,owner:owner(),user,check});
     await apply(remote);await check();accept(remote);applied=true;await confirmed(remote,true);state='ready';return remote;
    }catch(error){state='paused';throw error;}
    finally{resume();}
   }
   if(remote.notModified){
    if(paused)return resolve({user,first:remote,forcePrompt:true});
    state='ready';const local=await capture();await check();
    const modules={desktop:local.desktop,apps:{...baseline.apps,...local.apps}};
    if(!baseline.expected.notesEnabled){modules.notes=local.notes.filter(row=>row&&!row.deleted&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync');modules.apps.notes=modules.notes;}
    return this.push(modules,user);
   }
   return resolve({user,first:remote,forcePrompt:paused});
  },
  resolve,
  async refreshNotes(){
   if(!baseline)return;
   const remote=await read();
   if(remote.moduleHashes.desktop===baseline.moduleHashes.desktop&&remote.moduleHashes.apps===baseline.moduleHashes.apps){accept(remote);await confirmed(remote);}
  },
  async push(modules,user){
   if(!applied)return this.pull(user);
   if(state==='paused'||state==='awaiting-decision')return resolve({user,forcePrompt:true});
   state='saving';
   try{const value=await write(modules);accept(value);applied=true;await confirmed(value);state='ready';return value;}
   catch(error){if(error.status===409)return resolve({user,forcePrompt:true});state='paused';throw error;}
  }
 };
}
