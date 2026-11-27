// App Center presentation ported from dalios src/apps/AppCenter.jsx.
// MIT License, Copyright 2026 Amit Pathak; see ../../vendor/dalios/LICENSE.
import {W as h} from '/chunks/vendor-vue-Nq1w0RH7.js';
import {appCenterCatalogState,loadAppCenterCatalog} from '/ddli.cn/app-center-catalog-store.mjs';
import {appCenterPublicState,loadAppCenterPublicCatalog} from '/ddli.cn/app-center-public-store.mjs';
import {collectAppCenterIds,collectAppCenterComponents} from '/ddli.cn/app-center-contract.mjs';
import {useNavConfig,addAppCenterApp,addAppCenterWidget,openAppCenterWidget} from '/ddli.cn/app-center-host.mjs';
import {AppCenterAppIcon} from '/ddli.cn/app-center-app-card.mjs';
import {buildAppCenterItems,buildPublicAppCenterItems,sortAppCenterItems,itemStats,isItemInstalled,itemCoverGradient,visibleCover} from '/ddli.cn/app-center-listing.mjs';
import {loadAppCenterStats,rateAppCenterApp,removeAppCenterRating,ensureWidgetPreviewStyles} from '/ddli.cn/app-center-service.mjs';
import {w as WidgetIconItem} from '/chunks/widget-icon-item-B0VcAN_r.js';
import {appCenterThemeCss} from '/ddli.cn/app-center-theme.mjs';
import {i as nativeDialogHost} from '/chunks/index-DVIbFOB3.js';
import {appCenterLoginKey,setAppCenterLoginKey} from '/ddli.cn/app-center-login.mjs';

