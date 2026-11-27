import {W as h,F as Fragment} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {u as useUserInfo,b as useNavConfig,a3 as appWindows} from '/chunks/stocksCache-Bg9B71aN.js';
import {al as messages} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {externalIframeComponents,resolveAppFrame} from '/ddli.cn/external-iframe-components.mjs';
import {appCenterCatalogState,loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';
import {createGateController,readCookieSession} from '/ddli.cn/app-login-logic.mjs';

const resumeKey='ddli-open-app-after-login';
function findInstance(rows,component,id){
 for(const row of rows||[]){
  if(row?.id===id&&row.component===component)return row;
  if(Array.isArray(row?.children)){const found=findInstance(row.children,component,id);if(found)return found;}
 }
 return null;
}

export async function resumeAppAfterLogin(user){
 const raw=sessionStorage.getItem(resumeKey);
 if(!raw)return;
 sessionStorage.removeItem(resumeKey);
 if(!user||window.__aitab_is_new_window_standalone__)return;
 try{
  const {component,id,isEdit}=JSON.parse(raw);
  if(typeof component!=='string'||!/^[a-z][a-z0-9-]*$/i.test(component))return;
  const saved=id?findInstance(useNavConfig().value,component,id):null;
  if(saved){appWindows.setDialogApp(saved,isEdit===true);return;}
  const {widgets}=await loadAppCenterCatalog();
  const app=widgets.find(row=>row.component===component);
  if(app)appWindows.setDialogApp(app);
 }catch{messages.ElMessage.warning('应用未能打开，请重新点击应用');}
}

export default {
 name:'AiTabAppLoginGate',props:{row:Object,component:String,isEdit:Boolean,standalone:Boolean,onCancel:Function},
 data(){return {gate:{kind:'loading'},loginRequested:false};},
 computed:{identityHint(){return useUserInfo().value?._id||'';}},
 watch:{identityHint(){if(!this.loginRequested){if(this.gate.kind!=='free')this.gate={kind:'loading'};this.recheck?.();}},row(){if(!this.loginRequested){this.gate={kind:'loading'};this.recheck?.();}},component(){if(!this.loginRequested){this.gate={kind:'loading'};this.recheck?.();}}},
 mounted(){
  this.controller=createGateController({getApp:()=>({row:this.row,component:this.component}),external:externalIframeComponents,resolveFrame:resolveAppFrame,session:readCookieSession,
   loadCatalog:async()=>{await loadAppCenterCatalog({refresh:!appCenterCatalogState.loaded});return appCenterCatalogState.widgets;},update:value=>this.applyGate(value)});
  this.recheck=()=>{if(!this.loginRequested)return this.controller.refresh();};window.addEventListener('focus',this.recheck);this.timer=setInterval(this.recheck,2000);this.controller.start();
 },
 beforeUnmount(){this.disposed=true;clearInterval(this.timer);window.removeEventListener('focus',this.recheck);this.controller.stop();},
 methods:{
  applyGate(value){
   // The login cookie can exist while the original sync selection is still pending.
   // Only the post-login reload may mount the app for that account.
   if(this.loginRequested)return;
   this.gate=value;
   if(value.kind==='guest')void this.login();
   else if(value.kind==='error'&&!this.loginRequested){
    messages.ElMessage.warning('应用状态读取失败，请重新打开应用');
    this.onCancel?.();
   }
  },
  async login(){
   if(this.loginRequested)return;
   this.loginRequested=true;
   try{
    const {default:open}=await import('/chunks/create_login-dQijezXJ.js');
    if(this.disposed||this.gate.kind!=='guest'){this.loginRequested=false;return;}
    if(!open('login',{
     onCancel:()=>{if(!this.disposed)this.onCancel?.();},
     onSuccess:()=>{
      if(!this.disposed&&!this.standalone)sessionStorage.setItem(resumeKey,JSON.stringify({component:this.component||this.row?.component,id:this.row?.id,isEdit:this.isEdit}));
     }
    }))this.onCancel?.();
   }catch{
    if(!this.disposed){messages.ElMessage.warning('登录窗口加载失败，请重新打开应用');this.onCancel?.();}
   }
  }
 },
 render(){
  const {kind,identity}=this.gate;
  return kind==='free'||kind==='ready'||kind==='invalid'?h(Fragment,{key:identity||'guest'},this.$slots.default?.()):null;
 }
};
