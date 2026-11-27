import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';
import AppCenterContent from '/ddli.cn/app-center-content.mjs';

export default {
  name:'AppCenterDialog',inheritAttrs:false,
  props:{modelValue:Boolean,row:Object,isEdit:Boolean},emits:['update:modelValue'],
  data(){return {dialogHeight:Math.floor(Math.min(820,innerHeight*.86))+'px'};},
  mounted(){this.onResize=()=>{this.dialogHeight=Math.floor(Math.min(820,innerHeight*.86))+'px';};window.addEventListener('resize',this.onResize);},
  beforeUnmount(){window.removeEventListener('resize',this.onResize);},
  render(){return h(Dialog,{...this.$attrs,title:'应用中心',headerClass:'ddli-app-center-dialog-header',width:'min(1200px,94vw)',height:this.dialogHeight,fullscreenBtn:true,openWindow:false,destroyOnClose:true,modelValue:this.modelValue,'onUpdate:modelValue':value=>this.$emit('update:modelValue',value)},{default:()=>this.modelValue?h(AppCenterContent,{initialSection:this.row?.config?.section,row:this.row}):null});}
};
