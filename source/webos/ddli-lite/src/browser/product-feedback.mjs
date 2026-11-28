import {W as h,y as createVNode,as render} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {_ as Dialog} from '/chunks/d-dialog-BK8MwWUY.js';

let mounted=null;
import {W as h,y as createVNode,as render} from '/chunks/vendor-vue-Nq1w0RH7.js';
const Feedback={
 name:'ProductFeedback',
 data(){return {visible:true};},
 render(){return h(Dialog,{title:'产品反馈',width:'min(420px,94vw)',height:'180px',fullscreenBtn:false,openWindow:false,destroyOnClose:true,modelValue:this.visible,'onUpdate:modelValue':value=>{this.visible=value;},onClosed:()=>this.$emit('closed')},{default:()=>h('div',{style:{display:'grid',placeItems:'center',height:'100%',color:'var(--el-text-color-secondary)'}},[h('span','暂不可用')])});}
};
export function openFeedback(){
 if(mounted)return;
 const trigger=document.activeElement,container=document.createElement('div');
 document.body.appendChild(container);mounted=container;
 const close=()=>{if(mounted!==container)return;render(null,container);container.remove();mounted=null;if(trigger?.isConnected)trigger.focus?.();};
 render(createVNode(Feedback,{onClosed:close}),container);
}
