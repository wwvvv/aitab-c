import {createHash} from 'node:crypto';
export const linkModulePath='/chunks/urlTo-DyWfY2GI.js';
export function adaptItabLinks(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!=='5c1272ac5681f6a1f38ee6d0d87203efd339d1e0da2dd83a9d2879c8f751b8d8')throw Error('ITAB_LINK_MODULE_CHANGED');
  const source=bytes.toString(),seam='function m(n,m,p){';
  if(source.split(seam).length!==2)throw Error('ITAB_LINK_SEAM_CHANGED');
  const guard='if(m&&m.type!=="folder"&&(m.url==="chrome://extensions/"||m.url==="chrome://extensions"))return void ddliExtensionMessageBox.alert("网页版无法直接打开浏览器的扩展管理。请从浏览器右上角菜单进入扩展管理；Chrome 通常在“扩展程序”中，Edge 通常在“扩展”中。","扩展管理",{confirmButtonText:"知道了",closeOnClickModal:false}).catch(()=>{});';
  const historyGuard='if(m&&m.type!=="folder"&&(m.url==="chrome://history/"||m.url==="chrome://history"))return void ddliExtensionMessageBox.alert("网页版无法直接打开浏览器的历史记录。请从浏览器右上角菜单进入“历史记录”。AiTab 不会通过此入口读取或上传您的浏览历史。","历史记录",{confirmButtonText:"知道了",closeOnClickModal:false}).catch(()=>{});';
  const bookmarksGuard='if(m&&m.type!=="folder"&&(m.component==="bookmarks"||m.url==="chrome://bookmarks/"||m.url==="chrome://bookmarks"))return void ddliExtensionMessageBox.alert("请从浏览器右上角菜单打开书签管理；Chrome 通常在“书签”中，Edge 通常在“收藏夹”中。网页版不通过此入口读取、修改或上传您的浏览器书签。","书签管理",{confirmButtonText:"知道了",closeOnClickModal:false}).catch(()=>{});';
  const target='let _=d.value.open&&d.value.open.iconBlank?"_blank":"_self";';
  if(source.split(target).length!==2)throw Error('ITAB_LINK_SEAM_CHANGED');
  const home='if(m&&m.url==="aitab://ddli-home")return void window.open(location.origin+"/",_,"noopener,noreferrer");';
  const frame='if(m&&m.insetType==="iframe")return void r(m,p);';
  return Buffer.from('import {L as ddliExtensionMessageBox} from "./vendor-element-plus-n6HoeMX0.js";\n'+source.replace(seam,seam+guard+historyGuard+bookmarksGuard).replace(target,target+home+frame));
}
