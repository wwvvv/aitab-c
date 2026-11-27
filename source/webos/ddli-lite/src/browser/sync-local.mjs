import {stableSync} from './cloud-sync.mjs';
import {captureNativeChoice} from './login-selection.mjs';
import {hasSnapshotEdits} from './sync-snapshot-change.mjs';
import {installDesktopNotices} from './desktop-notices.mjs';

async function showSyncError(message){
 const {al:elementPlus}=await import('/chunks/vendor-element-plus-n6HoeMX0.js');
 elementPlus.ElMessage.error({message,showClose:true,duration:4500});
}
const historyKey='ddli2331-sync-history-v1',clockKey='ddli2331-sync-clock-v1';
export function localSyncTimestamp(storage=localStorage){
 try{const value=JSON.parse(storage.getItem(clockKey)||'null');return value?.owner===(storage.getItem('ddli2331-cache-owner')||null)&&Number.isSafeInteger(value.timestamp)?value.timestamp:0;}catch{return 0;}
}
export function setLocalSyncTimestamp(timestamp=Date.now(),storage=localStorage){storage.setItem(clockKey,JSON.stringify({owner:storage.getItem('ddli2331-cache-owner')||null,timestamp}));}
async function database(){return (await import('/chunks/indexdb-WNwWzq2q.js')).default;}
let tail=Promise.resolve();
export async function recordLocalSnapshot(snapshot,owner=localStorage.getItem('ddli2331-cache-owner'),confirmedDataHash){
 const save=async()=>{const db=await database(),rows=await db.get(historyKey)||[];
  if(!Array.isArray(rows))throw Error('本地同步历史格式异常');
  const own=rows.filter(row=>row.owner===owner);
  const latest=own.at(-1);
  if(latest&&stableSync(latest.snapshot)===stableSync(snapshot)){
   if(confirmedDataHash&&latest.confirmedDataHash!==confirmedDataHash){latest.confirmedDataHash=confirmedDataHash;await db.set(historyKey,rows);}
   return;
  }
  const row={id:crypto.randomUUID(),owner,timestamp:Date.now(),snapshot,...(confirmedDataHash?{confirmedDataHash}:{})};
  await db.set(historyKey,[...rows.filter(row=>row.owner!==owner),...own.slice(-20),row]);
  localStorage.setItem('ddli2331-sync-history-event',row.id);
 };
 const run=()=>navigator.locks?navigator.locks.request(historyKey,save):save();
 const job=tail.then(run,run);tail=job.catch(()=>{});return job;
}
export async function listLocalSnapshots(){const owner=localStorage.getItem('ddli2331-cache-owner'),rows=await (await database()).get(historyKey)||[];if(!Array.isArray(rows))throw Error('本地同步历史格式异常');return rows.filter(row=>row.owner===owner).reverse();}
export async function readConfirmedLocalSnapshot(remote){
 const owner=localStorage.getItem('ddli2331-cache-owner');
 if(!owner||!remote.dataHash)return null;
 const rows=await listLocalSnapshots();
 if(localStorage.getItem('ddli2331-cache-owner')!==owner)throw Error('账号已切换');
 const row=rows.find(value=>value.confirmedDataHash===remote.dataHash);
 return row?{...row.snapshot,expected:remote.expected}:null;
}
export async function deleteLocalSnapshot(id){
 const owner=localStorage.getItem('ddli2331-cache-owner');
 const remove=async()=>{const db=await database(),rows=await db.get(historyKey)||[];if(!Array.isArray(rows))throw Error('本地同步历史格式异常');
  if(localStorage.getItem('ddli2331-cache-owner')!==owner)throw Error('账号已切换');
  await db.set(historyKey,rows.filter(row=>row.owner!==owner||row.id!==id));localStorage.setItem('ddli2331-sync-history-event',crypto.randomUUID());};
 const run=()=>navigator.locks?navigator.locks.request(historyKey,remove):remove();
 const job=tail.then(run,run);tail=job.catch(()=>{});return job;
}
export function installCloudSync(bridge,{notify=showSyncError,installNotices=installDesktopNotices}={}){
 let timer=null,snapshotTimer=null,checking=false,previous=null,stopped=false;
 const stopNotices=installNotices();
 const lastNotice=new Map();
 const report=message=>{
  const now=Date.now(),last=lastNotice.get(message);
  if(last!==undefined&&now-last<60000)return;
  lastNotice.set(message,now);
  Promise.resolve(notify(message)).catch(error=>console.error('提示显示失败',error));
 };
 const check=async()=>{if(stopped||checking||document.visibilityState==='hidden'||!localStorage.getItem('token')||!navigator.onLine)return;
  checking=true;
  try{await bridge.syncCheck();}
  catch{report('同步暂停，请稍后重试。');}
  finally{checking=false;}
 };
 const trigger=()=>{clearTimeout(timer);timer=setTimeout(check,120);};
 const checkpoint=()=>{clearTimeout(snapshotTimer);snapshotTimer=setTimeout(async()=>{
  try{const snapshot=await captureNativeChoice();if(previous===null||stableSync(previous)!==stableSync(snapshot)){if(previous!==null&&hasSnapshotEdits(previous,snapshot))setLocalSyncTimestamp();await recordLocalSnapshot(snapshot);previous=snapshot;}}
  catch{report('本地恢复点未保存，请检查浏览器存储空间后重试，暂时不要清除浏览器数据。');}
 },500);};
 const saved=()=>{previous=null;checkpoint();};
 const dirty=()=>{try{setLocalSyncTimestamp();}catch{report('本地同步记录未保存，请检查浏览器存储空间后重试。');}checkpoint();};
 const failed=()=>{report('保存未完成，请先保留页面并重试。');};
 for(const event of ['focus','online','pageshow'])window.addEventListener(event,trigger);
 document.addEventListener('visibilitychange',trigger);
 for(const event of ['input','change','drop','pointerup'])document.addEventListener(event,checkpoint);
 window.addEventListener('ddli-sync-saved',saved);
 window.addEventListener('ddli-sync-dirty',dirty);
 window.addEventListener('ddli-sync-error',failed);
 const storage=event=>{if(event.key==='ddli2331-sync-history-event')trigger();};window.addEventListener('storage',storage);
 checkpoint();trigger();
 return ()=>{stopped=true;clearTimeout(timer);clearTimeout(snapshotTimer);stopNotices();for(const event of ['focus','online','pageshow'])window.removeEventListener(event,trigger);document.removeEventListener('visibilitychange',trigger);for(const event of ['input','change','drop','pointerup'])document.removeEventListener(event,checkpoint);window.removeEventListener('ddli-sync-saved',saved);window.removeEventListener('ddli-sync-dirty',dirty);window.removeEventListener('ddli-sync-error',failed);window.removeEventListener('storage',storage);};
}
