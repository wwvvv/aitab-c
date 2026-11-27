export const addIconPanelModulePath='/chunks/index-C3xmfr-9.js';
export const homeContextMenuModulePath='/chunks/HomeContextmenu-DVuhJwhS.js';
export const addIconShortcutModulePath='/chunks/main-Cgoff0cd.js';

const appWindowsImport='import {a3 as DDLI_AppWindows} from "/chunks/stocksCache-Bg9B71aN.js";\n';
const openAppCenter='DDLI_AppWindows.setDialogApp({component:"appcenter",type:"component",name:"App Center",size:"2x2",config:{}})';
function replaceOnce(source,before,after,error){
 if(source.split(before).length!==2)throw Error(error);
 return source.replace(before,after);
}

// Run after the website adapter on the same inventory-verified chunk.
export function adaptItabAddIconPanel(bytes){
 let source=bytes.toString();
 const error='ITAB_ADD_ICON_PANEL_SEAM_CHANGED';
 const start='components:{WidgetList:{__name:"WidgetList",setup(e){';
 const end=',WebsiteIconList:Sa,CustomAdd:Y}}';
 for(const seam of [start,end])if(source.split(seam).length!==2)throw Error(error);
 const begin=source.indexOf(start),finish=source.indexOf(end);
 if(finish<=begin)throw Error(error);
 source=source.slice(0,begin)+'components:{WebsiteIconList:Sa,CustomAdd:Y}}'+source.slice(finish+end.length);
 source=replaceOnce(source,'{name:"小组件",id:"WidgetList",icon:Ke},','',error);
 const defaults='R.tab||"WidgetList"';
 if(source.split(defaults).length!==3)throw Error(error);
 return Buffer.from(source.split(defaults).join('(R.tab==="CustomAdd"?"CustomAdd":"WebsiteIconList")'));
}

export function adaptItabHomeContextMenu(bytes){
 let source=bytes.toString();
 const error='ITAB_HOME_CONTEXT_MENU_SEAM_CHANGED';
 const addIcon='{name:"添加图标",key:"add",icon:"IconPlus"}';
 source=replaceOnce(source,addIcon,'{name:"添加图标",key:"addApp",icon:"IconGridDots"},{name:"添加网址",key:"add",icon:"IconPlus"}',error);
 source=replaceOnce(source,'if(R.value.close(),"add"==t)b();','if(R.value.close(),"addApp"==t)'+openAppCenter+';else if("add"==t)b();',error);
 source=replaceOnce(source,'const e=H.slice();return e.splice(1,0,{name:"删除",key:"delAddIcon",icon:"IconTrash"}),e','return H',error);
 source=replaceOnce(source,'if(n<0)return;e(()=>import("./homeIcon-B8DFh3jj.js")','if(n<0||o[n].id==="ddli-desktop-app-center")return;e(()=>import("./homeIcon-B8DFh3jj.js")',error);
 // Both the row and its lock control change the same persisted mode. Do not
 // repack positions when locking: the existing sparse layout must survive.
 source=replaceOnce(source,'"switchSortIcons"===t?(V.value.icon.autoSort=!C(),V.value.icon.autoSort&&A(),','("switchSortIcons"===t||"sortIcons"===t)?(V.value.icon.autoSort=!C(),',error);
 source=replaceOnce(source,'e.SAVE_CONFIG("baseConfig",!0),e.SAVE_CONFIG("navConfig")','e.SAVE_CONFIG("baseConfig",!0)',error);
 source=replaceOnce(source,':"sortIcons"===t&&(A(),e(()=>import("./save_config-C9LmUyD5.js"),__vite__mapDeps([44,36,20,21,1,18,8,9,19,4,5,16,17,22,23,15,37,38,2,3,6,39,33,12,40,41,42,43])).then(e=>{e.SAVE_CONFIG("navConfig")}))',':void 0',error);
 // The compact menu is exclusive to the native simple layout. Its slider
 // edits the same wallpaper value as the wallpaper settings panel.
 source=replaceOnce(source,'U=s(()=>{if(!F.value)return H;return H})','U=s(()=>V.value.layout.view==="simple"?[{name:"亮度遮罩",key:"mask"},{name:"捐赠打赏",key:"sponsor"},{name:"退出简约模式",key:"exitSimple"}]:H)',error);
 source=replaceOnce(source,'function pe(t,o){if(R.value.close(),"addApp"==t)','function pe(t,o){if(t==="mask")return;if(R.value.close(),t==="sponsor"){e(()=>import("./sponsorRender-CWxZY4Nl.js"),["assets/d-button-CwmpYApa.css","assets/sponsor-WHMEGaqZ.css"]).then(e=>e.default());return}if(t==="exitSimple"){V.value.layout.view="widget";return}if("addApp"==t)',error);
 source=replaceOnce(source,'setup(M){const R=n(null)','setup(M){const DDLI_maskOpen=a(!1),R=n(null)',error);
 source=replaceOnce(source,'async function se(e){var t;','async function se(e){DDLI_maskOpen.value=!1;var t;',error);
 const renderMinimal=`v("li",{class:"ddli-minimal-menu"},U.value.map(item=>{
  const mask=item.key==="mask";
  const paths=mask?["M9 18h6M10 21h4M8.5 14.5C7.6 13.5 7 12.3 7 11a5 5 0 0 1 10 0c0 1.3-.6 2.5-1.5 3.5-.6.6-.9 1.2-.9 2h-5.2c0-.8-.3-1.4-.9-2Z"]:
   item.key==="sponsor"?["M4 9h12v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9Zm12 1h2a2 2 0 0 1 0 4h-2M3 21h15M8 6c-1-1 1-1.5 0-3m4 3c-1-1 1-1.5 0-3"]:
   ["M20 9a9 9 0 1 0 0 6M12 12h9m-3-3 3 3-3 3"];
  return v("div",{class:"ddli-minimal-row",key:item.key},[
   v("button",{type:"button",class:"ddli-minimal-action","data-action":item.key,onClick:event=>{if(mask){event.stopPropagation();DDLI_maskOpen.value=!DDLI_maskOpen.value}else pe(item.key)},"aria-expanded":mask?DDLI_maskOpen.value:undefined},[
    v("svg",{viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"},paths.map(d=>v("path",{d}))),v("span",null,item.name)]),
   mask&&DDLI_maskOpen.value?v("input",{id:"ddli-minimal-mask",class:"ddli-minimal-mask",type:"range",min:0,max:90,step:1,"aria-label":"亮度遮罩",value:Math.round(100*(V.value.wallpaper.mask||0)),onClick:e=>e.stopPropagation(),onPointerdown:e=>e.stopPropagation(),onKeydown:e=>e.stopPropagation(),onInput:e=>{V.value.wallpaper.mask=Number(e.target.value)/100},onChange:()=>import("./save_config-C9LmUyD5.js").then(e=>e.SAVE_CONFIG("baseConfig"))}):null
  ])
 }),-2)`;
 source=replaceOnce(source,'function pe(t,o){',`const DDLI_MinimalMenu=()=>${renderMinimal};function pe(t,o){`,error);
 source=replaceOnce(source,'default:c(()=>[(t(!0),o(p,null,m(U.value','default:c(()=>[V.value.layout.view==="simple"?(t(),r(DDLI_MinimalMenu,{key:"minimal"})):(t(!0),o(p,null,m(U.value',error);
 source=replaceOnce(source,'Y as A,','',error);
 return Buffer.from(appWindowsImport+source);
}

