import {createHash} from 'node:crypto';
import {projectSettingsAboutIcon} from './project-brand.mjs';

export const searchPanelPath='/chunks/search-DE3ncae_.js';
export const iconPanelPath='/chunks/icon-Df1gUEe2.js';
export const switchControlPath='/chunks/d-switch-CMniSRiA.js';
export const sliderControlPath='/chunks/d-slider-ipSFEuTO.js';
export const elementPlusPath='/chunks/vendor-element-plus-n6HoeMX0.js';

const pins=new Map([
 [searchPanelPath,'e83a4a5365de65e6f2c795a78be240810d3da64f3c3e648d4c1dedf7bda2b51e'],
 [iconPanelPath,'f70ec6c5c0ccffc8064b5697b9dc8fbfb2db6fb8417773b4a2d7251670ae95e1'],
 [switchControlPath,'0df618fa6186a02446e5903baf3539ea5085b5e14abc1bf9522c268dbe8570de'],
 [sliderControlPath,'b8711842826a5792ca09506da624f2758370704678d7e90b3aa3de9c7ab24e8f'],
 [elementPlusPath,'91da724ddcccbf88ded74d19762824c3c1e9952783ca6424d44cd52b53a246e2'],
]);

export const settingsPanelPaths=[...pins.keys()];

function once(source,before,after){
 if(source.split(before).length!==2)throw Error('ITAB_PANEL_SEAM_CHANGED');
 return source.replace(before,after);
}

/**
 * Adapt pinned settings panels and shared controls for standalone web delivery.
 * @param {string} path
 * @param {Buffer} bytes
 * @returns {Buffer}
 */
export function adaptItabSettingsPanel(path,bytes){
 if(!pins.has(path)||createHash('sha256').update(bytes).digest('hex')!==pins.get(path))throw Error('ITAB_PANEL_MODULE_CHANGED');
 let source=bytes.toString();
 if(path===searchPanelPath){
  // Global tab search requires Chromium extension host permissions unavailable on standalone web.
  return Buffer.from(once(source,'const I=i(!0);s();','const I=i(!1);'));
 }
 if(path===switchControlPath){
  return Buffer.from(once(source,'size:"small","model-value":s.modelValue','size:"small","aria-label":s.title,"model-value":s.modelValue'));
 }
 if(path===sliderControlPath){
  return Buffer.from(once(source,'size:"small","data-content":"12","model-value":u.modelValue','size:"small","data-content":"12","aria-label":u.title,"model-value":u.modelValue'));
 }
 if(path===elementPlusPath){
  // Element Plus names the slider thumb, but does not pass that name to its number input.
  source=once(source,'ref:"input","model-value":B(ee),class:se(B(r).e("input"))','ref:"input","aria-label":e.ariaLabel,"model-value":B(ee),class:se(B(r).e("input"))');
  return Buffer.from(once(source,'["model-value","class","step","disabled","controls","min","max","precision","size","onUpdate:modelValue","onChange"]','["aria-label","model-value","class","step","disabled","controls","min","max","precision","size","onUpdate:modelValue","onChange"]'));
 }
 const previewStart=source.indexOf('n[14]||(n[14]=[u("svg",');
 const previewEnd=source.indexOf('),4)])]),_:2}',previewStart);
 if(previewStart<0||previewEnd<0)throw Error('ITAB_ICON_PREVIEW_SEAM_CHANGED');
 const preview='data:image/svg+xml,'+encodeURIComponent(projectSettingsAboutIcon);
 source=source.slice(0,previewStart)+'n[14]||(n[14]=[u("img",{src:'+JSON.stringify(preview)+',class:"w-full h-full",alt:""},null,-1)]'+source.slice(previewEnd);
 source=once(
  source,
  'u("div",{onClick:z,class:"setting-panel ac mt10",style:{padding:"0px 16px",color:"#ff5a5d"}},"重置图标布局")',
  'u("div",{class:"setting-panel mt10 ddli-settings-row-card"},[u("div",{class:"ddli-settings-row-copy"},[u("h3",{class:"ddli-settings-card-title"},"重置图标布局"),u("p",{class:"ddli-settings-card-desc"},"将图标排列、大小和间距恢复为默认配置。")]),u("button",{type:"button",onClick:z,class:"ddli-settings-action ddli-settings-danger"},"重置图标布局")])'
 );
 return Buffer.from(source);
}
