import {nativeBridge} from './native-bridge.mjs';
import {createHistoryController,createLogoutController} from './history-controller.mjs';
import {hasPendingNotesCheckpoints} from './personal-cache.mjs';
import {listLocalSnapshots,recordLocalSnapshot,deleteLocalSnapshot} from './sync-local.mjs';
import {captureNativeChoice} from './login-selection.mjs';
import {FLUSH_CONFIG} from '/chunks/save_config-C9LmUyD5.js';
import {useNotesStore} from '/chunks/store-CuC1e9UV.js';
import {appStoreNotes} from '/chunks/indexdbAppStore-DQsLbYMY.js';
import {u as useTodoStore} from '/chunks/store-s8m-GpnK.js';
import {a as useBase,b as useNav} from '/chunks/stocksCache-Bg9B71aN.js';
import {flushNotesForHistory} from '/chunks/sync-c56rjk-T.js';
import {L as messageBox,ai as loading} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {I as node} from '/chunks/vendor-vue-Nq1w0RH7.js';
const notes=useNotesStore(),todos=useTodoStore(),base=useBase(),nav=useNav();
const plain=value=>JSON.parse(JSON.stringify(value));
async function initialize(){await notes.init();await todos.init();}
function content(){return plain({baseConfig:base.value,navConfig:nav.value,notes:notes.getPlainList(),todo:todos.getPlainList(),todoFolder:todos.getPlainFolders()});}
const noteSignature=rows=>JSON.stringify(rows.filter(row=>row&&row.id!=='__itabNotesMeta__'&&row.id!=='__aitabNotesMeta__'&&row._meta!=='sync'&&!row.deleted)
 .map(row=>({id:String(row.id),title:row.title||'',content:row.content??'',fixed:!!row.fixed}))
 .sort((a,b)=>a.id.localeCompare(b.id)));
function logoutContent(){const data=content();data.notes=JSON.parse(noteSignature(data.notes));return JSON.stringify(data);}
const logoutController=createLogoutController({
 initialize,capture:logoutContent,persistNotes:async()=>{await notes.persistNow();},persistTodos:async()=>{await todos.persistNow();},
 flushConfig:FLUSH_CONFIG,probe:async()=>{const result=await nativeBridge.request('/aitab/notes/sync',{probe:true});return result.data.empty;},
 flushV2:flushNotesForHistory,hasLegacyChanges:()=>notes.collectPushItems().length>0,
 saveLegacy:async()=>{await nativeBridge.request('/aitab/update',{notes:content().notes.map(row=>({...row,id:String(row.id)}))});},
 verifyCache:async({legacy})=>{
  const rows=await appStoreNotes.toArray();
  if(hasPendingNotesCheckpoints(localStorage))throw Error('仍有便签未保存到本机');
  if(legacy){if(noteSignature(rows)!==noteSignature(notes.getPlainList()))throw Error('另一页面的便签尚未同步');}
  else if(rows.some(row=>row?.is_dirty)||notes.collectPushItems().length)throw Error('仍有便签未上传');
 },
 logout:options=>nativeBridge.logout(options),
});
export async function logoutWithPendingSaves(){
 const mask=loading.service({lock:true,text:'正在保存并退出',background:'rgba(0,0,0,0.7)'});
 try{return await logoutController();}finally{mask.close();}
}
export async function deleteAccountWithPendingSaves(identity,currentPassword){
 if(!identity||!currentPassword)throw Error('请输入当前密码以确认注销');
 const mask=loading.service({lock:true,text:'正在注销账号',background:'rgba(0,0,0,0.7)'});
 try{return await logoutController(options=>nativeBridge.logout({...options,deletion:{identity,currentPassword}}));}
 finally{mask.close();}
}
let lastSavedContent;
async function flush(){
 await initialize();await FLUSH_CONFIG();
 const probe=await nativeBridge.request('/aitab/notes/sync',{probe:true});
 if(probe.data.empty===false)await flushNotesForHistory();
 else if(probe.data.empty!==true)throw Error('无法确认便签同步模式');
 await notes.persistLocalOnly();await todos.persistNow();
 const data=content();
 if(!probe.data.empty)delete data.notes;
 for(const key of ['notes','todo','todoFolder'])if(data[key])data[key]=data[key].map(row=>({...row,id:String(row.id)}));
 const serialized=JSON.stringify(data);
 if(serialized!==lastSavedContent){await nativeBridge.request('/aitab/update',data);lastSavedContent=serialized;}
 await FLUSH_CONFIG();
}
async function confirm(preview){
 const selected=new Set(['desktop','notes','todos']);
 const summary=preview.summary;
 const message=node('div',null,[node('p',null,'恢复前会保存当前内容；每账号保留最近 10 个云端恢复点。'),
  ...[['desktop','桌面（'+summary.groups+' 个分组）'],['notes','便签（'+summary.notes+' 条）'],['todos','待办（'+summary.todos+' 条）']].map(([key,label])=>
   node('label',{style:'display:block;margin:12px 0'},[node('input',{type:'checkbox',checked:true,onChange:event=>event.target.checked?selected.add(key):selected.delete(key)}),' '+label]))]);
 try{await messageBox.confirm(message,'选择恢复内容',{confirmButtonText:'确认恢复',cancelButtonText:'取消',closeOnClickModal:false,closeOnPressEscape:false});return [...selected];}
 catch(error){if(error==='cancel'||error==='close')return null;throw error;}
}
const controller=createHistoryController({bridge:nativeBridge,flush,capture:async()=>{await initialize();return JSON.stringify(content());},confirm,
 refresh:async({result,before})=>{
  if(JSON.stringify(content())!==before)throw Error('恢复已提交，但页面又有编辑；请先保留编辑内容，不要继续保存');
  const state=await nativeBridge.refreshAfterHistory(result.userId);
  if(state.notesV2)await flushNotesForHistory();
  await notes.persistLocalOnly();await todos.persistNow();
  location.reload();
 }});
