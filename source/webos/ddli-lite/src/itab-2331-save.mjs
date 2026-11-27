import {createHash} from 'node:crypto';
export const saveModulePath='/chunks/save_config-C9LmUyD5.js';
export function adaptItabSaveModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='8c29d9740ba85e91b186919e678a6e8e53510b408bc169bd954e81c71546bad4')throw Error('ITAB_SAVE_MODULE_CHANGED');
 return Buffer.from(`import {s as originalSave} from './public-api-DXJvg-5P.js';
import {a as useBase,b as useNav} from './stocksCache-Bg9B71aN.js';
import {saveLayout} from '/ddli.cn/layout-sync.mjs';
import {createSaveScheduler} from '/ddli.cn/save-scheduler.mjs';
function save(field,mode){
 if(localStorage.getItem('ddli2331-cache-owner')&&(!field||['baseConfig','navConfig','unionConfig'].includes(field))){
  const desktop={schemaVersion:1,baseConfig:useBase().value,navConfig:useNav().value,unionConfig:JSON.parse(localStorage.getItem('unionConfig')||'[]')};
  return saveLayout(JSON.parse(JSON.stringify(desktop)));
 }
 return originalSave(field,mode);
}
const queue=createSaveScheduler({save,onError:error=>{window.dispatchEvent(new CustomEvent('ddli-sync-error',{detail:error}));if(navigator.onLine&&error.code!=='LAYOUT_CONFLICT')alert('保存未完成，请稍后重试；暂时不要退出页面。');}});
window.addEventListener('beforeunload',event=>queue.beforeUnload(event));
export const SAVE_CONFIG=(field,immediate,mode)=>{window.dispatchEvent(new Event('ddli-sync-dirty'));return queue.schedule(field,immediate,mode);};
export const FLUSH_CONFIG=()=>queue.flush();
`);
}
