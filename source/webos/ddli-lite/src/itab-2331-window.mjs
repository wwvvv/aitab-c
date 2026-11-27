export const windowModulePath='/chunks/d-dialog-BK8MwWUY.js';

// Patch the shared native dialog, not individual applications. Fail closed if the
// verified upstream bundle changes rather than silently restoring mobile dragging.
export function adaptItabWindow(bytes){
 const source=bytes.toString();
 const replacements=[
  ['M(window,"resize",oe)}),F({close:te})','M(window,"resize",oe),mobileQuery.removeEventListener("change",mobileChanged)}),F({close:te})'],
  ['const q=a(null),ee=a(!1);','const mobileQuery=window.matchMedia("(max-width: 759px), (pointer: coarse) and (max-height: 759px)"),mobile=a(mobileQuery.matches),mobileChanged=e=>{mobile.value=e.matches};mobileQuery.addEventListener("change",mobileChanged);const q=a(null),ee=a(!1);'],
  ['draggable:"",center:""','draggable:!mobile.value,center:""'],
  ['p("span",{class:"close-window",onClick:s[2]||(s[2]=e=>te()),title:"关闭"}','p("span",{class:"close-window",role:"button",tabindex:"0",onKeydown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();te()}},onClick:s[2]||(s[2]=e=>te()),title:"关闭","aria-label":"关闭"}'],
  ['p("span",{class:"close-window",title:"关闭",onClick:s[5]||(s[5]=e=>te())}','p("span",{class:"close-window",role:"button",tabindex:"0",onKeydown:e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();te()}},title:"关闭","aria-label":"关闭",onClick:s[5]||(s[5]=e=>te())}']
 ];
 let result=source;
 for(const [before,after] of replacements){
  if(result.split(before).length!==2)throw Error('ITAB_2331_WINDOW_INPUT_REJECTED');
  result=result.replace(before,after);
 }
 return Buffer.from(result);
}

export const dialogHostPath='/chunks/index-DVIbFOB3.js';
const gateImport='import __aitabAppGate from "/ddli.cn/app-login-gate.mjs";\nimport {W as __aitabH} from "/chunks/vendor-vue-Nq1w0RH7.js";\n';

export function adaptItabDialogHost(bytes){
 const source=bytes.toString(),before='(e,_)=>(x(),E(T,null,[__aitabFrameIntent',end=':P("",!0)],64))}}),g=';
 if(source.split(before).length!==2||source.split(end).length!==2)throw Error('ITAB_DIALOG_HOST_GATE_INPUT_REJECTED');
 return Buffer.from(gateImport+source
  .replace(before,'(e,_)=>j(n).visible?__aitabH(__aitabAppGate,{key:j(n).row?.id||j(n).component,row:j(n).row,component:j(n).component,isEdit:j(n).isEdit,onCancel:()=>{j(n).visible=!1}},{default:()=>[(x(),E(T,null,[__aitabFrameIntent')
  .replace(end,':P("",!0)],64))]}):null}}),g='));
}

export function adaptItabStandaloneGate(bytes){
 let source=bytes.toString();
 const before='u.value||E.value?(t(),c(v(d.value),{key:0,style:{height:"calc(100% - 60px)"},class:"app-fullscreen-page",modelValue:!0,"open-delay":0,fullscreen:!0,row:C.value,isEdit:!!u.value},null,8,["row","isEdit"])):i("",!0)';
 const after='u.value||E.value?__aitabH(__aitabAppGate,{row:C.value,component:E.value||C.value?.component,standalone:true,onCancel:()=>location.replace("/")},{default:()=>[__aitabFrameIntent(C.value,E.value||C.value?.component,__aitabExternalFrames)?__aitabH(__aitabRestoredToolFrame,{component:E.value||C.value?.component,iframeSrc:C.value?.iframeSrc}):(t(),c(v(d.value),{key:0,style:{height:"calc(100% - 60px)"},class:"app-fullscreen-page",modelValue:!0,"open-delay":0,fullscreen:!0,row:C.value,isEdit:!!u.value},null,8,["row","isEdit"]))]}):i("",!0)';
 if(source.split(before).length!==2)throw Error('ITAB_STANDALONE_GATE_INPUT_REJECTED');
 source=source.replace(before,after);
 return adaptItabStandaloneFlag(Buffer.from(gateImport+'import __aitabRestoredToolFrame from "/ddli.cn/restored-tool-frame.mjs";\nimport {isAppFrameIntent as __aitabFrameIntent} from "/ddli.cn/app-login-logic.mjs";\nimport {externalIframeComponents as __aitabExternalFrames} from "/ddli.cn/external-iframe-components.mjs";\n'+source));
}

export const recordingBarPath='/chunks/recordingBar-VEGyB64p.js';
export function adaptItabStandaloneFlag(bytes){
 const source=bytes.toString(),old='__itab_is_new_window_standalone__';
 if(source.split(old).length!==2)throw Error('ITAB_STANDALONE_FLAG_INPUT_REJECTED');
 return Buffer.from(source.replace(old,'__aitab_is_new_window_standalone__'));
}
