// Pin changes to the original UI seams; do not rewrite user bookmarks, asset
// origins, attribution, or unrelated third-party destinations.
const removals={
 'BrowserGuide-CvTawWRE.js':[
  ',{n:"Firefox",icon:"firefox",h:`https://files.itab.link/itabcrx/itab_firefox.xpi?v=${a}`}',
  ',{n:"更多版本",icon:"more",h:"https://itab.link/"}',
 ],
 'index-C5a96gS1.js':[',j("p",{class:"mt10"},[z(" 进入官网选择适合自己浏览器的版本下载 "),j("a",{href:"https://itab.link",class:"book-item-a",target:"_blank"},"https://itab.link")],-1)'],
 'index-Dkeqs7vt.js':[',c[2]||(c[2]=n("a",{href:"https://www.itab.link/install/chrome.html",target:"_blank",class:"d-block f14 d-main pl-4",style:{"line-height":"32px"}},"更多帮助",-1))'],
 'versionChangelog-_61d4Q2U.js':[',r("div",{class:"version-change-more"},[r("a",{href:"https://itab.link/changelog.html",target:"_blank"},"查看更多更新记录")])'],
 'create_login-dQijezXJ.js':['function I(e){window.open(`https://itab.link/guide/${e}.html`,"_blank")}'],
};
const replacements={
 // The legacy purchase UI has already been retired. Keep the text inert.
 'subscription-DmA_NKde.js':[['function ht(t){window.open("https://itab.link/guide/"+t,"_blank")}','function ht(){}']],
 'index-Bbi0IbxV.js':[['h(g(o),{onClick:V,color:"#4b9aef",style:{"--el-button-text-color":"#fff"}', 'h(g(o),{disabled:true,color:"#4b9aef",style:{display:"none"}'],['V=()=>{n("https://go.itab.link/?open=eat"),l.success("复制成功！ 您可以把链接分享给您的朋友")}','V=()=>{}']],
 'Content-DgBFDTPM.js':[['onClick:a[1]||(a[1]=e=>(g("https://go.itab.link/?open=sbti"),void M.success("已复制到剪贴板")))','disabled:true,hidden:true,style:{display:"none"}']],
 'stocksCache-Bg9B71aN.js':[
  ['function Q(e){"chinaedu"===e.component&&"component"===e.type&&(e.type="icon",e.iframeSrc="https://widget.itab.link/chinaedu/index.html",e.insetType="iframe",e.src="/aitab-assets/5ad28c62e729b4682e3eb59395ad2ea5.png",delete e[""])}','function Q(e){}'],
  ['if(!localStorage.getItem("showAddIconFlag")){localStorage.setItem("showAddIconFlag","true");const e=["aitab://add","aitab://store"],t=(i=[])=>i.some(i=>e.includes(i.url)||t(i.children));l.value.forEach(e=>{if(!t(e.children)){const t={id:Math.random().toString(36).substring(2),url:"aitab://add",type:"icon",name:"添加图标",src:"/aitab-assets/c22d3405864de7b9ca400291475509a0.svg",size:"1x1",backgroundColor:"#ffffff"};ie(t),e.children.push(t)}})}delete L.value.icon.showAddIcon',''],
 ],
};
const installVersionCheck=/if\(t===chrome\.runtime\.OnInstalledReason\.INSTALL[^{}]*?[\s\S]*?return fetch\("https:\/\/base\.itab\.link\/itab\/version"\)[\s\S]*?;(?=localStorage\.removeItem\("use-chrome-search"\))/;
export function removeInstallVersionCheck(file,text){
 if(file!=='stocksCache-Bg9B71aN.js'||!text.includes('https://base.itab.link/itab/version'))return text;
 if(!installVersionCheck.test(text))throw Error('ITAB_VERSION_CHECK_SEAM_CHANGED');
 return text.replace(installVersionCheck,'');
}
export function removeBuiltInItabLinks(file,text){
 for(const [from,to] of [...(removals[file]||[]).map(from=>[from,'']),...(replacements[file]||[])]){
  if(text.split(from).length!==2)throw Error(`ITAB_OUTBOUND_SEAM_CHANGED: ${file}`);
  text=text.replace(from,()=>to);
 }
 return text;
}
export function rewriteLocalMediaParameters(file,text){
 text=text.replaceAll('x-oss-process','variant');
 if(file==='stock-BL-gP8Ua7.js')text=text.replace('params:{secids:t}','params:{symbols:t}');
 return text.replaceAll('referrerpolicy:"no-referrer"','referrerpolicy:"same-origin"');
}
