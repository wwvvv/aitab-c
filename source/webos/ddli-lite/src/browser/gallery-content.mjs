import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';

// Memora's compiled Vue frontend owns the gallery; this is only the AiTab window bridge.
export default {
 name:'AiTabMemoraHost',
 inject:{dialogInstance:{default:null}},
 data(){return {headerHeight:0,previewOpen:false};},
 mounted(){
  this.sync=()=>{
   const root=document.documentElement,style=getComputedStyle(root);
   this.$refs.frame?.contentWindow?.postMessage({type:'aitab-album-system',theme:root.classList.contains('dark')?'dark':'light',locale:root.lang||'zh-CN',accent:style.getPropertyValue('--el-color-primary').trim()},location.origin);
  };
  this.receive=event=>{
   if(event.origin!==location.origin||event.source!==this.$refs.frame?.contentWindow)return;
   if(event.data?.type==='aitab-album-ready')this.sync();
   if(event.data?.type==='aitab-album-preview'&&typeof event.data.open==='boolean')this.setPreview(event.data.open);
  };
  this.identityCheck=()=>this.$refs.frame?.contentWindow?.postMessage({type:'aitab-album-identity-check'},location.origin);
  this.storageChange=event=>{if(['ddli2331-cache-owner','token','userInfo'].includes(event.key))this.identityCheck();};
  window.addEventListener('message',this.receive);window.addEventListener('focus',this.identityCheck);window.addEventListener('storage',this.storageChange);
  this.themeObserver=new MutationObserver(this.sync);this.themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class','style','lang']});
  this.$nextTick(()=>{
   const header=this.$el.closest?.('.d-dialog')?.querySelector('.d-dialog-header');
   if(header){const measure=()=>{this.headerHeight=header.offsetHeight;};this.headerObserver=new ResizeObserver(measure);this.headerObserver.observe(header);measure();}
   this.sync();
  });
 },
 beforeUnmount(){this.setPreview(false);this.headerObserver?.disconnect();this.themeObserver?.disconnect();window.removeEventListener('message',this.receive);window.removeEventListener('focus',this.identityCheck);window.removeEventListener('storage',this.storageChange);},
 methods:{
  setPreview(open){
   if(open===this.previewOpen)return;
   const dialog=this.$el.closest?.('.d-dialog'),header=dialog?.querySelector('.d-dialog-header');
   if(open){
    if(!dialog||!this.dialogInstance){this.previewOpen=true;return;}
    this.previewRestore={header,visibility:header?.style.visibility,dialog,top:dialog.style.getPropertyValue('top'),topPriority:dialog.style.getPropertyPriority('top'),wasFullscreen:this.dialogInstance.isFullscreen()};
    if(header)header.style.visibility='hidden';
    dialog.style.setProperty('top','0','important');
    this.dialogInstance.fullscreen();
   }else if(this.previewRestore){
    const {header,visibility,dialog,top,topPriority,wasFullscreen}=this.previewRestore;
    if(header)header.style.visibility=visibility;
    if(top)dialog.style.setProperty('top',top,topPriority);else dialog.style.removeProperty('top');
    if(!wasFullscreen)this.dialogInstance?.exitFullscreen();
    this.previewRestore=null;
   }
   this.previewOpen=open;
  },
 },
 render(){return h('div',{class:['ddli-memora-host w-full h-full',{'ddli-memora-preview':this.previewOpen}],style:{boxSizing:'border-box',paddingTop:(this.previewOpen?0:this.headerHeight)+'px',minHeight:0}},[
  h('iframe',{ref:'frame',class:'ddli-memora-frame w-full h-full',src:'/memora/',title:'无限相册',referrerpolicy:'same-origin',onLoad:()=>this.sync?.(),style:{display:'block',border:0,minHeight:0}}),
 ]);},
};
