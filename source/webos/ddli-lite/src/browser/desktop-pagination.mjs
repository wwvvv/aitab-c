import {r as ref,d as watch,o as onMounted,a0 as onUnmounted,A as nextTick,y as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {D as Tabs} from '/chunks/d-tabs-x-CSsMOzdF.js';
import {e as Button} from '/chunks/vendor-element-plus-n6HoeMX0.js';
import {b as useGroups,h as current,N as select,G as Grid,d as drag,a as useBase} from '/chunks/stocksCache-Bg9B71aN.js';
import {installDesktopNavigation} from './desktop-navigation.mjs';

const media=matchMedia('(max-width: 900px)'),pages=ref([]),selected=ref('');
export const compactDesktop=ref(media.matches);
export const PageStops={
 name:'DesktopPageStops',props:{groupId:[String,Number]},
 setup(props){return ()=>compactDesktop.value?pages.value.filter(page=>page.groupId===String(props.groupId)).map(page=>h('span',{key:page.id,class:'ddli-page-stop','aria-hidden':'true',style:{left:`${page.page/page.count*100}%`}})):null;}
};
export default {
 name:'DesktopPagination',
 setup(){
  const groups=useGroups(),base=useBase(),nav=ref(null);let controller;
  const changed=()=>{compactDesktop.value=media.matches;controller?.refresh();};
  onMounted(()=>{
   controller=installDesktopNavigation({groups:()=>groups.value,current:()=>current.value,select,Grid,blocked:()=>drag.dragging,publish:(next,key)=>{pages.value=next;selected.value=key;}});
   media.addEventListener('change',changed);changed();
  });
  onUnmounted(()=>{media.removeEventListener('change',changed);controller?.destroy();});
  watch([groups,current,base],()=>controller?.refresh(),{deep:true,flush:'post'});
  watch(selected,async()=>{await nextTick();nav.value?.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest',inline:'center'});});
  function key(event){
   const at=pages.value.findIndex(page=>page.id===selected.value);
   const index=event.key==='Home'?0:event.key==='End'?pages.value.length-1:event.key==='ArrowLeft'?at-1:event.key==='ArrowRight'?at+1:-1;
   if(index<0||index>=pages.value.length)return;
   event.preventDefault();event.stopPropagation();controller?.go(pages.value[index].id);
   nextTick(()=>nav.value?.querySelector('[aria-current="page"]')?.focus());
  }
  return ()=>compactDesktop.value&&base.value.layout.view==='widget'?h('nav',{ref:nav,class:'ddli-mobile-pagination','aria-label':'桌面分页'},[
   h(Tabs,{data:pages.value,modelValue:selected.value,style:{'--padding':'0','--height':'44px','--tabs-bg':'transparent','--active-bg':'transparent','--bg-radius':'999px'},'onUpdate:modelValue':id=>controller?.go(id)},{row:({row})=>h(Button,{circle:true,'aria-label':`${row.name}，第 ${row.page+1}/${row.count} 屏`,'aria-current':row.id===selected.value?'page':null,tabindex:row.id===selected.value?0:-1,onKeydown:key},{default:()=>h('span',{class:'ddli-page-dot','aria-hidden':'true'})})})
  ]):null;
 }
};
