import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';
import LightRead from '/ddli.cn/lightread-content.mjs';
import {LIGHTREAD_URL,LIGHTREAD_TARGET_KEY,captureLightReadTheme,mobileReader} from '/ddli.cn/lightread-host.mjs';
export default {name:'DTabReader',inheritAttrs:false,props:{modelValue:Boolean,row:Object,isEdit:Boolean},emits:['update:modelValue'],
 data(){return {dialogHeight:Math.floor(Math.min(820,innerHeight*.86))+'px'};},
 mounted(){
  if(mobileReader()){
   captureLightReadTheme();
   let target='';try{target=sessionStorage.getItem(LIGHTREAD_TARGET_KEY)||'';sessionStorage.removeItem(LIGHTREAD_TARGET_KEY);}catch{}
   const query=target==='__library__'?'':(target?'?resume=1&bookId='+encodeURIComponent(target):'?resume=1');
   location.assign(LIGHTREAD_URL+query);return;
  }
  this.onResize=()=>{this.dialogHeight=Math.floor(Math.min(820,innerHeight*.86))+'px';};
  window.addEventListener('resize',this.onResize);
 },
 beforeUnmount(){if(this.onResize)window.removeEventListener('resize',this.onResize);},
 methods:{async beforeClose(done){if(await this.$refs.reader?.flush()!==false)done();},async desktop(login){if(await this.$refs.reader?.flush()===false)return;this.$emit('update:modelValue',false);if(login)document.querySelector('.app-sidebar-avatar')?.click();}},
 render(){if(mobileReader())return null;return h(Dialog,{...this.$attrs,title:'阅读',width:'min(1220px,94vw)',height:this.dialogHeight,destroyOnClose:true,modelValue:this.modelValue,'onUpdate:modelValue':value=>this.$emit('update:modelValue',value),beforeClose:done=>this.beforeClose(done),openWindow:true},{default:()=>h(LightRead,{ref:'reader',resume:true,onDesktop:login=>this.desktop(login)})});}
};
