import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';
import Gallery from '/ddli.cn/gallery-content.mjs';
export default {name:'DTabGallery',inheritAttrs:false,props:{modelValue:Boolean,row:Object,isEdit:Boolean},emits:['update:modelValue'],
 data(){return {dialogHeight:Math.floor(Math.min(850,innerHeight*.9))+'px'};},
 mounted(){this.onResize=()=>{this.dialogHeight=Math.floor(Math.min(850,innerHeight*.9))+'px';};window.addEventListener('resize',this.onResize);},
 beforeUnmount(){window.removeEventListener('resize',this.onResize);},
 render(){return h(Dialog,{...this.$attrs,title:'无限相册',modalClass:'app-gallery',width:'min(1220px,96vw)',height:this.dialogHeight,destroyOnClose:true,modelValue:this.modelValue,'onUpdate:modelValue':value=>this.$emit('update:modelValue',value),openWindow:true},{default:()=>h(Gallery)});}
};
