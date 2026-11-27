export const assetUploadModulePath='/chunks/ossClient-Cc8MaadD.js';
export const customIconModulePath='/chunks/CustomAdd-B29J5Fmj.js';
export const assetWebsiteModulePath='/chunks/index-C3xmfr-9.js';
export const assetWallpaperModulePath='/chunks/index-CEPrUn3D.js';

// The inventory is verified before these narrowly scoped, fail-closed replacements.
function replaceOnce(source,before,after){
 if(source.split(before).length!==2)throw Error('ITAB_ASSET_UPLOAD_SEAM_CHANGED');
 return source.replace(before,after);
}
export function adaptItabAssetUpload(){
 return Buffer.from('export {ossUpload} from "/ddli.cn/native-asset-upload.mjs";\n');
}
export function adaptItabCustomIcon(bytes){
 let source=replaceOnce(bytes.toString(),'b({path:t,file:H.bolb}).then(async o=>{C.src=`https://files.itab.link/${t}`','b({path:t,file:H.bolb}).then(async o=>{C.src=o');
 source=replaceOnce(source,'自定义iTab桌面图标内容','自定义桌面图标内容');
 return Buffer.from(source);
}
export function adaptItabAssetWebsite(bytes){
 let source=bytes.toString();
 source=replaceOnce(source,'await O({path:a,file:g.bolb});u.src=`https://files.itab.link/${a}`','u.src=await O({path:a,file:g.bolb})');
 source=replaceOnce(source,'await O({path:t,file:a});u.src=`https://files.itab.link/${t}`','u.src=await O({path:t,file:a})');
 return Buffer.from(source);
}
export function adaptItabAssetWallpaper(bytes){
 let source=bytes.toString();
 source=replaceOnce(source,'a.value.wallpaper.src=ce(r,3840,2160,96),a.value.wallpaper.src=`${a.value.wallpaper.src}&t=${o}`','a.value.wallpaper.src=r+(r.includes("?")?"&":"?")+"t="+o');
 source=replaceOnce(source,'a.value.wallpaper.thumb=ce(r,300,180),a.value.wallpaper.thumb=`${a.value.wallpaper.thumb}&t=${o}`','a.value.wallpaper.thumb=a.value.wallpaper.src');
 source=replaceOnce(source,' iTab是一款个人维护的产品，建议有条件的同学使用第三方图床工具上传壁纸，减轻iTab服务器压力 ','使用在线图片链接时，图片将由该链接的服务提供商提供。');
 return Buffer.from(source);
}
