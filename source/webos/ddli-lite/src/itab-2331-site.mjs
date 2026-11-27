import {stripItabDefaultPromotion} from './itab-2331-defaults.mjs';
import {createHash} from 'node:crypto';
import {projectBrandMark} from './project-brand.mjs';
const pins=new Map([
 ['/chunks/about-BwJDPa92.js','a9943a783d455c98b832ae16d924bee3aefd1f0a5097499be3e51a91c4ded9f8'],
 ['/chunks/openFeedback-CGLRfGbN.js','2c31146c30c03ac2c94f85393c96f689472bad5e9d2c7339590288e7aec2d432'],
 ['/chunks/staleAssetReload.lazy-DfOSkU9D.js','d95eea6627d67f6270759d9663a0fb014a97823dae1f1dff98155da49b53e2d5'],
 ['/chunks/app-BFeJIycl.js','0997a44a8505af8ea6c09e679bb55b428aab9b2d4ec09af62c84e1802be98725'],
 ['/chunks/index-Bz0MuV5X.js','78fb4f2023a57ab146125781802f6eca8c4178e4cb48d8188049492633ff46d8'],
 ['/chunks/SuggestPanel-DHignimz.js','edacb923c9ef86d83807e58574a1d5e6a57c080bfb5c66f5fa03059ccb782eca'],
 ['/chunks/IconError-COaP5KGs.js','96e9207553fba5b633910f217aaf385d431778baf391ef07fd964cb8f02dfd86'],
 ['/chunks/defaultNavConfig-B7uRQ5vb.js','8d87c2e9175c92cc3cebb6832b018a295b897628f18113fdfb2b80fe5f5681e1'],
 ['/chunks/index-fgyT6577.js','a050598dbe9f19d2836b3656bec2affeea1474b499b028712a2d3b265530581f'],
]);
export const siteModulePaths=[...pins.keys()];
function once(source,before,after){if(source.split(before).length!==2)throw Error('ITAB_SITE_SEAM_CHANGED');return source.replace(before,after);}
function removeBetween(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a);if(a<0||b<0||source.indexOf(start,a+start.length)!==-1)throw Error('ITAB_SITE_SEAM_CHANGED');return source.slice(0,a)+source.slice(b);}
// This chunk has already passed the original inventory and wallpaper guard checks.
export function adaptItabWebSearch(bytes){
 let source=bytes.toString();
 // Keep the native search box, history, translation and keyboard handling, but no type-ahead network requests.
 source=once(source,'let n=null,s=null,r=0,c=!1;async function d()','let n=null;async function d()');
 source=once(source,',isReqBaiduSgPer:!1','');
 source=removeBetween(source,'async function h(){if("safari"','const y=Ce(g,100)');
 source=removeBetween(source,'const y=Ce(g,100)','return{searchHistory:a,wList:v');
 source=once(source,'return{searchHistory:a,wList:v','function E(){e.syncInputKeyword(),e.panel.engineVisible=!1,e.panel.keyIndex=-1,e.panel.keyList=[],e.inputKeyword.value&&!e.isComposing.value&&(e.panel.showKeyWord=!0)}return{searchHistory:a,wList:v');
 source=removeBetween(source,'getBaiduSgReq:','saveSearchHistory:');
 source=once(source,'initForPanel:async function(){await d(),await h(),c=!0,e.inputKeyword.value&&g()},fetchSuggestions:g,','initForPanel:d,');
 source=once(source,'{d as Ce,o as Oe}','{o as Oe}');
 source=once(source,'{i as ze,b as Se,a as Be,B as Me,c as Ke','{a as Be,c as Ke');
 return Buffer.from(source);
}
export function adaptItabSiteModule(path,bytes){
 if(!pins.has(path)||createHash('sha256').update(bytes).digest('hex')!==pins.get(path))throw Error('ITAB_SITE_MODULE_CHANGED');
 let source=bytes.toString();
 if(path.includes('/about-')){
  source=once(source,'href="https://itab.link/?from=itab"','href="/dtab/site/help"');
  source=once(source,'> 应用官网 </a>','> 使用帮助 </a>');
  source=once(source,'href="https://itab.link/about/about.html"','href="/dtab/site/contact"');
  source=once(source,'<div class="setting-panel" data-v-52d0bc7d><a href="/dtab/site/help"','<div class="setting-panel ddli-about-links" data-v-52d0bc7d><a href="/dtab/site/help"');
  source=once(source,'<a href="https://itab.link/guide/privacy.html" target="_blank" data-v-52d0bc7d> 🔐 隐私政策 </a><a href="https://itab.link/guide/disclaimer.html" target="_blank" data-v-52d0bc7d>💁‍♂️ 免责声明</a>','<a href="/privacy" target="_blank" rel="noopener noreferrer" data-v-52d0bc7d> 🔐 隐私政策 </a>');
  source=removeBetween(source,'a[5]||(a[5]=i("h2",{class:"mt-5 setting-li-sub"},"我们在这里"','a[7]||(a[7]=i("h2"');
  source=removeBetween(source,'a[7]||(a[7]=i("h2",{class:"mt20 setting-li-sub"},"鼓励一下我吧"','a[8]||(a[8]=d(');
  source=once(source,'<h2 class="mt20 setting-li-sub" data-v-52d0bc7d>特别鸣谢</h2><a href="https://itab.link/about/thanks.html" class="setting-panel lh24" target="_blank" data-v-52d0bc7d>🙏🏻 查看名单</a>','');
  source=once(source,'<h2 class="mt20 setting-li-sub" data-v-52d0bc7d>备案信息</h2><div class="setting-panel" data-v-52d0bc7d>陕ICP备2024024263号-2</div>','');
  source=once(source,"</div>',6)","</div>',2)");
  source=once(source,'alt="itab"','alt="AiTab"');
 }else if(path.includes('/openFeedback-')){
  source='import {openFeedback} from "/ddli.cn/product-feedback.mjs";function n(){return "#"}function r(){openFeedback()}export{n as b,r as o};';
 }else if(path.includes('/app-BFeJIycl')){
  source=once(source,'src:`${a(T)}itab.link/logo/logo.svg`','src:globalThis.__DDLI_SITE_BASICS__?.icon||"/favicon.ico"');
  source=once(source,'_(" iTab新标签页 ")','_(globalThis.__DDLI_SITE_BASICS__?.name||"AiTab")');
 }else if(path.includes('/defaultNavConfig-')){
  source=once(source,'id:"-GlRzTMT11",url:"https://itab.link",type:"icon",name:"iTab新标签页",src:"https://files.itab.link/icons/itab.svg"','id:"-GlRzTMT11",url:"aitab://ddli-home",type:"icon",name:"AiTab",src:"/favicon.ico"');
  source=once(source,'name:"iTab新手引导"','name:"AiTab 新手引导"');
  source=source.replace(/url:"([^"]*)"/g,(_match,url)=>'url:"'+stripItabDefaultPromotion(url)+'"');
  source=once(source,'export{i as default};','const DDLI_defaultNav=DDLI_ensureDesktopEntries(i);export{DDLI_defaultNav as default};');
  source='import {ensureDesktopEntries as DDLI_ensureDesktopEntries} from "/ddli.cn/desktop-entries.mjs";\n'+source;
 }else if(path.includes('/index-Bz0MuV5X')){
  source=once(source,'n.download="iTab-"+o','n.download="AiTab-"+o');
  source=once(source,'t.download="iTab备份"+o','t.download="AiTab备份"+o');
 }else if(path.includes('/SuggestPanel-')){
  source=once(source,',z={key:0,class:"se-suggest-auth h-full p-5 text-left leading-6"}','');
  source=once(source,'[{"is-auth":c(S).panel.isReqBaiduSgPer},{mobile:c(v)}]','{mobile:c(v)}');
  source=removeBetween(source,'c(S).panel.isReqBaiduSgPer?',':u("",!0),');
  source=once(source,'[:u("",!0),','[');
  source=once(source,'import x from"./d-button-BBSqEdUu.js";','');
  source=once(source,'[[n,c(S).panel.showKeyWord]]','[[n,c(S).panel.showKeyWord&&c(_).rowCount>0]]');
 }else if(path.includes('/IconError-')){
  source=once(source,'l(" 当前iTab版本过低 "),e("br"),l("还未内置此组件 "),e("br"),l("请到官网升级到最新版 "),e("a",{class:"d-inline f12 text-white bg-blue-500 rounded-2xl",target:"_blank",style:{padding:"4px 20px"},href:"https://itab.link"},"点击下载")','l("当前组件不可用或未内置")');
 }else if(path.includes('/index-fgyT6577')){
  const old=source.match(/<svg class="absolute top-0 left-\[-13px\][\s\S]*?<\/svg>/)?.[0];
  if(!old)throw Error('ITAB_SETTINGS_BRAND_SEAM_CHANGED');
  const mark=projectBrandMark.replace('<svg ','<svg width="60" height="60" class="aitab-settings-brand" style="display:block;color:var(--d-label,var(--el-text-color-primary,currentColor))" ').replace(/\r?\n/g,'').replaceAll("'","&#39;");
  source=once(source,old,mark);
  source=once(source,'style:{background:"linear-gradient(135deg, #4d4d4d, #0a0a0a)"}','style:{background:"var(--d-bg-panel,var(--el-bg-color))",display:"flex",alignItems:"center",justifyContent:"center"}');
 }else{
  source=once(source,'document.title="新标签页"','document.title=(globalThis.__DDLI_SITE_BASICS__?.title||"AiTab 新标签页")');
  // Keep the movie card's existing blank background while its picture loads.
  // The poster address arrives with the remote data, so it is mapped here rather
  // than at build time; the same-origin route answers it without the upstream CDN.
  source=once(source,'style:Y(`background-image:url(${n.value.mov_pic});color:#${n.value.color||"fff"}`)','style:Y(`background-image:${typeof n.value.mov_pic==="string"&&n.value.mov_pic.trim()?"url("+String(n.value.mov_pic).replace(/^https?:\\/\\/files\\.itab\\.link\\//,"/aitab-assets/live/")+")":"none"};color:#${n.value.color||"fff"}`)');
  // Do not show a fictitious 0°C or empty AQI while the weather is loading.
  source=once(source,'const Ip={location:{},now:{tmp:0},daily_forecast:[{}],air_now_city:{},sun:{},rain:{},lifestyle:[]};','const Ip={location:{name:"加载中"},now:{tmp:"--"},daily_forecast:[{tmp_max:"--",tmp_min:"--"}],air_now_city:{qlty:"--",aqi:"--"},sun:{},rain:{},lifestyle:[]};');
  source=once(source,'now:e.now||{tmp:0}','now:e.now||{tmp:"--"}');
 }
 return Buffer.from(source);
}
