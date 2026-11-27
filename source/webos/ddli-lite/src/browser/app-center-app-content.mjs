import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';

// Keep existing desktop entries and standalone routes usable without loading
// their historical external URLs.
export default {
 name:'DDLIAppCenterAppContent',
 props:{row:Object},
 data(){return {headerHeight:0};},
 mounted(){
  this.$nextTick(()=>{
   if(this.unmounted)return;
   const header=this.$el.closest?.('.d-dialog')?.querySelector('.d-dialog-header');
   if(header){
    const measure=()=>{this.headerHeight=header.offsetHeight;};
    this.headerObserver=new ResizeObserver(measure);
    this.headerObserver.observe(header);
    measure();
   }
  });
 },
 beforeUnmount(){this.unmounted=true;this.headerObserver?.disconnect();},
 render(){return h('div',{class:'ddli-app-center-runner',style:{boxSizing:'border-box',paddingTop:this.headerHeight+'px',width:'100%',height:'100%',color:'var(--el-text-color-primary, currentColor)'}},[
  h('p',{role:'status',style:{padding:'16px',margin:'0'}},'应用失效')
 ]);}
};
