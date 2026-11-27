import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {resolveAppFrame} from '/ddli.cn/external-iframe-components.mjs';

// Desktop entries provide iframeSrc; restored standalone routes may not.
export default {
 name:'RestoredToolFrame',
 props:{component:String,iframeSrc:String},
 render(){
  const frame=resolveAppFrame(this.component,this.iframeSrc);
  if(!frame)return h('div',{role:'status',style:{padding:'16px'}},'应用失效');
  const props={src:frame.src,title:'应用',class:'w-full h-full',style:{width:'100%',height:'100%',border:'0'}};
  if(frame.kind==='external'){props.sandbox='allow-scripts allow-forms';props.referrerpolicy='no-referrer';}
  else props.referrerpolicy='same-origin';
  return h('iframe',props);
 }
};
