import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {nativeIconDefaults,nativeIconReplacements} from '/ddli.cn/desktop-icon-map.mjs';

const launcherFocusStyle=document.createElement('style');
launcherFocusStyle.textContent='.app-item-icon[role="button"]:focus-visible{outline:3px solid white;outline-offset:-3px;box-shadow:inset 0 0 0 5px #222}';
document.head.appendChild(launcherFocusStyle);

// The desktop owns the label and dimensions; this component only paints the icon.
const DesktopIcon={
 name:'AdaptiveDesktopIcon',
 props:{data:{type:Object,default:()=>({})},size:String,src:String},
 render(){
  const original=this.src||this.data?.src||'';
  const src=nativeIconReplacements[original]||original||nativeIconDefaults[this.data?.component]||'';
  return h('div',{class:'app-item-img w-full h-full',style:{width:'100%',height:'100%',display:'flex',alignItems:'center',justifyContent:'center',overflow:'hidden',backgroundColor:this.data?.backgroundColor||'transparent'}},src?[h('img',{src,alt:'',style:{display:'block',width:'100%',height:'100%',objectFit:'contain'}})]:[]);
 }
};

export default DesktopIcon;

// Apps without a live layout always use the icon; live layouts use it when compact.
export function wrapDesktopIcon(original,component){
 return {
  name:'AdaptiveDesktopLayout',
  props:{data:{type:Object,default:()=>({})},size:String},
  render(){
   if(!original||this.size==='mini'||this.size==='1x1')return h(DesktopIcon,{data:{...this.data,component},size:this.size});
   return h(original,{data:this.data,size:this.size});
  }
 };
}
