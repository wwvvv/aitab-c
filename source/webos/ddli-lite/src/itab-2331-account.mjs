import {createHash} from 'node:crypto';
export const accountModulePath='/chunks/account-5-zCwDl6.js';
export const backupModulePath='/chunks/backup-BCGNMKgB.js';
function replaceOnce(source,before,after){if(source.split(before).length!==2)throw Error('ITAB_ACCOUNT_SEAM_CHANGED');return source.replace(before,after);}
export function adaptItabAccountModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='c787881ea40e1c5256b9fbca1386a7bf95485823c11c080fd5c809886728ce57')throw Error('ITAB_ACCOUNT_MODULE_CHANGED');
 const original=bytes.toString(),iconStart=original.indexOf('var Ce=me("outline","user-x"');
 const userX=original.slice(original.lastIndexOf('/**',iconStart),original.indexOf(';',iconStart)+1);
 return Buffer.from(`import {y as M} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {u as useUser} from '/chunks/stocksCache-Bg9B71aN.js';
import {L as messageBox,e as ElButton,a as ElInput,_ as Upload,n as Popover,h as Dialog,f as Form,u as FormItem} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {I as UserIcon} from './IconUser-MljoVcLR.js';
import {U as Avatar} from './user-avatar-CbsLe7mM.js';
import {I as Dots} from './IconDots-mNt-V6JF.js';
import {I as Pencil} from './IconPencil-DFsPvpeh.js';
import {createProfileComponent} from '/ddli.cn/account-profile.mjs';
import Backup from './backup-BCGNMKgB.js';
import {c as me} from './tailwind--D9w5F5t.js';
${userX}
const Profile=createProfileComponent(M,ElButton,ElInput,{Upload,Popover,Avatar,Dots,Pencil,Dialog,Form,FormItem,UserIcon,UserX:Ce,messageBox});
export default {
 setup(){return {user:useUser()}},
 data(){return {loggingOut:false,error:''}},
 methods:{
  async logout(){
   if(this.loggingOut)return;
   try{await messageBox.confirm('退出后清除本机个人缓存，服务端数据保留。','退出登录',{confirmButtonText:'退出登录',cancelButtonText:'取消',type:'warning'})}catch{return}
   this.loggingOut=true;this.error='';
   try{const {logoutWithPendingSaves}=await import('/ddli.cn/history-ui.mjs');await logoutWithPendingSaves();location.reload()}
   catch(error){this.error=error.message||'退出未完成，请重试';this.loggingOut=false}
  },
 },
 render(){
  if(!this.user?._id)return null;
  return M('div',{class:'account-card'},[
   this.error?M('p',{role:'alert',class:'ddli-settings-card-desc'},this.error):null,
   M(Profile,{key:this.user._id,identity:this.user._id,onUpdated:user=>{Object.assign(this.user,user,{_id:user.userId})}}),
   M(Backup,{embedded:true}),
   M('div',{class:'setting-panel ddli-account-logout'},[M(ElButton,{text:true,type:'danger',disabled:this.loggingOut,onClick:this.logout},()=>this.loggingOut?'正在保存…':'退出登录')])
  ]);
 }
};
`);
}
export function adaptItabBackupModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='7968a0424c70a87b81644f506e8895d53f222afd6b1750cb54e67ecb9592644d')throw Error('ITAB_BACKUP_MODULE_CHANGED');
 let source=bytes.toString();
 // A manual point must exist even when ordinary sync has no changed modules.
 source=replaceOnce(source,'const s=l.service({lock:!0,text:"数据同步中",background:"rgba(0, 0, 0, 0.7)"});setTimeout(()=>{s.close()},500),"backup"==a?_(null,100,"manua"):p(','if("backup"===a)return ddliCreateHistory().then(result=>{if(typeof ddliLast!==\"undefined\")ddliLast.value=result.createdAt;return result}).catch(ddliHistoryError);const s=l.service({lock:!0,text:"数据同步中",background:"rgba(0, 0, 0, 0.7)"});setTimeout(()=>{s.close()},500),p(');
 source=replaceOnce(source,'import{SAVE_CONFIG as _}from"./save_config-C9LmUyD5.js";','');
 const begin=source.indexOf('function p(){v()'),end=source.indexOf('return p(),b(),(e,l)=>',begin);
 if(begin<0||end<begin)throw Error('ITAB_HISTORY_SEAM_CHANGED');
 source=source.slice(0,begin)+`async function ddliReadHistory(){const data=await ddliListHistory();i.value=data.snapshots.map(row=>({...row,_id:row.snapshotId,createTime:row.createdAt}));n.value=i.value[0]?.createTime??null;}
 async function p(){if(!v()||u.value)return;u.value=true;try{await ddliReadHistory()}catch(error){await ddliHistoryError(error)}finally{u.value=false}}
 async function b(){try{r.value=(await ddliListLocalHistory()).map(row=>({...row,ct:row.timestamp}))}catch(error){await ddliHistoryError(error)}}
 function v(){return!!U.get("token")}
 async function L(id){if(u.value)return;u.value=true;try{await ddliRestoreHistory(id)}catch(error){await ddliHistoryError(error)}finally{u.value=false}}
 async function ddliCreate(){if(u.value)return;u.value=true;try{await ddliCreateHistory();await ddliReadHistory()}catch(error){await ddliHistoryError(error)}finally{u.value=false}}
 `+source.slice(end);
 source=replaceOnce(source,'t.confirm("将本地数据备份到云端?","备份数据",{center:!0,type:"warning"}).then(()=>{_(null,100,"manua"),setTimeout(()=>{p()},200)})','void ddliCreate()');
 source=replaceOnce(source,'x("span",{onClick:l[0]||(l[0]=e=>{void ddliCreate()}),class:"d-pointer d-main"},[x("i",Z,[T(w(X))]),l[2]||(l[2]=C("立即备份 "))])','x("button",{type:"button",disabled:u.value,"aria-busy":u.value,onClick:l[0]||(l[0]=e=>{void ddliCreate()}),class:"ddli-settings-action ddli-settings-action-sm ddli-settings-primary",style:{opacity:u.value?0.5:1,cursor:u.value?"wait":"pointer"}},[x("i",Z,[T(w(X))]),l[2]||(l[2]=C("立即备份 "))],12,["disabled","aria-busy"])');
 source=replaceOnce(source,'x("span",{class:"d-main d-pointer d-hover",onClick:a=>L(e._id)},[x("i",le,[T(w(z))]),l[4]||(l[4]=C("从此节点恢复 "))],8,te)','x("button",{type:"button",disabled:u.value,"aria-busy":u.value,class:"ddli-settings-action ddli-settings-action-sm",onClick:a=>L(e._id),style:{opacity:u.value?0.5:1,cursor:u.value?"wait":"pointer"}},[x("i",le,[T(w(z))]),l[4]||(l[4]=C("从此节点恢复 "))],12,["onClick","disabled","aria-busy"])');
 source=replaceOnce(source,'data:[{name:"云端历史备份",id:"cloud"},{name:"本机历史备份",id:"local"}]','data:[{name:"云端恢复点",id:"cloud"},{name:"本机历史",id:"local"}]');
 source=replaceOnce(source,'onClick:a=>{return s=e.ct,void t.confirm("此操作将会覆盖本地数据, 是否继续?","恢复数据",{center:!0,type:"warning"}).then(()=>{let e=r.value.find(e=>e.ct===s);f(E(e.data)),o({showClose:!0,message:"恢复成功",type:"success"})});var s}','onClick:()=>ddliRestoreLocalHistory(e.id).catch(ddliHistoryError)');
 source=replaceOnce(source,'onClick:a=>{return s=e.ct,void t.confirm("此操作将会删除本地历史备份数据, 是否继续?","删除数据",{center:!0,type:"warning"}).then(()=>{let e=r.value.findIndex(e=>e.ct===s);r.value.splice(e,1),S.set("configHistory",E(r.value))});var s}','onClick:()=>ddliDeleteLocalHistory(e.id).then(b).catch(ddliHistoryError)');
 source=replaceOnce(source,'x("i",{onClick:a=>P(e._id),title:"删除当前备份",class:"ml5 d-icon f16 d-pointer d-hover",style:{"vertical-align":"-3px"}},[T(w($))],8,oe)','D("",!0)');
 source=source.replace('我们为您保留云端和本机各5个备份节点，云端历史备份需要登录后手动备份','自动保留10个云端恢复点，本机保留当前及最近20个历史节点').replace('数据修复请联系开发者微信：xdlumia','恢复后会同步至云端，恢复前会保存当前内容').replace('云端历史备份节点','云端恢复点');
 source=source.replaceAll('立即备份','保存恢复点');
 source=replaceOnce(source,'"上次备份时间："+V(w(m)(n.value,"YYYY年MM月DD日 HH:mm:ss"))','"上次备份时间："+(n.value?V(w(m)(n.value,"YYYY年MM月DD日 HH:mm:ss")):"暂无")');
 source=replaceOnce(source,'__name:"backup",setup(a){const t=O()','__name:"backup",props:{embedded:Boolean},setup(a){const ddliLast=ddliRef(null);if(U.get("token"))ddliListHistory().then(({snapshots})=>{if(!ddliLast.value)ddliLast.value=snapshots[0]?.createdAt??null}).catch(ddliHistoryError);const t=O()');
 source=replaceOnce(source,'backupVisible:!1,exportVisible:!1,exportCheck:','backupVisible:!1,exportVisible:!1,recoveryVisible:!1,exportCheck:');
 const panelBegin=source.indexOf('x("p",{class:"setting-panel lh24 my-5",onClick:a[0]||(a[0]=e=>E("async"))}');
 const panelEnd=source.indexOf('w(A).backupVisible?',panelBegin);
 if(panelBegin<0||panelEnd<panelBegin)throw Error('ITAB_BACKUP_PANEL_SEAM_CHANGED');
 source=source.slice(0,panelBegin)+`
 x("div",{class:"setting-panel ddli-backup-group my-5"},[x("button",{type:"button",onClick:a[0]||(a[0]=()=>{if(!U.get("token"))return E("async");ddliConfirm.confirm("云端数据将覆盖本机对应内容。","同步到本地",{type:"warning",confirmButtonText:"同步",cancelButtonText:"取消"}).then(()=>E("async"),()=>{})})},"同步到本地")]),
 ddliLast.value?x("p",{class:"setting-li-sub"},"上次备份："+V(w(m)(ddliLast.value,"YYYY-MM-DD HH:mm:ss")),1):D("",!0),
 x("div",{class:"setting-panel ddli-backup-group"},[
  x("button",{type:"button",onClick:a[1]||(a[1]=()=>E("backup"))},"立即备份"),
  x("button",{type:"button",onClick:Y},"恢复历史数据"),
  !e.embedded&&w(t)._id?x("button",{type:"button","aria-expanded":w(A).recoveryVisible,onClick:()=>w(A).recoveryVisible=!w(A).recoveryVisible},"登录前本机副本",8,["aria-expanded"]):D("",!0)]),
 !e.embedded&&w(t)._id&&w(A).recoveryVisible?(g(),y(ddliRecovery,{key:"login-recovery",identity:w(t)._id},null,8,["identity"])):D("",!0),
 x("div",{class:"setting-panel ddli-backup-group mt-5"},[
  x("button",{type:"button",onClick:a[2]||(a[2]=()=>w(A).exportVisible=!0)},"导出本地数据"),
  T(w(i),{action:"/","show-file-list":!1,multiple:!1,"auto-upload":!1,"on-change":R,class:"backup-import"},{default:h(()=>[x("span",null,"导入备份数据")]),_:1})]),`+source.slice(panelEnd);
 if(source.split('itabAsyncTime').length!==4)throw Error('ITAB_BACKUP_TIMESTAMP_SEAM_CHANGED');
 source=source.replaceAll('itabAsyncTime','aitabAsyncTime');
 return Buffer.from(`import {y as ddliH,r as ddliRef} from '/chunks/vendor-vue-Nq1w0RH7.js';\nimport {L as ddliConfirm} from '/chunks/vendor-element-plus-n6HoeMX0.js';\nimport {createLoginRecoveryComponent} from '/ddli.cn/login-selection.mjs';\nimport {listHistory as ddliListHistory,createHistoryPoint as ddliCreateHistory,restoreHistoryPoint as ddliRestoreHistory,historyError as ddliHistoryError,listLocalHistory as ddliListLocalHistory,restoreLocalHistory as ddliRestoreLocalHistory,deleteLocalHistory as ddliDeleteLocalHistory} from '/ddli.cn/history-ui.mjs';\nconst ddliRecovery=createLoginRecoveryComponent(ddliH);\n`+source);
}