const categories=[['all','发现','sparkles'],['native','桌面组件','grid'],['game','游戏','game'],['productivity','效率办公','briefcase'],['cross-border-ecommerce','跨境电商','globe'],['design','设计','palette'],['developer','开发工具','code'],['education','教育','book'],['media','影音','tv'],['utility','实用工具','wrench']];
const labels=new Map(categories.map(([id,label])=>[id,label]));
const tags=app=>Array.isArray(app.tags)?app.tags:[];
const tagLabel=tag=>labels.get(tag)||tag;
const matchesCategory=(app,id)=>tags(app).some(tag=>tag.includes(id));
const ratingLabel=stats=>stats.count?'★ '+stats.average.toFixed(1)+' / 5':'暂无评分';
const summaryText=app=>app.summary||app.description.replace(/\*\*|##|\*|`/g,'').split('\n')[0]||tags(app).map(tagLabel).join(' · ');
const kindLabel=app=>app.source==='public'?(app.kind==='game'?'游戏':'应用'):(app.kind==='native'?'原生组件':'网页应用');
const iconPaths={
 sparkles:['m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2Z','M5 3v4M3 5h4M19 16v5M16.5 18.5h5'],
 game:['M6 12h4M8 10v4','M15 13h.01M18 11h.01','M6 7h12c2 0 3 2 3 4l1 7c0 2-2 3-3 1l-3-3H8l-3 3c-1 2-3 1-3-1l1-7c0-2 1-4 3-4Z'],
 briefcase:['M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2','M3 6h18v14H3zM3 11c5 4 13 4 18 0M10 12h4v3h-4z'],
 globe:['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0','M3 12h18M12 3a17 17 0 0 1 0 18 17 17 0 0 1 0-18'],
 palette:['M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-3.7 1.5 1.5 0 0 1 1-2.8h2a4 4 0 0 0 4-4C21 6.4 17 3 12 3Z','M7.5 10h.01M10 6.5h.01M15 6.5h.01M17.5 10h.01'],
 code:['m8 6-6 6 6 6M16 6l6 6-6 6M14 4l-4 16'],
 book:['M12 7v14M3 3h4a5 5 0 0 1 5 4 5 5 0 0 1 5-4h4v16h-5a4 4 0 0 0-4 2 4 4 0 0 0-4-2H3Z'],
 tv:['m7 2 5 5 5-5M3 7h18v15H3z'],
 wrench:['M14.7 6.3a5.5 5.5 0 0 0-7-3l3.6 3.6-4.4 4.4L3.3 7.7a5.5 5.5 0 0 0 7 7L18 22l4-4-7.3-7.7a5.5 5.5 0 0 0 0-4Z'],
 download:['M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'],
 user:['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0'],
 open:['M7 17 17 7M7 7h10v10'],
 search:['M21 21l-4.4-4.4','M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0'],
 back:['M19 12H5m7-7-7 7 7 7'],
 x:['m18 6-12 12M6 6l12 12'],
 check:['m5 12 4 4L19 6'],
 grid:['M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z']
};
function icon(name,size=13){return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'ac-line-icon'},(iconPaths[name]||iconPaths.globe).map((d,index)=>h('path',{key:index,d})));}
function inlineMd(text){
 const nodes=[],pattern=/\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`/g;let last=0,match;
 while((match=pattern.exec(text))){if(match.index>last)nodes.push(text.slice(last,match.index));nodes.push(h(match[1]?'strong':match[2]?'em':'code',null,match[1]||match[2]||match[3]));last=pattern.lastIndex;}
 if(last<text.length)nodes.push(text.slice(last));return nodes;
}
function description(text){
 if(!text)return [h('p',null,'暂无应用介绍。')];
 const lines=text.split('\n'),nodes=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(/^#{1,6} /.test(line)){const match=line.match(/^(#{1,6}) (.*)$/);nodes.push(h('h'+Math.min(6,match[1].length+2),null,inlineMd(match[2])));}
  else if(/^[*-] /.test(line)){const items=[];while(i<lines.length&&/^[*-] /.test(lines[i]))items.push(h('li',null,inlineMd(lines[i++].slice(2))));i--;nodes.push(h('ul',null,items));}
  else if(line.trim())nodes.push(h('p',null,inlineMd(line)));
 }
 return nodes;
}
const css=appCenterThemeCss+`
.d-dialog-header.ddli-app-center-dialog-header { color:var(--ac-text); background:var(--ddli-app-material); backdrop-filter:none; font-family:var(--ddli-app-font); }
.d-dialog-header.ddli-app-center-dialog-header .d-dialog-title { color:inherit; }
.ddli-app-center { box-sizing:border-box; width:100%; height:100%; min-width:0; min-height:0; container-type:inline-size; color:var(--ac-text); background:var(--ac-bg); font-family:var(--ddli-app-font); font-size:13px; overflow:hidden; }
.ddli-app-center *, .ddli-app-center *::before, .ddli-app-center *::after { box-sizing:border-box; }
.ddli-app-center button, .ddli-app-center input { font:inherit; }
.ddli-app-center button { cursor:pointer; }
.ddli-app-center button:focus-visible, .ddli-app-center [role="button"]:focus-visible, .ddli-app-center a:focus-visible, .ddli-app-center .ac-search-field:focus-within { outline:2px solid var(--ac-primary); outline-offset:2px; }
.ddli-app-center button:disabled { cursor:not-allowed; }
.ddli-app-center button:not(:disabled):active { filter:brightness(.92); }
.ddli-app-center .ac-layout { display:flex; height:100%; min-height:0; overflow:hidden; }
.ddli-app-center .ac-line-icon { flex:none; vertical-align:middle; }
.ddli-app-center .ac-sidebar { display:flex; flex:0 0 190px; min-height:0; flex-direction:column; gap:16px; padding:16px 10px 8px; background:var(--ddli-app-material); border-right:1px solid var(--ac-line); }
.ddli-app-center .ac-nav { display:flex; flex:1; min-height:0; flex-direction:column; gap:2px; overflow:auto; padding:3px; }
.ddli-app-center .ac-category { display:flex; align-items:center; gap:10px; padding:8px 12px; border:1px solid transparent; border-radius:var(--ddli-app-radius-control); font-size:12.5px; text-align:left; color:var(--ac-muted); background:transparent; transition:background .15s,color .15s; }
.ddli-app-center .ac-category:hover { background:var(--ac-soft); color:var(--ac-text); }
.ddli-app-center .ac-category[aria-current="page"] { background:var(--ac-primary-soft); color:var(--ac-primary); border-color:var(--ac-primary-line); }
.ddli-app-center .ac-category-name { flex:1; min-width:0; white-space:nowrap; }
.ddli-app-center .ac-account { display:flex; align-items:center; gap:10px; min-height:44px; min-width:0; padding:6px 10px; border:0; border-radius:10px; background:transparent; color:var(--ac-text); text-align:left; }
.ddli-app-center .ac-account:hover,.ddli-app-center .ac-account[aria-current="page"] { background:var(--ac-soft); }
.ddli-app-center .ac-avatar { display:grid; place-items:center; flex:none; width:32px; height:32px; overflow:hidden; border-radius:50%; color:var(--ac-primary); background:var(--ac-primary-soft); font-weight:600; }
.ddli-app-center .ac-avatar img { width:100%; height:100%; object-fit:cover; }
.ddli-app-center .ac-main { display:flex; flex:1; min-width:0; min-height:0; flex-direction:column; overflow:hidden; }
.ddli-app-center .ac-search-wrap { position:relative; min-width:0; }
.ddli-app-center .ac-search-field { display:flex; align-items:center; gap:8px; padding:8px 12px; border:1px solid var(--ac-line); border-radius:var(--ddli-app-radius-control); background:var(--ac-inset); color:var(--ac-muted); }
.ddli-app-center .ac-search { flex:1; min-width:0; width:100%; padding:0; outline:none; border:0; background:transparent; color:var(--ac-text); font-size:13px; }
.ddli-app-center .ac-search::placeholder { color:var(--ac-muted); }
.ddli-app-center .ac-search::-webkit-search-cancel-button { display:none; }
.ddli-app-center .ac-clear { display:flex; align-items:center; justify-content:center; padding:0; border:0; background:none; color:var(--ac-muted); }
.ddli-app-center .ac-suggestions { position:absolute; z-index:5; top:calc(100% + 4px); left:0; right:0; border:1px solid var(--ac-line); border-radius:var(--ddli-app-radius-control); overflow:hidden; background:var(--ddli-app-material); backdrop-filter:none; box-shadow:var(--ac-shadow); }
.ddli-app-center .ac-suggestion { display:flex; width:100%; gap:10px; align-items:center; padding:8px 12px; text-align:left; border:0; background:transparent; color:var(--ac-text); font-size:12.5px; }
.ddli-app-center .ac-suggestion:hover { background:var(--ac-soft); }
.ddli-app-center .ac-suggestion-icon { width:24px; height:24px; flex:none; border-radius:8px; overflow:hidden; }
.ddli-app-center .ac-suggestion-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ddli-app-center .ac-suggestion small { color:var(--ac-muted); font-size:10px; }
.ddli-app-center .ac-scroll { flex:1; min-height:0; overflow:auto; padding:20px 16px; background:var(--ac-bg); scrollbar-width:thin; scrollbar-color:var(--ac-line) transparent; }
.ddli-app-center .ac-section { margin-bottom:28px; }
.ddli-app-center .ac-heading { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:0 0 12px; font-size:20px; font-weight:700; color:var(--ac-text); overflow-wrap:anywhere; }
.ddli-app-center .ac-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr)); gap:0 24px; }
.ddli-app-center .ac-catalog { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,158px),1fr)); gap:12px; }
.ddli-app-center .ac-item.ac-poster { display:flex; flex-direction:column; min-width:0; border-radius:16px; }
.ddli-app-center .ac-poster-link { display:flex; flex:1; flex-direction:column; min-width:0; padding:0; border:0; background:none; color:inherit; text-align:start; }
.ddli-app-center .ac-poster-link:focus-visible,.ddli-app-center .ac-feature-link:focus-visible { outline-offset:-3px; }
.ddli-app-center .ac-poster-art { position:relative; width:100%; height:88px; overflow:hidden; background:var(--ac-inset); }
.ddli-app-center .ac-poster-art::after { content:''; position:absolute; inset:0; background:linear-gradient(transparent 35%,rgba(0,0,0,.55)); pointer-events:none; }
.ddli-app-center .ac-poster-icon { position:absolute; z-index:1; bottom:8px; left:10px; width:34px; height:34px; overflow:hidden; border-radius:10px; box-shadow:0 4px 10px #0006; }
.ddli-app-center .ac-poster-watermark { position:absolute; right:12px; bottom:8px; width:54px; height:54px; object-fit:contain; opacity:.2; }
.ddli-app-center .ac-installed { position:absolute; z-index:1; top:8px; right:8px; display:grid; place-items:center; width:20px; height:20px; border-radius:50%; background:var(--ac-primary); color:#fff; }
.ddli-app-center .ac-poster-body { display:block; width:100%; min-width:0; padding:10px 12px 0; }
.ddli-app-center .ac-poster-desc { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:6px; font-size:11px; line-height:1.4; color:var(--ac-muted); }
.ddli-app-center .ac-poster > .ac-action { align-self:stretch; margin:10px 12px; border-radius:8px; }
.ddli-app-center .ac-list-item { display:flex; min-width:0; align-items:center; gap:10px; border-bottom:1px solid var(--ac-line); padding:8px 2px; }
.ddli-app-center .ac-row-main { display:flex; align-items:center; gap:12px; flex:1; min-width:0; padding:0; border:0; background:transparent; color:inherit; text-align:left; }
.ddli-app-center button.ac-row-main:hover .ac-name { color:var(--ac-primary); }
.ddli-app-center .ac-row-icon { flex:none; width:44px; height:44px; border-radius:10px; overflow:hidden; }
.ddli-app-center .ac-row-text { min-width:0; }
.ddli-app-center .ac-row-text small { display:block; color:var(--ac-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ddli-app-center .ac-list-item .ac-action { flex:none; min-width:56px; border-radius:999px; }
.ddli-app-center .ac-account-page { max-width:840px; margin-inline:auto; }
.ddli-app-center .ac-account-page .ac-list { grid-template-columns:minmax(0,1fr); }
.ddli-app-center .ac-filters { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
.ddli-app-center .ac-filters button[aria-pressed="true"] { background:var(--ac-primary-soft); color:var(--ac-primary); border-color:var(--ac-primary-line); }
.ddli-app-center .ac-rank { flex:none; min-width:2ch; text-align:center; color:var(--ac-muted); font-variant-numeric:tabular-nums; }
.ddli-app-center .ac-account-links { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:12px; }
.ddli-app-center .ac-account-links .ac-heading { margin:0; }
.ddli-app-center .ac-feature-link { position:absolute; inset:0; z-index:1; width:100%; border:0; border-radius:inherit; background:transparent; }
.ddli-app-center .ac-hero-info { pointer-events:none; }
.ddli-app-center .ac-hero-info .ac-action { position:relative; pointer-events:auto; }
.ddli-app-center .ac-item { min-width:0; overflow:hidden; cursor:pointer; border-radius:var(--ddli-app-radius-panel); border:1px solid var(--ac-line); background:var(--ac-panel); transition:transform .16s,box-shadow .16s; }
.ddli-app-center .ac-item:hover { transform:translateY(-3px); }
.ddli-app-center .ac-item:active { transform:scale(.975); }
.ddli-app-center .ac-cover-image { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; }
.ddli-app-center .ac-name { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12.5px; font-weight:600; line-height:1.25; color:var(--ac-text); }
.ddli-app-center .ac-item:hover .ac-name { color:var(--ac-primary); }
.ddli-app-center .ac-card-tags { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:2px; color:var(--ac-muted); font-size:10.5px; }
.ddli-app-center .ac-action { display:inline-flex; justify-content:center; align-items:center; gap:6px; padding:6px 12px; border:1px solid var(--ac-primary-line); border-radius:var(--ddli-app-radius-control); background:var(--ac-primary-soft); color:var(--ac-primary); font-size:11px; font-weight:500; transition:background .15s,color .15s; }
.ddli-app-center .ac-action:hover:not(:disabled) { background:var(--ac-primary-hover); }
.ddli-app-center .ac-action:disabled { color:var(--ac-muted); border-color:var(--ac-line); background:var(--ac-soft); }
.ddli-app-center .ac-discovery > .ac-heading { font-size:clamp(20px,2cqw,24px); line-height:1.25; }
.ddli-app-center .ac-collection { overflow:hidden; margin-bottom:20px; border-radius:var(--ddli-app-radius-panel); background:var(--ac-panel); }
.ddli-app-center .ac-collection-art { container-type:inline-size; padding-block:20px; background:linear-gradient(45deg,#e8f6fd,#ffefef); color:#253647; }
html.dark .ddli-app-center .ac-collection-art { background:linear-gradient(45deg,color-mix(in srgb,var(--ac-panel) 87%,#49789b),color-mix(in srgb,var(--ac-panel) 89%,#a35c72)); color:var(--ac-text); }
.ddli-app-center .home-widget-title { margin:0; padding:4px 16px 16px; text-align:center; }
.ddli-app-center .home-widget-title strong { font-size:clamp(22px,3.2cqw,36px); font-weight:600; line-height:1.25; background:linear-gradient(transparent 77%,#ffdd12 77%,#ffdd12 95%,transparent 95%); }
html.dark .ddli-app-center .home-widget-title strong { background-image:linear-gradient(transparent 77%,#826b27 77%,#826b27 95%,transparent 95%); }
.ddli-app-center .home-widget-list { display:block; }
.ddli-app-center .home-widget-list .vue3-marquee { display:flex; width:100%; overflow:hidden; }
.ddli-app-center .home-widget-list .marquee { display:flex; flex:none; align-items:center; animation:ac-widget-scroll 20s linear infinite; }
.ddli-app-center .home-widget-list .vue3-marquee:nth-child(2) .marquee { animation-direction:reverse; }
.ddli-app-center .home-widget-list img { --tile-height:clamp(64px,7.5cqw,180px); display:block; flex:none; height:var(--tile-height); width:auto; max-width:none; margin:calc(var(--tile-height) / 18); }
.ddli-app-center .ac-collection:is(:hover,:focus-within) .marquee { animation-play-state:paused; }
@keyframes ac-widget-scroll { from { transform:translateX(0); } to { transform:translateX(-100%); } }
.ddli-app-center .ac-collection .ac-list { padding:8px 16px; }
.ddli-app-center .ac-showcase { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(240px,1fr); gap:20px; align-items:start; }
.ddli-app-center .ac-card-featured { position:relative; display:flex; flex-direction:column; justify-content:flex-end; min-height:260px; aspect-ratio:3/2; }
.ddli-app-center .ac-card-featured:only-child { grid-column:1/-1; max-height:400px; }
.ddli-app-center .ac-showcase .ac-card-featured:is(:hover,:active) { transform:none; }
.ddli-app-center .ac-hero-shade { position:absolute; inset:0; background:linear-gradient(to bottom,transparent 28%,rgba(0,0,0,.84) 100%); }
.ddli-app-center .ac-hero-info { position:relative; z-index:1; padding:20px; color:#fff; }
.ddli-app-center .ac-hero-info h3 { margin:0 0 6px; color:inherit; font-size:clamp(25px,3.3cqw,36px); line-height:1.1; }
.ddli-app-center .ac-hero-info p { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin:0 0 14px; line-height:1.45; }
.ddli-app-center .ac-hero-info .ac-action { background:white; color:#181818; border:0; border-radius:999px; min-width:64px; font-weight:600; }
.ddli-app-center .ac-hero-info .ac-action:disabled { background:#ddd; color:#555; }
.ddli-app-center .ac-picks { padding:16px; border-radius:16px; background:var(--ac-panel); }
.ddli-app-center .ac-picks h3 { margin:0 0 6px; font-size:19px; }
.ddli-app-center .ac-picks .ac-list-item { padding-block:12px; }
.ddli-app-center .ac-picks .ac-list-item:last-child { border-bottom:0; }
@container (max-width:799px) {
 .ddli-app-center .ac-showcase { grid-template-columns:minmax(0,1fr); gap:18px; }
 .ddli-app-center .ac-card-featured { min-height:220px; max-height:360px; }
}
.ddli-app-center .ac-empty { display:flex; flex-direction:column; align-items:center; gap:16px; padding:80px 0; text-align:center; color:var(--ac-muted); }
.ddli-app-center .ac-more { display:flex; justify-content:center; padding:4px 0 24px; }
.ddli-app-center .ac-empty-icon { display:flex; align-items:center; justify-content:center; width:56px; height:56px; border-radius:16px; background:var(--ac-soft); border:1px solid var(--ac-line); color:var(--ac-muted); }
.ddli-app-center .ac-detail { display:flex; flex:1; flex-direction:column; min-height:0; overflow:hidden; }
.ddli-app-center .ac-detail-hero { position:relative; flex:none; height:164px; overflow:hidden; }
.ddli-app-center .ac-detail-hero .ac-cover-image { left:auto; right:0; width:auto; max-width:100%; height:100%; object-fit:cover; object-position:center; -webkit-mask-image:linear-gradient(to right,transparent 0%,#000 34%); mask-image:linear-gradient(to right,transparent 0%,#000 34%); }
.ddli-app-center .ac-card-featured,.ddli-app-center .ac-detail-hero { background:var(--ac-primary-soft); }
.ddli-app-center .ac-detail-shade { position:absolute; inset:0; z-index:1; background:linear-gradient(to right,rgba(0,0,0,.78) 0%,rgba(0,0,0,.18) 55%,transparent 78%); }
.ddli-app-center .ac-back { position:absolute; top:12px; left:12px; z-index:2; display:flex; align-items:center; gap:6px; padding:6px 10px; border-radius:var(--ddli-app-radius-control); border:1px solid var(--ac-line); background:var(--ddli-app-material); backdrop-filter:none; color:var(--ac-text); font-size:12px; }
.ddli-app-center .ac-detail-head { position:absolute; z-index:2; bottom:16px; left:20px; right:20px; display:flex; align-items:flex-end; gap:14px; }
.ddli-app-center .ac-detail-icon { width:62px; height:62px; flex:none; border-radius:16px; box-shadow:0 0 0 2px rgba(255,255,255,.22),0 8px 32px rgba(0,0,0,.6); }
.ddli-app-center .ac-detail-title { min-width:0; flex:1; }
.ddli-app-center .ac-detail-title h2 { margin:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:17px; font-weight:700; line-height:1.25; color:#fff; }
.ddli-app-center .ac-detail-title .ac-card-tags { color:rgba(255,255,255,.7); font-size:11.5px; }
.ddli-app-center .ac-detail-actions { flex:none; display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 16px; border-bottom:1px solid var(--ac-line); background:var(--ddli-app-material); backdrop-filter:none; }
.ddli-app-center .ac-detail-actions .ac-action { min-height:var(--ddli-app-tap,44px); padding:8px 16px; font-size:13px; font-weight:600; background:color-mix(in srgb,var(--ac-primary) 75%,#000); color:#fff; box-shadow:0 4px 22px var(--ac-primary-line); }
.ddli-app-center .ac-detail-actions .ac-action:disabled { color:var(--ac-muted); border-color:var(--ac-line); background:var(--ac-soft); opacity:1; box-shadow:none; }
.ddli-app-center .ac-detail-actions .ac-action-secondary { background:var(--ac-soft); color:var(--ac-text); border-color:var(--ac-line); box-shadow:none; font-weight:500; }
.ddli-app-center .ac-note { margin:0; color:var(--ac-muted); font-size:11px; }
.ddli-app-center .ac-detail-body { flex:1; min-height:0; overflow-y:auto; padding:20px; background:var(--ac-bg); scrollbar-width:thin; }
.ddli-app-center .ac-detail-section { margin-bottom:24px; }
.ddli-app-center .ac-detail-section h3 { margin:0 0 10px; color:var(--ac-muted); font-size:10px; font-weight:600; letter-spacing:.1em; }
.ddli-app-center .ac-desc { padding:16px; border-radius:var(--ddli-app-radius-panel); border:1px solid var(--ac-line); background:var(--ac-panel); color:var(--ac-muted); font-size:12.5px; line-height:1.65; overflow-wrap:anywhere; }
.ddli-app-center .ac-desc p { margin:0 0 8px; }
.ddli-app-center .ac-desc strong { color:var(--ac-text); font-weight:600; }
.ddli-app-center .ac-desc em { color:var(--ac-text); }
.ddli-app-center .ac-desc code { background:var(--ac-inset); padding:1px 5px; border-radius:4px; font-size:11px; color:var(--ac-primary); }
.ddli-app-center .ac-desc h3, .ddli-app-center .ac-desc h4, .ddli-app-center .ac-desc h5, .ddli-app-center .ac-desc h6 { margin:12px 0 6px; color:var(--ac-text); font-size:12.5px; font-weight:600; letter-spacing:0; }
.ddli-app-center .ac-desc ul { margin:0 0 8px; padding-left:18px; list-style-type:disc; }
.ddli-app-center .ac-desc li { margin-bottom:4px; }
.ddli-app-center .ac-desc li::marker { color:var(--ac-primary); }
.ddli-app-center .ac-tags { display:flex; flex-wrap:wrap; gap:8px; }
.ddli-app-center .ac-tag { padding:4px 12px; border-radius:999px; font-size:11px; font-weight:500; background:var(--ac-primary-soft); color:var(--ac-primary); border:1px solid var(--ac-primary-line); }
.ddli-app-center .ac-media { display:flex; gap:12px; overflow-x:auto; padding-bottom:8px; scrollbar-width:thin; }
.ddli-app-center .ac-media-item { display:flex; align-items:center; justify-content:center; flex:0 0 300px; width:300px; height:195px; overflow:hidden; border-radius:12px; background:var(--ac-panel); }
.ddli-app-center .ac-media-item img { width:100%; height:100%; object-fit:contain; }
.ddli-app-center .ac-media-item iframe, .ddli-app-center .ac-media-item video { display:block; width:100%; height:100%; border:0; }
.ddli-app-center .ac-play { display:flex; width:100%; height:100%; align-items:center; justify-content:center; gap:8px; padding:16px; border:0; background:transparent; color:var(--ac-primary); font-size:12px; }
.ddli-app-center .ac-play:hover { background:var(--ac-primary-soft); }
.ddli-app-center .ac-stars { display:flex; align-items:center; gap:8px; margin:10px 0; }
.ddli-app-center .ac-stars button { border:0; background:transparent; color:var(--ac-line); font-size:28px; padding:2px; }
.ddli-app-center .ac-stars button[aria-checked="true"], .ddli-app-center .ac-stars button.ac-filled { color:var(--ac-primary); }
.ddli-app-center .ac-stars button:disabled { color:var(--ac-muted); opacity:.6; }
.ddli-app-center .ac-stars button.ac-filled:disabled { color:var(--ac-primary); opacity:.7; }
.ddli-app-center .ac-preview { overflow-x:auto; border:1px solid var(--ac-line); border-radius:14px; padding:12px; background:var(--ac-panel); }
.ddli-app-center .ac-native-icon { display:flex; width:100%; height:100%; align-items:center; justify-content:center; border-radius:inherit; overflow:hidden; background:var(--ac-primary); color:#fff; font-size:22px; }
.ddli-app-center .ac-native-icon img { width:100%; height:100%; object-fit:contain; }
.ddli-app-center .ac-status { padding:8px 16px; color:var(--ac-muted); }
.ddli-app-center .ac-action-secondary { background:var(--ac-soft); color:var(--ac-text); border-color:var(--ac-line); }
@container (max-width:639px) {
 .ddli-app-center .ac-layout { flex-direction:column; }
 .ddli-app-center .ac-sidebar { flex:none; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:4px 8px; padding:6px 16px; border-right:0; border-bottom:1px solid var(--ac-line); }
 .ddli-app-center .ac-account { grid-column:2; grid-row:1; justify-content:center; width:44px; padding:0; }
 .ddli-app-center .ac-account .ac-name { display:none; }
 .ddli-app-center .ac-nav { grid-column:1/-1; flex-direction:row; overflow-x:auto; scrollbar-width:none; }
 .ddli-app-center .ac-category { flex:none; }
 .ddli-app-center .ac-detail-body { padding:20px; }
 .ddli-app-center .ac-media-item { flex-basis:min(300px,100%); max-width:100%; }
}
@container (max-width:759px) {
 .ddli-app-center .ac-category, .ddli-app-center .ac-suggestion, .ddli-app-center .ac-action, .ddli-app-center .ac-back { min-height:var(--ddli-app-tap); }
 .ddli-app-center .ac-search-field { min-height:var(--ddli-app-tap); padding-top:0; padding-bottom:0; }
 .ddli-app-center .ac-clear { min-width:var(--ddli-app-tap); min-height:var(--ddli-app-tap); margin-right:-12px; }
 .ddli-app-center .ac-stars { gap:0; flex-wrap:wrap; }
 .ddli-app-center .ac-stars button { min-width:var(--ddli-app-tap); min-height:var(--ddli-app-tap); }
}
@media(pointer:coarse) {
 .ddli-app-center .ac-category, .ddli-app-center .ac-suggestion, .ddli-app-center .ac-action, .ddli-app-center .ac-back { min-height:var(--ddli-app-tap); }
 .ddli-app-center .ac-search-field { min-height:var(--ddli-app-tap); padding-top:0; padding-bottom:0; }
 .ddli-app-center .ac-clear { min-width:var(--ddli-app-tap); min-height:var(--ddli-app-tap); margin-right:-12px; }
 .ddli-app-center .ac-stars { gap:0; flex-wrap:wrap; }
 .ddli-app-center .ac-stars button { min-width:var(--ddli-app-tap); min-height:var(--ddli-app-tap); }
}
@media(prefers-reduced-motion:reduce) {
 .ddli-app-center *, .ddli-app-center *::before, .ddli-app-center *::after { transition:none !important; animation:none !important; scroll-behavior:auto !important; }
 .ddli-app-center .ac-item:hover, .ddli-app-center .ac-item:active { transform:none; }
}
@media(prefers-contrast:more) {
 .ddli-app-center .ac-item, .ddli-app-center .ac-action, .ddli-app-center .ac-search-field { border-color:var(--ac-muted); }
 .ddli-app-center .ac-category[aria-current="page"], .ddli-app-center .ac-filters button[aria-pressed="true"] { border-color:var(--ac-primary); }
}
@media(forced-colors:active) {
 .ddli-app-center .ac-category[aria-current="page"], .ddli-app-center .ac-filters button[aria-pressed="true"] { border-color:Highlight; }
 .ddli-app-center .ac-action:disabled, .ddli-app-center .ac-detail-actions .ac-action:disabled { color:GrayText; border-color:GrayText; }
}
`;

function videoSource(value){
 let url;try{url=new URL(value);}catch{return null;}
 if(url.protocol!=='https:')return null;
 if(/\.(?:mp4|webm|mov)$/i.test(url.pathname))return {kind:'file',src:url.href};
 const host=url.hostname,id=host==='youtu.be'?url.pathname.slice(1):
  ['youtube.com','www.youtube.com','m.youtube.com'].includes(host)?(url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)$/)?.[1]):null;
 return /^[\w-]{11}$/.test(id||'')?{kind:'embed',src:'https://www.youtube.com/embed/'+id+'?autoplay=1&playsinline=1'}:null;
}

export default {
 name:'AppCenterContent',
 props:{initialSection:String,row:Object},
 inject:{parentNativeDialog:{from:'dialogApp',default:null}},
 setup(){return {navConfig:useNavConfig()};},
 data(){return {category:this.initialSection==='mine'||this.row?.config?.section==='mine'?'mine':'all',mineTab:'installed',query:'',selectedId:null,headerHeight:0,failedImages:{},coverColors:{},showSuggestions:false,stats:{items:{},mine:{},acquired:{},authenticated:false},statsLoading:true,statsError:'',previewRow:null,previewSize:'2x2',ratingBusy:false,ratingNote:'',activeMedia:null,loginBusy:false,loginError:'',publicPage:1,publicTotal:0,publicPageSize:24};},
 watch:{initialSection(value){this.openSection(value);},row(value){this.openSection(value?.config?.section);}},
 computed:{
  publicItems(){return buildPublicAppCenterItems(appCenterPublicState);},
  items(){return buildAppCenterItems({catalog:appCenterCatalogState.catalog,widgets:appCenterCatalogState.widgets});},
  installed(){return collectAppCenterIds(this.navConfig);},
  installedComponents(){return collectAppCenterComponents(this.navConfig);},
  nativeItems(){return this.items.filter(app=>app.kind==='native');},
  availableCategories(){return categories.filter(([id])=>id==='all'||id==='native'||this.publicItems.some(app=>matchesCategory(app,id)));},
  filtered(){
   const q=this.query.trim().toLowerCase();
   if(this.category==='mine'){
    const source=this.items.filter(app=>this.mineTab==='reviews'?Boolean(this.stats.mine[app.key]):this.isInstalled(app));
    const apps=q?source.filter(app=>[app.name,app.description,...tags(app),...tags(app).map(tagLabel)].join(' ').toLowerCase().includes(q)):source;
    return sortAppCenterItems(apps,'latest',this.stats);
   }
   if(this.category==='native'){
    const apps=q?this.nativeItems.filter(app=>[app.name,app.description,...tags(app),...tags(app).map(tagLabel)].join(' ').toLowerCase().includes(q)):this.nativeItems;
    return sortAppCenterItems(apps,'latest',this.stats);
   }
   // Anonymous browsing is filtered and paged by the platform API, so the
   // loaded page is already the answer. Re-filtering here would report an
   // empty first page while later pages still hold matches.
   return sortAppCenterItems(this.publicItems,'latest',this.stats);
  },
  ranking(){return sortAppCenterItems(this.filtered.filter(app=>app.source!=='public'&&itemStats(this.stats,app.key).adds>0),'hot',this.stats).slice(0,9);},
  recoverable(){
   const byKey=new Map(this.items.map(app=>[app.key,app]));
   return Object.entries(this.stats.acquired||{}).map(([key,name])=>byKey.get(key)||{key,name,unavailable:true}).filter(app=>app.unavailable||!this.isInstalled(app));
  },
  selected(){return this.publicItems.find(app=>app.key===this.selectedId)||this.items.find(app=>app.key===this.selectedId)||null;},
  suggestions(){const q=this.query.trim().toLowerCase();return q?this.filtered.filter(app=>app.name.toLowerCase().includes(q)).slice(0,6):[];}
 },
 mounted(){
  ensureWidgetPreviewStyles();
  if(this.category==='mine'||this.category==='native')this.refreshCatalog();
  this.refreshPublicCatalog();
  this.refreshStats();
  this.statsListener=event=>{
   const {key,adds,acquired}=event.detail;
   this.stats.items={...this.stats.items,[key]:{...this.stats.items[key],adds:Math.max(adds,itemStats(this.stats,key).adds)}};
   if(this.statsLoading||acquired&&!this.stats.authenticated)this.refreshStats();
   else if(acquired)this.stats.acquired={...this.stats.acquired,[key]:acquired.name};
  };
  this.focusListener=()=>this.refreshStats();
  window.addEventListener('ddli-app-center-stats',this.statsListener);
  window.addEventListener('focus',this.focusListener);
  this.$nextTick(()=>{if(this.centerUnmounted)return;const header=this.$el.closest?.('.d-dialog')?.querySelector('.d-dialog-header');if(header){const measure=()=>{this.headerHeight=header.offsetHeight;};this.headerObserver=new ResizeObserver(measure);this.headerObserver.observe(header);measure();}});
 },
 beforeUnmount(){this.centerUnmounted=true;clearTimeout(this.searchDebounce);setAppCenterLoginKey(null);this.headerObserver?.disconnect();window.removeEventListener('ddli-app-center-stats',this.statsListener);window.removeEventListener('focus',this.focusListener);},
 methods:{
  navigate(category,tab='installed'){this.category=category;this.mineTab=tab;this.selectedId=null;this.query='';this.showSuggestions=false;this.ratingNote='';this.loginError='';if(category==='mine'||category==='native')return this.refreshCatalog();return this.refreshPublicCatalog({page:1});},
  openSection(value){if(value==='mine')this.navigate('mine');},
  async refreshCatalog(){
   try{
    await loadAppCenterCatalog({refresh:true});
    if(this.centerUnmounted)return;
    if(this.category!=='mine'&&this.category!=='native'&&!this.availableCategories.some(([id])=>id===this.category))this.category='all';
    const key=appCenterLoginKey();
    if(key){setAppCenterLoginKey(null);if(key==='mine'||key==='account')this.navigate('mine',key==='mine'?'reviews':'installed');else{const app=this.items.find(item=>item.key===key);if(app)this.select(app);}}
   }catch{}
  },
  async refreshPublicCatalog({append=false,page=1}={}){
   const tag=this.category==='all'||this.category==='mine'||this.category==='native'?'':this.category;
   try{
    const data=await loadAppCenterPublicCatalog({page,pageSize:this.publicPageSize,query:this.query.trim(),tag,append});
    if(this.centerUnmounted)return;
    this.publicPage=data.page;this.publicTotal=data.total;
    if(this.category!=='mine'&&this.category!=='native'&&!this.availableCategories.some(([id])=>id===this.category))this.category='all';
   }catch{}
  },
  onSearchInput(value){
   this.query=value;this.selectedId=null;this.showSuggestions=true;
   clearTimeout(this.searchDebounce);
   if(this.browseMode())this.searchDebounce=setTimeout(()=>{if(!this.centerUnmounted)this.refreshPublicCatalog({page:1});},250);
  },
  async clearSearch(){
   this.query='';this.showSuggestions=false;
   clearTimeout(this.searchDebounce);
   if(this.browseMode())await this.refreshPublicCatalog({page:1});
  },
  browseMode(){return this.category!=='mine'&&this.category!=='native';},
  retryCatalog(){return this.browseMode()?this.refreshPublicCatalog():this.refreshCatalog();},
  async loadMore(){if(appCenterPublicState.loading||!this.publicTotal||this.publicTotal<=this.publicItems.length)return;await this.refreshPublicCatalog({append:true,page:this.publicPage+1});},
  async refreshStats(){const sequence=this.statsSequence=(this.statsSequence||0)+1;this.statsLoading=true;this.statsError='';this.stats.mine={};this.stats.acquired={};this.stats.authenticated=false;try{const value=await loadAppCenterStats();if(!this.centerUnmounted&&this.statsSequence===sequence)this.stats=value;}catch{if(!this.centerUnmounted&&this.statsSequence===sequence)this.statsError='暂时无法加载';}finally{if(!this.centerUnmounted&&this.statsSequence===sequence)this.statsLoading=false;}},
  isInstalled(app){return app.source==='public'?false:isItemInstalled(app,this.installed,this.installedComponents);},
  image(url,cls,alt){return url&&!this.failedImages[url]?h('img',{key:url,class:cls,src:url,alt,loading:'lazy',onError:()=>{this.failedImages[url]=true;}}):null;},
  tile(app,cls){return h('div',{class:cls},[app.source!=='public'&&app.kind==='web'?h(AppCenterAppIcon,{appId:app.key}):h('span',{class:'ac-native-icon'},[this.image(app.icon,'',app.name)||app.name.charAt(0)])]);},
  select(app){setAppCenterLoginKey(null);this.selectedId=app.key;this.showSuggestions=false;this.ratingNote='';this.activeMedia=null;this.previewSize=app.row?.size||'2x2';this.previewRow=app.row?JSON.parse(JSON.stringify(app.row)):null;if(app.source!=='public')this.refreshStats();},
  action(app,addAnother=false,recover=false){
   if(app.source==='public')return null;
   const installed=this.isInstalled(app),native=app.kind==='native',detail=this.selectedId===app.key,open=installed&&native&&!addAnother,disabled=installed&&!native;
   const label=open?'打开':disabled?'已添加':addAnother?'再添加一个':recover?'重新添加':'添加';
   return h('button',{type:'button',class:['ac-action',addAnother?'ac-action-secondary':null],disabled,title:open?'打开桌面上已保存的应用':label,'aria-label':label+' '+app.name,onClick:async event=>{event.stopPropagation();if(open)openAppCenterWidget(app.row);else if(native)this.addNative(detail?this.previewRow:app.row,detail?this.previewSize:app.row.size||'2x2');else await addAppCenterApp(app.key);}},[icon(open?'open':disabled?'check':'download',11),label]);
  },
  addNative(row,size){addAppCenterWidget(row,size);},
  categoryButton([id,label,glyph]){return h('button',{key:id,type:'button',class:'ac-category','aria-current':this.category===id&&!this.query?'page':null,onClick:()=>this.navigate(id)},[icon(glyph,15),h('span',{class:'ac-category-name'},label)]);},
  accountEntry(){
   const user=this.stats.authenticated?this.stats.user:null,name=user?.nickname||user?.username,label=name||(this.statsLoading||this.statsError?'账户':'登录');
   return h('button',{type:'button',class:'ac-account','aria-label':label,title:label,'aria-current':this.category==='mine'&&!this.query?'page':null,onClick:()=>{if(this.stats.authenticated||this.statsError)this.navigate('mine');else if(!this.statsLoading)this.login('account');}},[
    h('span',{class:'ac-avatar','aria-hidden':'true'},[this.image(user?.avatar,'','')||name?.charAt(0)||icon('user',18)]),h('span',{class:'ac-name'},label)]);
  },
  listRow(app,{review=false,recover=false,rank=0}={}){
   const row={key:app.key,class:'ac-list-item','data-app-id':app.key,'aria-label':app.name};
   if(app.unavailable)return h('article',row,[h('div',{class:'ac-row-main'},[h('span',{class:'ac-row-text'},[h('span',{class:'ac-name'},app.name),h('small',null,'已下架')])])]);
   const meta=rank?ratingLabel(app.source==='public'?app.rating:itemStats(this.stats,app.key)):review?'我的评分：'+this.stats.mine[app.key]+' 星':summaryText(app);
   return h('article',row,[
    rank?h('span',{class:'ac-rank'},rank):null,
    h(review?'div':'button',review?{class:'ac-row-main'}:{type:'button',class:'ac-row-main','aria-label':'查看 '+app.name,onClick:()=>this.select(app)},[this.tile(app,'ac-row-icon'),h('span',{class:'ac-row-text'},[h('span',{class:'ac-name'},app.name),meta?h('small',null,meta):null])]),
    review?h('button',{type:'button',class:'ac-action ac-action-secondary','aria-label':'删除 '+app.name+' 的评分',disabled:this.ratingBusy,onClick:()=>this.removeRating(app)},'删除'):this.action(app,false,recover)]);
  },
  featured(app){
   const cover=this.image(visibleCover(app,this.failedImages),'ac-cover-image','');
   return h('article',{key:app.key,class:'ddli-app-center-app-card ac-item ac-card-featured',style:cover?null:{background:itemCoverGradient(this,app.icon)},'data-app-id':app.key},[
    cover,h('div',{class:'ac-hero-shade'}),
    h('button',{type:'button',class:'ac-feature-link','aria-label':'查看 '+app.name,onClick:()=>this.select(app)}),
    h('div',{class:'ac-hero-info'},[h('h3',null,app.name),h('p',null,summaryText(app)),this.action(app)])]);
  },
  widgetCollection(){
   const candidates=this.items.filter(app=>app.row?.type==='component'&&(app.featured||itemStats(this.stats,app.key).adds>0));
   if(!candidates.length)return null;
   const apps=sortAppCenterItems(candidates,'hot',this.stats).slice(0,8);
   const title=itemStats(this.stats,apps[0].key).adds?'热门组件推荐':'精选组件推荐';
   return h('section',{class:'ac-collection'},[
    h('div',{class:'ac-collection-art'},[
     h('h3',{class:'home-widget-title'},[h('strong',null,title)]),
     h('span',{class:'home-widget-list','aria-hidden':'true'},[1,2,3].map(row=>h('span',{key:row,class:'vue3-marquee horizontal'},[0,1].map(copy=>h('span',{key:copy,class:'marquee'},Array.from({length:10},(_,i)=>h('img',{key:i,alt:'',draggable:false,src:'/ddli.cn/aitab-home-widgets/icon-'+row+'-'+(i%5+1)+'.webp'})))))))
    ]),
    h('div',{class:'ac-list'},apps.map(app=>this.listRow(app)))
   ]);
  },
  featuredSection(){
   const [lead,...picks]=this.filtered.slice(0,6);
   return h('section',{class:'ac-section ac-discovery'},[
    h('h2',{class:'ac-heading'},'发现'),
    lead?h('div',{class:'ac-showcase'},[this.featured(lead),picks.length?h('section',{class:'ac-picks'},[h('h3',null,'精选推荐'),...picks.map(app=>this.listRow(app))]):null]):h('p',{class:'ac-empty'},'暂无推荐应用')
   ]);
  },
  section(title,apps){return !apps.length?null:h('section',{class:'ac-section'},[h('h2',{class:'ac-heading'},title),h('div',{class:'ac-catalog'},apps.map(app=>{
   const cover=this.image(visibleCover(app,this.failedImages),'ac-cover-image','');
   return h('article',{key:app.key,class:'ac-item ac-poster','data-app-id':app.key},[
    h('button',{type:'button',class:'ac-poster-link','aria-label':'查看 '+app.name,onClick:()=>this.select(app)},[
     h('span',{class:'ac-poster-art',style:cover?null:{background:itemCoverGradient(this,app.icon)}},[cover||this.image(app.icon,'ac-poster-watermark',''),this.tile(app,'ac-poster-icon'),this.isInstalled(app)?h('span',{class:'ac-installed',title:'已添加'},[icon('check',12)]):null]),
     h('span',{class:'ac-poster-body'},[h('span',{class:'ac-name'},app.name),h('span',{class:'ac-card-tags'},tags(app).slice(0,2).map(tagLabel).join(' · ')),h('span',{class:'ac-poster-desc'},summaryText(app))])
    ]),this.action(app)
   ]);
  }))]);},
  rankingSection(){
   const apps=this.ranking;
   if(!apps.length||this.statsError)return null;
   return h('section',{class:'ac-section ac-ranking'},[
    h('h2',{class:'ac-heading'},'人气榜'),
    h('div',{class:'ac-list'},apps.map((app,i)=>this.listRow(app,{rank:i+1})))]);
  },
  async removeRating(app){
   if(this.ratingBusy||!this.stats.mine[app.key]||!window.confirm('删除对「'+app.name+'」的评分？'))return;
   this.ratingBusy=true;this.ratingNote='';const sequence=++this.statsSequence;
   try{await removeAppCenterRating(app.key,this.stats.user?.userId);}
   catch(error){if(!this.centerUnmounted&&sequence===this.statsSequence)this.ratingNote=error.status===401?'请先登录':'评分未删除，请重试';}
   finally{if(!this.centerUnmounted){this.ratingBusy=false;this.refreshStats();}}
  },
  async rate(app,rating){
   if(this.ratingBusy)return;this.ratingBusy=true;this.ratingNote='';const sequence=++this.statsSequence;
   try{const value=await rateAppCenterApp(app.key,rating);if(this.centerUnmounted||this.statsSequence!==sequence)return;this.stats.items={...this.stats.items,[app.key]:{...this.stats.items[app.key],ratingCount:value.ratingCount,ratingAverage:value.ratingAverage}};this.stats.mine={...this.stats.mine,[app.key]:value.rating};if(this.selectedId===app.key)this.ratingNote='已保存 '+rating+' 星评分';}
   catch(error){if(!this.centerUnmounted&&this.statsSequence===sequence){this.stats.mine={};this.stats.authenticated=false;if(this.selectedId===app.key)this.ratingNote=error.status===401?'请先登录后评分':'评分未保存，请重试';}}
   finally{if(!this.centerUnmounted){this.ratingBusy=false;this.refreshStats();}}
  },
  rating(app){
   if(app.source==='public'){
    const stats=app.rating;
    return h('section',{class:'ac-detail-section'},[h('h3',null,'应用评分'),h('p',null,ratingLabel(stats)+(stats.count?' · '+stats.count+' 人评分':'')),h('p',{class:'ac-note'},'公开目录仅展示评分')]);
   }
   if(this.statsError)return h('section',{class:'ac-detail-section'},[h('h3',null,'应用评分'),h('div',{class:'ac-account-links',role:'alert'},[h('span',{class:'ac-note'},'评分暂不可用'),h('button',{type:'button',class:'ac-action',onClick:()=>this.refreshStats()},'重试')])]);
   const stats=itemStats(this.stats,app.key),mine=this.stats.mine[app.key]||0;return h('section',{class:'ac-detail-section'},[
   h('h3',null,'应用评分'),h('p',null,ratingLabel(stats)+(stats.count?' · '+stats.count+' 人评分':'')),
   h('div',{class:'ac-stars',role:'radiogroup','aria-label':'五星评分'},[1,2,3,4,5].map(value=>h('button',{type:'button',role:'radio','aria-label':value+' 星','aria-checked':mine===value,class:value<=mine?'ac-filled':'',disabled:this.ratingBusy||this.statsLoading,onClick:()=>this.stats.authenticated?this.rate(app,value):this.login(app.key)},'★'))),
   h('p',{class:'ac-note',role:'status'},this.ratingNote||(this.statsLoading?'正在加载评分…':mine?'已评 '+mine+' 星':'')),
   this.loginError?h('p',{class:'ac-note',role:'alert'},this.loginError):null]);},
  async login(key){
   if(this.loginBusy)return;this.loginBusy=true;this.loginError='';
   try{const {default:open}=await import('/chunks/create_login-dQijezXJ.js');if(this.centerUnmounted)return;open('login',{onSuccess:()=>setAppCenterLoginKey(key)});}
   catch{setAppCenterLoginKey(null);if(!this.centerUnmounted)this.loginError='登录暂不可用，请重试';}
   finally{if(!this.centerUnmounted)this.loginBusy=false;}
  },
  media(url){
   const source=videoSource(url);
   if(!source)return this.image(url,'','应用媒体预览');
   if(source.kind==='embed')return h('a',{href:url,target:'_blank',rel:'noopener noreferrer',class:'ac-play'},'在原网站观看视频');
   if(this.activeMedia!==url)return h('button',{type:'button',class:'ac-play','aria-label':'播放视频预览',onClick:()=>{this.activeMedia=url;}},[icon('tv',18),'播放视频']);
   return h('video',{key:url,src:source.src,controls:true,autoplay:true,playsinline:true,preload:'metadata','aria-label':'应用视频预览'});
  },
  preview(app){
   if(app.kind!=='native'||app.row.type!=='component')return null;
   return h('section',{class:'ac-detail-section'},[h('h3',null,'布局预览'),h('div',{class:'ac-preview widget-icon-item',style:{'--icon-size':'60px','--icon-padding':'24px','--icon-radius':'16px'}},[
    h(WidgetIconItem,{key:app.key,row:this.previewRow,initSize:this.previewSize,height:'220px','onUpdate:initSize':value=>{this.previewSize=value;},onAddToDesk:(row,size)=>this.addNative(row,size)}),
    h('p',{class:'ac-note'},this.previewSize)
   ])]);
  },
  detail(app){
   const installed=this.isInstalled(app),cover=this.image(visibleCover(app,this.failedImages),'ac-cover-image',''),media=app.media;
   const actions=[this.action(app),installed&&app.kind==='native'?this.action(app,true):null].filter(Boolean);
   return h('div',{class:'ac-detail'},[
    h('div',{class:'ac-detail-hero',style:{background:itemCoverGradient(this,app.icon)}},[cover,cover?h('div',{class:'ac-detail-shade'}):null,h('button',{type:'button',class:'ac-back',onClick:()=>{this.selectedId=null;}},[icon('back',12),'返回']),h('div',{class:'ac-detail-head'},[this.tile(app,'ac-detail-icon'),h('div',{class:'ac-detail-title'},[h('h2',null,app.name),h('div',{class:'ac-card-tags'},tags(app).slice(0,3).map(tagLabel).join(' · '))])])]),
    actions.length?h('div',{class:'ac-detail-actions'},actions):null,
    h('div',{class:'ac-detail-body'},[
     this.preview(app),
     media.length?h('section',{class:'ac-detail-section'},[h('h3',null,'预览'),h('div',{class:'ac-media'},media.map(url=>h('div',{key:url,class:'ac-media-item'},[this.media(url)])))]):null,
     h('section',{class:'ac-detail-section'},[h('h3',null,'应用介绍'),h('div',{class:'ac-desc'},description(app.description||app.summary))]),
     h('section',{class:'ac-detail-section'},[h('h3',null,'标签'),h('div',{class:'ac-tags'},[h('span',{class:'ac-tag'},kindLabel(app)),...tags(app).map(tag=>h('span',{key:tag,class:'ac-tag'},tagLabel(tag))),...(app.devices||[]).map(device=>h('span',{key:'device-'+device.device,class:'ac-tag'},device.display||device.device))])]),
     this.rating(app)
    ])
   ]);
  },
  accountPage(){
   const reviews=this.mineTab==='reviews',recover=this.mineTab==='recover',privateView=reviews||recover;
   const link=(text,click,attrs={})=>h('button',{type:'button',class:'ac-action ac-action-secondary',onClick:click,...attrs},text);
   const heading=h('div',{class:'ac-account-links'},[h('h2',{class:'ac-heading'},reviews?'评分与评价':'我的应用'),reviews?link('返回我的应用',()=>this.navigate('mine')):link('评分与评价',()=>{if(!this.stats.authenticated){if(!this.statsError)this.login('mine');return;}this.navigate('mine','reviews');this.refreshStats();},{disabled:this.statsLoading||!!this.statsError})]);
   const filters=!reviews&&(this.stats.authenticated||recover)?h('div',{class:'ac-filters',role:'group','aria-label':'应用位置'},[
    link('在桌面上',()=>{this.mineTab='installed';},{'aria-pressed':!recover}),
    link('不在当前桌面',()=>{this.mineTab='recover';},{'aria-pressed':recover})]):null;
   let content;
   if(privateView&&this.statsLoading)content=h('p',{role:'status'},reviews?'正在加载评价…':'正在加载应用…');
   else if(privateView&&this.statsError)content=h('div',{role:'alert'},[this.statsError,link('重试',()=>this.refreshStats())]);
   else if(privateView&&!this.stats.authenticated)content=h('div',null,[h('p',null,reviews?'登录后查看我的评分':'登录后找回应用'),link('登录',()=>this.login(reviews?'mine':'account'))]);
   else {
    const apps=recover?this.recoverable:this.filtered;
    content=apps.length?h('div',{class:'ac-list'},apps.map(app=>this.listRow(app,{review:reviews,recover}))):h('div',{class:'ac-empty'},[reviews?'尚未评价应用':recover?'没有需要重新添加的应用':'尚未添加应用',!privateView?link('发现应用',()=>this.navigate('all')):null]);
   }
   return h('div',{class:'ac-scroll'},[h('section',{class:'ac-account-page'},[heading,filters,this.loginError?h('p',{role:'alert'},this.loginError):null,this.ratingNote?h('p',{role:'status'},this.ratingNote):null,content])]);
  },
  moreButton(){return this.publicTotal>this.publicItems.length?h('div',{class:'ac-more'},[h('button',{type:'button',class:'ac-action',onClick:()=>this.loadMore()},'加载更多')]):null;},
  listing(){
   const query=this.query.trim();if(this.category==='mine'&&!query)return this.accountPage();
   if(this.category==='native'){
    if(!this.filtered.length)return h('div',{class:'ac-scroll'},[h('div',{class:'ac-empty'},[query?'没有找到应用':'暂无桌面组件',query?h('button',{type:'button',class:'ac-action',onClick:()=>{this.query='';this.showSuggestions=false;}},'清空搜索'):null])]);
    return h('div',{class:'ac-scroll'},[!query?this.widgetCollection():null,!query?this.rankingSection():null,this.section(query?'“'+query+'”':labels.get(this.category),this.filtered)].filter(Boolean));
   }
   const home=!query&&this.category==='all';
   if(home)return h('div',{class:'ac-scroll'},[this.featuredSection(),this.section('全部应用',this.filtered),this.moreButton()]);
   if(!this.filtered.length)return h('div',{class:'ac-scroll'},[h('div',{class:'ac-empty'},[query?'没有找到应用':this.publicItems.length?'当前分类暂无应用':'暂无可浏览的应用',query?h('button',{type:'button',class:'ac-action',onClick:()=>{this.query='';this.showSuggestions=false;}},'清空搜索'):null])]);
   return h('div',{class:'ac-scroll'},[!query?this.rankingSection():null,this.section(query?'“'+query+'”':labels.get(this.category),this.filtered),this.moreButton()]);
  },
  searchField(){return h('div',{class:'ac-search-wrap'},[
    h('div',{class:'ac-search-field'},[icon('search',14),h('input',{class:'ac-search',type:'search',placeholder:'搜索应用','aria-label':'搜索应用',value:this.query,onInput:event=>this.onSearchInput(event.target.value),onFocus:()=>{this.showSuggestions=!!this.query.trim();},onBlur:()=>{this.showSuggestions=false;},onKeydown:event=>{if(event.key==='Enter'){clearTimeout(this.searchDebounce);if(this.browseMode())this.refreshPublicCatalog({page:1});}if(event.key==='Escape'||event.key==='Enter')this.showSuggestions=false;}}),this.query?h('button',{type:'button',class:'ac-clear','aria-label':'清空搜索',onClick:()=>this.clearSearch()},[icon('x',12)]):null]),
    this.showSuggestions&&this.suggestions.length?h('div',{class:'ac-suggestions'},this.suggestions.map(app=>h('button',{key:app.key,type:'button',class:'ac-suggestion',onMousedown:event=>event.preventDefault(),onClick:()=>this.select(app)},[this.tile(app,'ac-suggestion-icon'),h('span',{class:'ac-suggestion-name'},app.name),h('small',null,tagLabel(tags(app)[0]))]))):null
  ]);}
 },
 render(){const browse=this.browseMode(),loading=browse?appCenterPublicState.loading:appCenterCatalogState.loading,error=browse?appCenterPublicState.error:appCenterCatalogState.error,statsAlert=!browse&&this.statsError&&!(this.category==='mine'&&this.mineTab!=='installed'&&!this.query);return h('div',{class:'ddli-app-center',style:{paddingTop:this.headerHeight+'px'}},[h('style',null,css),window.__aitab_is_new_window_standalone__&&!this.parentNativeDialog?h(nativeDialogHost.default):null,h('div',{class:'ac-layout'},[
  h('aside',{class:'ac-sidebar'},[this.searchField(),h('nav',{class:'ac-nav','aria-label':'应用分类'},this.availableCategories.map(category=>this.categoryButton(category))),this.accountEntry()]),
  h('main',{class:'ac-main'},[loading?h('p',{class:'ac-status',role:'status'},'正在加载应用目录…'):error?h('div',{class:'ac-status',role:'alert'},[error,h('button',{type:'button',class:'ac-action',onClick:()=>this.retryCatalog()},'重试')]):this.selected?this.detail(this.selected):[statsAlert?h('div',{class:'ac-status',role:'alert'},[this.statsError,h('button',{type:'button',class:'ac-action',onClick:()=>this.refreshStats()},'重试')]):null,this.listing()]])
 ])]);}
};
