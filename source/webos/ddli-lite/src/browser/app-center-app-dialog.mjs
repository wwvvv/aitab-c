import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';
import {resolveAppCenterTarget} from '/ddli.cn/app-center-contract.mjs';
import {appCenterCatalogState} from '/ddli.cn/app-center-catalog-store.mjs';
import AppCenterAppContent from '/ddli.cn/app-center-app-content.mjs';

export default {
 name:'DDLIAppCenterAppDialog',
 inheritAttrs:false,
 props:{modelValue:Boolean,row:Object,isEdit:Boolean},
 emits:['update:modelValue'],
 data(){return {dialogHeight:Math.floor(Math.min(820,innerHeight*.86))+'px'};},
 mounted(){
  this.onResize=()=>{this.dialogHeight=Math.floor(Math.min(820,innerHeight*.86))+'px';};
  window.addEventListener('resize',this.onResize);
 },
 beforeUnmount(){window.removeEventListener('resize',this.onResize);},
 render(){
  const app=resolveAppCenterTarget(this.row,appCenterCatalogState.catalog);
  return h(Dialog,{
   ...this.$attrs,title:app?.name||'应用',width:'min(1280px,94vw)',height:this.dialogHeight,
   fullscreenBtn:true,openWindow:false,destroyOnClose:true,closeOnPressEscape:app?.showCursor!==false,
   modelValue:this.modelValue,'onUpdate:modelValue':value=>this.$emit('update:modelValue',value)
  },{default:()=>this.modelValue?h(AppCenterAppContent,{key:this.row?.config?.appId||'unavailable',row:this.row}):null});
 }
};
