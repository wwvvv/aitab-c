export const restoredToolFrameModulePath='/ddli.cn/restored-tool-frame.mjs';
export const restoredToolFrameChunkPaths=Object.freeze(['/chunks/index-DVIbFOB3.js','/chunks/app-BFeJIycl.js','/chunks/main-Cgoff0cd.js','/chunks/Content-CUOnoC6D.js']);
const ids=Object.freeze(['imgCompress','timestamp','chinaedu','qwertyLearner','encryptionTools','colorAvatar','relationship','webGradients','ip','uppercase','xiayigejiaqi','multiavatar']);

function replaceUnique(source,needle,replacement){
 const at=source.indexOf(needle);
 if(at<0||source.indexOf(needle,at+needle.length)!==-1)throw Error('RESTORED_TOOL_FRAME_SEAM_CHANGED');
 return source.slice(0,at)+replacement+source.slice(at+needle.length);
}

const iframeSeam='const L=["src"],D={__name:"IframeBody",props:{component:String},setup(e){const _=i(),n=r(""),a=r(null);function o(){var e;let _=null==(e=a.value)?void 0:e.contentWindow;_&&(_.postMessage({iframeKey:"Nod9_Jeg9}Hoc3"},"*"),_.focus())}const d=p.get("token"),t=_.value.theme.mode;return n.value=`token=${d}&theme=${t}`,u(()=>{var e,_;null==(_=null==(e=a.value)?void 0:e.contentWindow)||_.focus()}),(_,i)=>(x(),E("iframe",{onLoad:o,scrolling:"no",ref_key:"dialogIframeRef",ref:a,class:"w-full h-full",src:`https://widget.itab.link/${e.component}/index.html?sdk_from=itab&${n.value}`},null,40,L))}},c={name:"dialogApp"}';
const contentSeam='Object.assign({"../src/views/DialogApp/app/aibot/Content.vue":';
const identitySeam='C("getUserInfo",()=>e(()=>import("./stocksCache-Bg9B71aN.js").then(e=>e.a2),__vite__mapDeps([22,1,2,23,9,10,24,8])).then(e=>E(e.useUserInfo().value)))';
const desktopIdentitySeam='ye("getUserInfo",()=>o(()=>import("./stocksCache-Bg9B71aN.js").then(e=>e.a2),__vite__mapDeps([14,15,1,16,8,9,17,4])).then(e=>q(e.useUserInfo().value)))';

export function adaptRestoredToolFrames(path,bytes){
 let source=bytes.toString();
 if(path===restoredToolFrameChunkPaths[0]){
  source=replaceUnique(source,'j(n).iframeSrc?(x(),A(d,{key:0,modalClass:"dialog-app",','__aitabFrameIntent(j(n).row,j(n).component,__aitabExternalFrames)&&j(n).visible?(x(),A(d,{key:0,modalClass:"dialog-app",');
  source=replaceUnique(source,'!j(n).iframeSrc&&j(n).visible','!__aitabFrameIntent(j(n).row,j(n).component,__aitabExternalFrames)&&j(n).visible');
  source=replaceUnique(source,'O(D,{component:j(n).component},null,8,["component"])','O(D,{component:j(n).component,iframeSrc:j(n).iframeSrc,row:j(n).row},null,8,["component","iframeSrc","row"])');
  source=replaceUnique(source,iframeSeam,'const D=__aitabRestoredToolFrame,c={name:"dialogApp"}');
  source=`import __aitabRestoredToolFrame from "${restoredToolFrameModulePath}";\nimport {isAppFrameIntent as __aitabFrameIntent} from "/ddli.cn/app-login-logic.mjs";\nimport {externalIframeComponents as __aitabExternalFrames} from "/ddli.cn/external-iframe-components.mjs";\n`+source;
 }else if(path===restoredToolFrameChunkPaths[1]){
  const entries=ids.map(id=>JSON.stringify(`../src/views/DialogApp/app/${id}/Content.vue`)+`:()=>import("${restoredToolFrameModulePath}")`).join(',');
  source=replaceUnique(source,contentSeam,`Object.assign({${entries},"../src/views/DialogApp/app/aibot/Content.vue":`);
  source=replaceUnique(source,identitySeam,'C("getUserInfo",()=>({}))');
 }else if(path===restoredToolFrameChunkPaths[2]){
  source=replaceUnique(source,desktopIdentitySeam,'ye("getUserInfo",()=>({}))');
  source=replaceUnique(source,'function we(e,t){1===e.button&&window.open(t.url,"_blank")}','function we(e,t){1===e.button&&(t.component||t.insetType==="iframe"?n("utlTo",e,t):window.open(t.url,"_blank"))}');
 }else if(path===restoredToolFrameChunkPaths[3]){
  source=replaceUnique(source,'if("widget"===R.value.pptLoadMode){const t=new URL("https://widget.itab.link/aippt/");t.searchParams.set("token",L.get("token"));const e=k.value.theme.mode;t.searchParams.set("theme",e),z.value.src=t.href}','if("widget"===R.value.pptLoadMode)return');
  source=replaceUnique(source,'(t,n)=>{const r=e;return l((s(),f("div",{class:h(["w-full h-full relative bg-white aippt-container','(t,n)=>{const r=e;if("widget"===R.value.pptLoadMode)return s(),f("div",{role:"status",style:{padding:"16px"}},"应用失效");return l((s(),f("div",{class:h(["w-full h-full relative bg-white aippt-container');
 }else throw Error('RESTORED_TOOL_FRAME_PATH');
 return Buffer.from(source);
}
