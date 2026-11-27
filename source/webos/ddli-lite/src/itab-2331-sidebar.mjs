import {productVersion} from './product-version.mjs';
const settings='/chunks/sidebar-COxyQiFx.js';
const navigation='/chunks/HomeNavGroup-CBVR3ude.js';
const wallpaper='/chunks/HomeSwitchWallpaper-C29LKaxg.js';
const theme='/chunks/staleAssetReload.lazy-DfOSkU9D.js';
const settingsNavigation='/chunks/index-fgyT6577.js';
const tools='/chunks/HomeModeSwitch-BDhB5xZq.js';
const palette='/chunks/d-color-CRIRYW95.js';
const main='/chunks/main-Cgoff0cd.js';
export const sidebarModulePaths=Object.freeze([settings,navigation,wallpaper,theme,settingsNavigation,tools,palette,main]);
function once(source,before,after){
 if(source.split(before).length!==2)throw Error('ITAB_SIDEBAR_SEAM_CHANGED');
 return source.replace(before,after);
}
export function adaptItabSidebarModule(path,bytes){
 let source=bytes.toString();
 if(path===palette){
  source=once(source,'r("span",{class:i(["d-color-item"','r("button",{type:"button","aria-label":"颜色 "+e,"aria-pressed":y.modelValue===e,class:i(["d-color-item"');
  source=once(source,'g=["onClick"]','g=["onClick","aria-pressed"]');
 }else if(path===settings){
  source=once(source,'[{title:"左侧",value:"left"},{title:"右侧",value:"right"}]','[{title:"上侧",value:"top"},{title:"下侧",value:"bottom"}]');
  source=once(source,'title:"宽度"','title:"高度"');
 }else if(path===navigation){
  source='import DDLI_ModeSwitch from "./HomeModeSwitch-BDhB5xZq.js";\n'+source;
  source=once(source,'Ke=r(()=>Ge.value.sidebar.placement||"left")','Ke=r(()=>["bottom","right"].includes(Ge.value.sidebar.placement)?"bottom":"top")');
  source=once(source,'Ve=["title","id"]','Ve=["title","id","aria-label","aria-current"]');
  source=once(source,'v("div",{class:M(["opacity-60",{isEdit:ea.value===e.id}]),title:e.name,id:e.id},','v("button",{type:"button",class:M(["ddli-group-button opacity-60",{isEdit:ea.value===e.id}]),title:e.name,id:e.id,"aria-label":e.name,"aria-current":e.id===p(H)?"page":null},');
  source=once(source,'v("li",{id:"appGroupAdd",class:"app-group-item",onClick:pa},[v("i",Ce,[h(p(oe),{"stroke-width":2.4,label:"添加"})])])','v("button",{type:"button",id:"appGroupAdd",class:"app-group-item ddli-group-add","aria-label":"添加分组","aria-expanded":p(We).addVisible,onClick:pa},[v("i",Ce,[h(p(oe),{"stroke-width":2.4,label:"添加"})])],8,["aria-expanded"])');
  source=once(source,'aa=()=>{He.value.username?(F.visible=!0,F.active=1)','aa=event=>{He.value.username?(window.aitabSettingsTrigger=event.currentTarget,F.active=1,F.visible=!0)');
  source=once(source,'v("div",{onClick:aa,class:"app-sidebar-avatar"},','v("button",{type:"button","aria-label":"用户中心",onClick:aa,class:"app-sidebar-avatar"},');
  source=once(source,'"app-sidebar fixed top-0 bottom-0"','"app-sidebar fixed left-0 right-0"');
  source=once(source,'placement:"left"==Ke.value?"right":"left"','placement:"top"==Ke.value?"bottom":"top"');
  source=once(source,',v("div",{class:"d-flex-center mb-1 d-pointer opacity-60 hover:opacity-90 transition-all",onClick:$e},[v("i",Be,[h(p(ee))])]),v("div",{id:"step2",class:"app-sidebar-setting d-flex-center opacity-60 hover:opacity-90 transition-all",onClick:ua},[v("p",null,[v("i",De,[h(p(ne))])])])',',h(DDLI_ModeSwitch)');
  source=once(source,'function $e(){e(()=>import("./sponsorRender-CWxZY4Nl.js"),__vite__mapDeps([29,3,30,19,20,8,11,21,31,5,6,24,32,33])).then(e=>{e.default()})}','');
  source=once(source,'function ua(){F.visible=!0,F.active=2,F.source="1"}','');
  source=once(source,'Be={class:"f22 d-icon",title:"支持一下"},De={class:"f22 d-icon d-pointer icon-rotate"},','');
  source=once(source,'import{I as ne}from"./IconSettings2-DjkrRXTH.js";','');
  source=once(source,'import{av as Q,E as ee}','import{av as Q}');
 }else if(path===wallpaper){
  source=once(source,'const h=t(),u=a(()=>{const r=e.visible;let s=h.value.sidebar.placement||"left";return r?"474px":"left"==s?"24px":"calc(24px + var(--sidebar-width))"','const u=a(()=>{const r=e.visible;return r?"474px":"24px"');
  source=once(source,'import{a as t,x as e,e as n}','import{x as e,e as n}');
 }else if(path===theme){
  const start='function Le({theme:e,icon:t,layout:l,sidebar:a,search:n,time:s={},wallpaper:i}){';
  source=once(source,start,start+'a.placement=["bottom","right"].includes(a.placement)?"bottom":"top";');
 }else if(path===settingsNavigation){
  source=once(source,'{name:"订阅中心",p:"订阅更多丰富功能",id:"subscription"},','');
  source=once(source,'name:"备份与恢复",p:"数据保存至云端，享受多设备同步"','name:"同步与备份",p:""');
  source=once(source,'activeComp:{...A[0]}','activeComp:{...A.find(t=>t.id==="wallpaper")}');
  source=once(source,'const u=Object.create(null);return','let DDLI_trigger=null;V(()=>d.visible,t=>{if(t){DDLI_trigger=window.aitabSettingsTrigger||document.activeElement;if(d.active===1)i.activeComp={name:"个人信息",id:"account"}}},{immediate:!0,flush:"sync"});const u=Object.create(null);return');
  source=once(source,'drawerRef:s,closeHandle:','restoreFocus:()=>{const t=DDLI_trigger;DDLI_trigger=null;window.aitabSettingsTrigger=null;t&&t.isConnected&&typeof t.focus==="function"&&t.focus()},drawerRef:s,closeHandle:');
  source=once(source,'size:"450px"','size:"min(450px, 100dvw)",title:"设置",onClosed:r.restoreFocus');
  source=once(source,'class:"d-layout mask-shadow",style:{height:"calc(100vh - 90px)"}','class:"d-layout mask-shadow"');
  // Disable the upstream block's optimized child patching after changing its header and account slot.
  source=once(source,'["data"]))])])]),_:1},8,["modelValue"]','["data"]))])])]),_:1},-2,["modelValue"]');
  source=once(source,'style:{width:"120px",margin:"0 10px","--padding":"8px 10px","--bg-radius":"12px","--active-bg":"rgba(24, 144, 255, 0.1)"}','class:"ddli-settings-nav","aria-label":"设置分类",style:{"--padding":"0","--margin":"2px 0","--bg-radius":"10px","--active-bg":"rgba(24, 144, 255, 0.1)"}');
  source=once(source,'default:b(({row:t})=>[C("div",X,[C("span",$,[C("img",{class:"w-full h-full",src:`setting/icon_${t.id}.svg`,alt:""},null,8,q)]),C("div",W,[C("h5",Y,w(t.name),1)])])])','default:b(({row:item})=>[C("button",{type:"button",class:"ddli-settings-nav-item","aria-label":item.name,"aria-current":item.id===t.activeComp.id?"page":null},[C("span",$,[C("img",{class:"w-full h-full",src:`setting/icon_${item.id}.svg`,alt:""})]),C("span",W,w(item.name),1)],8,["aria-label","aria-current"])])');
  source=once(source,'C("div",U,[C("h3",z,w(t.activeComp.name),1),C("p",B,[y(w(t.activeComp.p)+" ",1),"about"==t.activeComp.id&&t.isNewVersion?(_(),g("a",G,"New")):E("",!0)])]),C("div",H,[x(m)])','C("div",{class:"ddli-settings-heading"},[C("h3",z,w(t.activeComp.name),1),C("p",B,w(t.activeComp.p||""),1)]),C("button",{type:"button",class:"setting-close","aria-label":"关闭设置",onClick:r.closeHandle},[x(d,{class:"d-middle"})])');
  source=once(source,'C("div",{class:"setting-close size-9 d-flex-center text-center absolute top-0 f18 text-white",onClick:e[0]||(e[0]=(...t)=>r.closeHandle&&r.closeHandle(...t))},[C("i",T,[x(d,{class:"d-middle"})])]),','');
  source=once(source,'C("p",{class:j(["setting-user",{active:"account"===t.activeComp.id}]),onClick:e[1]||(e[1]=t=>r.tabClick({name:"个人信息",id:"account"}))},[r.userInfo._id?(_(),g("span",S,[x(u,{size:28,src:r.ossImg(r.userInfo.avatar,50)},null,8,["src"]),C("span",N,w(r.userInfo.username),1)])):(_(),h(c,{key:0,onClick:r.loginHandle,type:"primary",size:"small"},{default:b(()=>e[4]||(e[4]=[y("登录/注册")])),_:1,__:[4]},8,["onClick"]))],2)','C("div",{class:"ddli-settings-account"},[C("button",{type:"button",class:j(["setting-user",{active:"account"===t.activeComp.id}]),"aria-current":"account"===t.activeComp.id?"page":null,onClick:()=>r.userInfo._id?r.tabClick({name:"个人信息",id:"account"}):r.loginHandle()},[r.userInfo._id?x(u,{size:28,src:r.userInfo.avatar||undefined}):C("span",{class:"item-icon ddli-settings-account-icon","aria-hidden":"true"}),C("span",{class:"ddli-settings-account-name",title:r.userInfo._id?r.userInfo.username:null},r.userInfo._id?w(r.userInfo.username):"个人信息")])])');
  source=once(source,'侧边栏位置、是否隐藏、宽度','侧边栏位置、是否隐藏、高度');
  source=once(source,'"about"===t.id&&(r({type:"update"}).then(t=>{let e=c.split(".").join("");i.isNewVersion=t.data&&t.data>e}),i.activeComp.p=`版本：${c}`)','"about"===t.id&&(i.activeComp.p='+JSON.stringify('版本：'+productVersion)+')');
  source=once(source,'import{v as c}from"./version-w2ilUSZD.js";','');
  source=once(source,'G={key:0,target:"_blank",href:"https://www.itab.link/",class:"py-x px-1 text-white cursor-pointer rounded bg-red-500 hover:bg-red-600"},','');
 }else if(path===tools){
  source='import{E as DDLI_SupportIcon}from "./staleAssetReload.lazy-DfOSkU9D.js";\nimport{I as DDLI_SettingsIcon}from "./IconSettings2-DjkrRXTH.js";\n'+source;
  source=once(source,'import{O as f,P as y,a as g}','import{a as g,x as DDLI_Settings}');
  source=once(source,',S as m','');
  source=once(source,',L as h,K as w','');
  source=once(source,'import{d as x,i as k}','import{d as x}');
  source=once(source,'import{c as z,_ as b}','import{_ as b}');
  source=once(source,'import{I as C}from"./IconEye-Cx0wnzq5.js";','');
  source=once(source,'import{I as M}from"./IconDownload-CwXqUbM7.js";','');
  source=once(source,'var j=z("outline","eye-closed","EyeClosed",[["path",{d:"M21 9c-2.4 2.667 -5.4 4 -9 4c-3.6 0 -6.6 -1.333 -9 -4",key:"svg-0"}],["path",{d:"M3 15l2.5 -3.8",key:"svg-1"}],["path",{d:"M21 14.976l-2.492 -3.776",key:"svg-2"}],["path",{d:"M9 17l.5 -4",key:"svg-3"}],["path",{d:"M15 17l-.5 -4",key:"svg-4"}]]);','');
  source=once(source,'const _={class:"absolute right-8 top-4 mode-list group flex w-[112px] h-[32px] justify-end"},I={key:0,href:"https://www.itab.link/",target:"_blank",class:"d-icon f20 mr-2 opacity-0 group-hover:opacity-100 delay-1000"},E=','const E=');
  source=once(source,'F=f(()=>y("layout-mode-autoHidden",!1,{listenToStorageChanges:!1}))(),K=g()','K=g()');
  source=once(source,',Q=e(()=>K.value.search.show||K.value.time.show?"margin-top:0vh":"margin-top:10vh")','');
  source=once(source,',c as e,E as s',',E as s');
  source=once(source,'r(p(X),{effect:"dark",content:p(F)?"一直显示":"自动隐藏",placement:"bottom"},{default:i(()=>[n("i",{onClick:l[0]||(l[0]=a=>F.value=!p(F)),class:"d-icon f24 mr-2 opacity-0 group-hover:opacity-100 delay-1000"},[c(r(p(C),null,null,512),[[u,p(F)]]),c(r(p(j),null,null,512),[[u,!p(F)]])])]),_:1},8,["content"]),r(p(X),{effect:"dark",content:"推荐您下载浏览器扩展，享受更好的体验",placement:"bottom"},{default:i(()=>[p(k)()?(s(),o("a",I,[r(p(M))])):m("",!0)]),_:1}),','');
  source=once(source,'content:p(F)?"一直显示":"自动隐藏"','content:"快捷键说明"');
  source=once(source,'_:1},8,["content"]),n("div",{class:h','_:1}),n("div",{class:h');
  source=once(source,'return(a,l)=>{const e=t;','const DDLI_support=()=>a(()=>import("./sponsorRender-CWxZY4Nl.js"),["assets/d-button-CwmpYApa.css","assets/sponsor-WHMEGaqZ.css"]).then(e=>e.default()),DDLI_settings=event=>{window.aitabSettingsTrigger=event.currentTarget,DDLI_Settings.active=2,DDLI_Settings.source="1",DDLI_Settings.visible=!0};return(a,l)=>{const e=t;');
  source=once(source,'return s(),o("div",{class:"app-header relative select-none",style:w(`height:${"simple"==p(K).layout.view&&"18vh"};${Q.value}`)},[n("div",_,[','return s(),o("div",{class:"mode-list ddli-taskbar-tools",role:"toolbar","aria-label":"桌面快捷操作"},[');
  source=once(source,'E={class:"d-icon f24 mr-2 opacity-0 group-hover:opacity-100 delay-1000"}','E={type:"button",class:"d-icon f24","aria-label":"快捷键说明"}');
  source=once(source,'n("i",E,[','n("button",E,[');
  source=once(source,'class:h([{"auto-hidden":p(F)},"f22"])','class:"f22"');
  source=once(source,'n("i",{title:`切换到','n("button",{type:"button","aria-label":"切换桌面模式",title:`切换到');
  source=once(source,'viewBox="0 0 576 512"><path d="M546.2 9.7c-5.6-12.5-21.6-13-28.3-1.2C486.9 62.4 431.4 96 368 96h-80C182 96 96 182 96 288c0 7 .8 13.7 1.5 20.5C161.3 262.8 253.4 224 384 224c8.8 0 16 7.2 16 16s-7.2 16-16 16C132.6 256 26 410.1 2.4 468c-6.6 16.3 1.2 34.9 17.5 41.6c16.4 6.8 35-1.1 41.8-17.3c1.5-3.6 20.9-47.9 71.9-90.6c32.4 43.9 94 85.8 174.9 77.2C465.5 467.5 576 326.7 576 154.3c0-50.2-10.8-102.2-29.8-144.6z"','viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 10-13h-7l1-7z"');
  source=once(source,'],8,O)],2)])],4)','],8,O)]),n("button",{type:"button",class:"d-icon","aria-label":"支持一下",onClick:DDLI_support},[r(DDLI_SupportIcon)]),n("button",{type:"button",id:"step2",class:"d-icon","aria-label":"设置",onClick:DDLI_settings},[r(DDLI_SettingsIcon)])],2)');
 }else if(path===main){
  source=once(source,'const t=S(()=>o(()=>import("./HomeModeSwitch-BDhB5xZq.js"),__vite__mapDeps([30,15,31,8,1,9,32,14,16,17,4,33,34,35]))),a=i()','const a=i()');
  source=once(source,'[C(O(t))],4))}},[["__scopeId","data-v-13f94160"]])','null,4))}},[["__scopeId","data-v-13f94160"]])');
 }else throw Error('ITAB_SIDEBAR_PATH');
 return Buffer.from(source);
}
