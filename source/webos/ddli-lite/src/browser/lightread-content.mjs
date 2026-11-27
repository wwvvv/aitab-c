import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {LIGHTREAD_URL,LIGHTREAD_TARGET_KEY,captureLightReadTheme,mobileReader} from '/ddli.cn/lightread-host.mjs';
export default {name:'DDLIOriginalLightRead',props:{resume:{type:Boolean,default:false}},emits:['desktop'],
 methods:{flush(){if(!this.ready)return Promise.resolve(true);return new Promise(resolve=>{const requestId=crypto.randomUUID();const timer=setTimeout(()=>{this.closeWait=null;resolve(false)},5000);this.closeWait={requestId,resolve:saved=>{clearTimeout(timer);this.closeWait=null;resolve(saved)}};this.$refs.frame?.contentWindow?.postMessage({type:'ddli-lightread-close',requestId},location.origin);});}}, 
 data(){
  let target='';
  try{target=sessionStorage.getItem(LIGHTREAD_TARGET_KEY)||'';sessionStorage.removeItem(LIGHTREAD_TARGET_KEY);}catch{}
  const query=target==='__library__'?'':(target?'?resume=1&bookId='+encodeURIComponent(target):(this.resume?'?resume=1':''));
  return {headerHeight:0,frameUrl:LIGHTREAD_URL+query};
 },
 mounted(){
  this.$nextTick(()=>{const header=this.$el.closest?.('.d-dialog')?.querySelector('.d-dialog-header');if(header){const measure=()=>{this.headerHeight=header.offsetHeight;};this.headerObserver=new ResizeObserver(measure);this.headerObserver.observe(header);measure();}});
  this.sync=()=>{const theme=captureLightReadTheme(this.$el?.parentElement||document.documentElement);this.$refs.frame?.contentWindow?.postMessage({type:'ddli-lightread-theme',theme},location.origin);};
  this.sync();
  if(mobileReader()){location.replace(this.frameUrl);return;}
  this.receive=e=>{if(e.origin!==location.origin||e.source!==this.$refs.frame?.contentWindow)return;if(e.data?.type==='ddli-lightread-ready'){this.ready=true;this.sync();}if(e.data?.type==='ddli-lightread-summary')window.dispatchEvent(new Event('ddli-lightread-updated'));if(e.data?.type==='ddli-lightread-flushed'&&e.data.requestId===this.closeWait?.requestId)this.closeWait.resolve(e.data.saved===true);if(e.data?.type==='ddli-lightread-desktop')this.$emit('desktop',e.data.login===true);};
  window.addEventListener('message',this.receive);window.addEventListener('storage',this.sync);
  this.observer=new MutationObserver(this.sync);this.observer.observe(document.documentElement,{attributes:true,attributeFilter:['class','style']});
 },
 beforeUnmount(){this.closeWait?.resolve(false);this.headerObserver?.disconnect();this.observer?.disconnect();window.removeEventListener('message',this.receive);window.removeEventListener('storage',this.sync);},
 render(){return h('div',{class:'w-full h-full',style:{boxSizing:'border-box',paddingTop:this.headerHeight+'px'}},[h('iframe',{ref:'frame',class:'ddli-lightread-frame w-full h-full',src:this.frameUrl,title:'阅读',allow:'fullscreen',onLoad:()=>this.sync?.(),style:{display:'block',border:'0',minHeight:'0'},referrerpolicy:'same-origin'})]);}
};
