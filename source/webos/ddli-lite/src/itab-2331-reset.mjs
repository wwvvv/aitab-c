import {createHash} from 'node:crypto';
export const resetModulePath='/chunks/reset-C3EwlGNx.js';
export const resetConfigModulePath='/chunks/reset_config-b-gkwzGB.js';
function pinned(bytes,hash){if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('ITAB_RESET_MODULE_CHANGED');return bytes.toString();}
export function adaptItabResetModule(bytes){
 let source=pinned(bytes,'e1e5adf971986e6515f87324994034af07f8c2944cc3f7df27a8d815cd2fcb13');
 const start=source.indexOf('function _(i){'),end=source.indexOf('}(),(s,e)=>',start);
 if(start<0||end<start)throw Error('ITAB_RESET_SEAM_CHANGED');
 // Keep the existing reset implementation and its confirmation.
 source=source.slice(0,start)+'function _(kind){void t(kind)}return (s,e)=>'+source.slice(end+11);
 const replace=(before,after)=>{if(source.split(before).length!==2)throw Error('ITAB_RESET_RENDER_CHANGED');source=source.replace(before,after)};
 replace('重置成默认配置，如壁纸、布局，但不会重置图标','恢复默认壁纸和布局，保留图标分组');
 replace('重置您的图标成默认','恢复默认图标分组和链接，保留壁纸和布局');
 replace('onClick:e[0]||(e[0]=s=>_("base"))','"aria-label":"重置设置",onClick:e[0]||(e[0]=s=>_("base"))');
 replace('onClick:e[1]||(e[1]=s=>_("icon"))','"aria-label":"重置图标",onClick:e[1]||(e[1]=s=>_("icon"))');
 return Buffer.from(source);
}
export function adaptItabResetConfig(bytes){
 pinned(bytes,'59541bf712cc2d03ed13dbef25c908632ecc0a85370b9a462d7741b7ca630cf8');
 return Buffer.from(`import {L as messageBox} from './vendor-element-plus-n6HoeMX0.js';
import {nativeBridge} from '/ddli.cn/native-bridge.mjs';
import {FLUSH_CONFIG} from './save_config-C9LmUyD5.js';
import {createDesktopReset} from '/ddli.cn/desktop-reset.mjs';
const reset=createDesktopReset({storage:localStorage,fetchImpl:fetch,bridge:nativeBridge,flush:FLUSH_CONFIG,reload:()=>location.reload(),
 confirm:async({kind,template})=>{
 const scope=kind==='icon'?'只替换图标分组及链接映射，保留壁纸和布局':'只替换壁纸、布局等设置，保留图标分组';
 try{await messageBox.confirm('采用本站默认模板版本 '+template.version+'。'+scope+'。便签和待办不变，取消不会重置。','重置预览',{
 center:true,type:'warning',confirmButtonText:'确认重置',cancelButtonText:'取消',closeOnClickModal:false});return true;}
 catch(error){if(error==='cancel'||error==='close')return false;throw error;}
 }});
export async function R(kind){try{return await reset(kind)}catch(error){
 await messageBox.alert(error.message||'重置未完成，请刷新核对后重试','重置未完成',{type:'error',confirmButtonText:'知道了'}).catch(()=>{});
 return {cancelled:false,failed:true};}}
`);
}