export async function listHistory(){return controller.list();}
export async function createHistoryPoint(){
 const mask=loading.service({lock:true,text:'保存历史恢复点',background:'rgba(0,0,0,0.7)'});
 let result;
 try{result=await controller.create();}finally{mask.close();}
 if(result.changedDuringSave)await messageBox.alert('恢复点已保存，但保存期间页面又有编辑；新编辑不一定包含在这个恢复点中。请等同步完成后，再手动保存一个恢复点。','恢复点已保存',{type:'warning',confirmButtonText:'知道了'}).catch(()=>{});
 return result;
}
export async function restoreHistoryPoint(id){return controller.restore(id);}
export async function listLocalHistory(){return listLocalSnapshots();}
export async function restoreLocalHistory(id){
 const rows=await listLocalSnapshots(),row=rows.find(value=>value.id===id);
 if(!row)throw Error('本机恢复点不存在或属于其他账号');
 try{await messageBox.confirm('恢复后会同步至云端；将先保留当前本机副本。','恢复本机历史',{type:'warning',confirmButtonText:'恢复',cancelButtonText:'取消'});}
 catch(error){if(error==='cancel'||error==='close')return;throw error;}
 await recordLocalSnapshot(await captureNativeChoice());
 await nativeBridge.restoreLocal(row.snapshot);
}
export async function deleteLocalHistory(id){
 try{await messageBox.confirm('删除这个本机恢复点？','本机历史',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});}
 catch(error){if(error==='cancel'||error==='close')return;throw error;}
 await deleteLocalSnapshot(id);
}
const historyMessages=new Set(['历史操作尚未完成，请等待或重新打开页面','无法核对当前编辑内容','预览期间内容已改变，请重新预览','请选择要恢复的内容','确认期间内容已改变，请重新预览','恢复已提交，但页面又有编辑；请先保留编辑内容，不要继续保存','本机恢复点不存在或属于其他账号','账号已切换']);
export async function historyError(error){await messageBox.alert(historyMessages.has(error?.message)?error.message:'历史操作未完成，请保留当前页面后核对','历史操作未完成',{type:'error',confirmButtonText:'知道了'}).catch(()=>{});}
