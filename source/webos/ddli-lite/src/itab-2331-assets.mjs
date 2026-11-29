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
 return Buffer.from('export {ossUpload as uploadPrivateImage} from "/ddli.cn/native-asset-upload.mjs";\nexport async function ossUpload(){throw Error("图片上传暂不可用");}\n');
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
 source=replaceOnce(source,'import{ossUpload as de}', 'import{uploadPrivateImage as de}');
 source=replaceOnce(source,'import{a as ne}from"./lrz.all.bundle-DMvh7wK0.js";', '');
 source=replaceOnce(source,'import{dToast as pe}from"./index-DKZ-j5Z1.js";', '');
 source=replaceOnce(source,'const o=Q(),a=Z(),r=E(),l=()=>', 'const o=Q(),a=Z(),r=E(),uploaded=E(null),uploading=E(!1),l=()=>');
 source=replaceOnce(source,
  'async function i(e){if(e.size/1024/1024>20)return void m.error("不能超过20MB!");if(!Ne.includes(e.raw.type))return void m.error("不支持的类型文件!");let r=await ne(e.raw,{width:3840,quality:.96}),l=r.file.type.split("/").pop(),i=o.value._id,t=`itab/wallpaper/${b().format("YYYYMM")}/${i}.${l}`;pe("上传中...","loading"),de({path:t,file:r.file}).then(e=>{let o=(new Date).getTime(),r=e;a.value.wallpaper.src=ce(r,3840,2160,96),a.value.wallpaper.src=`${a.value.wallpaper.src}&t=${o}`,a.value.wallpaper.type=4,a.value.wallpaper.name=i,a.value.wallpaper.thumb=ce(r,300,180),a.value.wallpaper.thumb=`${a.value.wallpaper.thumb}&t=${o}`,a.value.wallpaper.time=0,pe("上传成功","check"),oe("baseConfig")})}',
  'async function i(e){const owner=o.value._id;if(!owner||uploading.value)return;uploaded.value=null;uploading.value=!0;try{const url=await de({file:e.raw});if(o.value._id===owner)uploaded.value={owner,url}}catch(error){m.error(error.message||"图片上传失败")}finally{uploading.value=!1}}');
 source=replaceOnce(source,'使用自定义壁纸', '上传图片');
 source=replaceOnce(source,'请登录后使用壁纸上传功能', '请登录后上传图片');
 source=replaceOnce(source,'drag:"",disabled:!D(o)._id,"show-file-list":!1','drag:"",disabled:!D(o)._id||uploading.value,"show-file-list":!1');
 source=replaceOnce(source,'"on-change":i,accept:Ne','onChange:i,accept:Ne');
 source=replaceOnce(source,'支持 jpg/png/bmp,fif/webp等格式','JPG、PNG、GIF、WebP，最大 20 MiB');
 source=replaceOnce(source,'default:k(()=>[F("div",{class:M([{isDidabled:!D(o)._id},"local-img d-flex-center"])},[4==D(a).wallpaper.type&&D(a).wallpaper.src?(x(),S(D(n),{key:0,style:{width:"100%",height:"100%"},fit:"cover",src:D(a).wallpaper.thumb},null,8,["src"])):(x(),y("div",He,[_(d,{size:40},{default:k(()=>[_(D(ge))]),_:1}),t[7]||(t[7]=F("p",{class:"f14"},"选择图片",-1))]))],2)]),_:1},8,["disabled"])',
  'default:k(()=>[F("div",{class:M([{isDidabled:!D(o)._id},"local-img d-flex-center"])},[F("div",He,[_(d,{size:40},{default:k(()=>[_(D(ge))]),_:1}),F("p",{class:"f14"},uploading.value?"上传中…":"选择图片",1)])],2)]),_:1},8,["disabled"]),uploaded.value&&uploaded.value.owner===D(o)._id?(x(),y("a",{key:1,href:uploaded.value.url,target:"_blank",rel:"noopener noreferrer",class:"mt-2"},"打开图片",8,["href"])):H("",!0)');
 source=replaceOnce(source,' iTab是一款个人维护的产品，建议有条件的同学使用第三方图床工具上传壁纸，减轻iTab服务器压力 ','使用在线图片链接时，图片将由该链接的服务提供商提供。');
 return Buffer.from(source);
}