export function adaptItabAddIconShortcut(bytes){
 let source=bytes.toString();
 const error='ITAB_ADD_ICON_SHORTCUT_SEAM_CHANGED';
 source=replaceOnce(source,'const t=H(),a=H("right");let n=null;function o(e)','const t=H(),a=H("right"),DDLI_open=H(!1);let n=null,DDLI_start=null,DDLI_swiped=!1;function o(e)',error);
 source=replaceOnce(source,'onClick:n[2]||(n[2]=X(e=>o(),["stop"])),ref_key:"addIconRef",ref:t,onMouseover:n[3]||(n[3]=e=>i()),onContextmenu:X(l,["prevent","stop"])',
  'onClick:n[2]||(n[2]=X(e=>{if(DDLI_swiped){DDLI_swiped=!1;return}'+openAppCenter+'},["stop"])),ref_key:"addIconRef",ref:t,onMouseover:n[3]||(n[3]=e=>i()),onTouchstart:e=>{DDLI_start=[e.touches[0].clientX,e.touches[0].clientY];DDLI_swiped=!1},onTouchend:e=>{if(!DDLI_start||!e.changedTouches.length)return;const x=e.changedTouches[0].clientX-DDLI_start[0],y=e.changedTouches[0].clientY-DDLI_start[1];DDLI_start=null;if(Math.abs(x)>30&&Math.abs(x)>Math.abs(y)){i();DDLI_open.value=!0;DDLI_swiped=!0}},onKeydown:e=>{if(e.key==="ArrowDown"){e.preventDefault();e.stopPropagation();i();DDLI_open.value=!0;queueMicrotask(()=>t.value?.querySelector(".add-from-store [role=button]")?.focus())}else if(e.key==="Escape"){DDLI_open.value=!1;e.stopPropagation()}},onContextmenu:X(l,["prevent","stop"])',error);
 source=replaceOnce(source,'ref:"addIconPopRef"},[Y("div",{class:"flex gap-2 items-center select-none",onClick:n[0]||(n[0]=X(e=>o("WidgetList"),["stop"]))}',
  'ref:"addIconPopRef",style:DDLI_open.value?{display:"flex",visibility:"visible",transform:"scale(1)",opacity:1}:null},[Y("div",{class:"flex gap-2 items-center select-none",role:"button",tabindex:0,onKeydown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();'+openAppCenter+'}},onClick:n[0]||(n[0]=X(e=>'+openAppCenter+',["stop"]))}',error);
 source=replaceOnce(source,'class:"flex gap-2 items-center select-none",onClick:n[1]||(n[1]=X(e=>o("WebsiteIconList"),["stop"]))',
  'class:"flex gap-2 items-center select-none",role:"button",tabindex:0,onKeydown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();e.stopPropagation();o("WebsiteIconList")}},onClick:n[1]||(n[1]=X(e=>o("WebsiteIconList"),["stop"]))',error);
 source=replaceOnce(source,'])],2)],544))}},[["__scopeId","data-v-365174a4"]]','])],6)],544))}},[["__scopeId","data-v-365174a4"]]',error);
 source=replaceOnce(source,'"添加组件"','"添加应用"',error);
 return Buffer.from(appWindowsImport+source);
}
 
