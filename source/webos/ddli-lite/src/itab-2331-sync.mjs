import {createHash} from 'node:crypto';
export const syncModulePath='/chunks/public-api-DXJvg-5P.js';
export const statisticsModulePath='/chunks/statistics-CJAFK6eX.js';
export function adaptItabStatisticsModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='9f9c2eeef1619364becc88b38f524f2dca96b932cc91f50c681099522f3020e0')throw Error('ITAB_STATISTICS_MODULE_CHANGED');
 const source=bytes.toString();
 const overwrite='u.value.searchEngine.forEach(e=>{"baidu"===e.key?e.href=`https://www.baidu.com/s?wd=%s&tn=${o}&ie=utf-8`:"360"===e.key&&r?e.href=r:e.href=i[e.key]||e.href});';
 if(source.split(overwrite).length!==2)throw Error('ITAB_STATISTICS_SEAM_CHANGED');
 // Keep identity-owned saved URLs, including custom engines. Remote public
 // initialization must not silently rewrite them before unrelated settings save.
 return Buffer.from(source.replace(overwrite,''));
}
export function adaptItabSyncModule(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='0984315b8978e9ace0272a8b549e94d74609c521ab411226b10a8a4477f87d71')throw Error('ITAB_SYNC_MODULE_CHANGED');
 let source=bytes.toString();
 for(const [before,after] of [
  ['P=i=>{',`P=async i=>{if(Object.hasOwn(i,'unionConfig')){if(!Array.isArray(i.unionConfig))throw Error('桌面链接映射格式异常');localStorage.setItem('unionConfig',JSON.stringify(i.unionConfig));}`],
  ['j.value=i.baseConfig','j.value=ddliInitializeNativePreferences(i.baseConfig,{language:window.navigator.language,dark:window.matchMedia("(prefers-color-scheme: dark)").matches})'],
  // A failure after the request succeeds can be a local write failure; keep
  // its notifications even offline rather than treating it as a network error.
  ['.catch(()=>{w("备份失败","close"),','.catch(error=>{if(navigator.onLine!==false||ddliRequestSucceeded){w("备份失败","close"),'],
  ['duration:3e3,showClose:!0})})})};function q','duration:3e3,showClose:!0})})}return {ddliSaveFailed:true,error}})};function q'],
  ['h({saveType:a,...u}).then(()=>{','await h({saveType:a,...u}).then(result=>{ddliRequestSucceeded=true;I.value.ddliDesktopRevision=result.data?.ddliDesktopRevision??I.value.ddliDesktopRevision;'],
  ['w("备份中...","loading"),await h(', 'let ddliRequestSucceeded=false;return await h('],
  ['setTimeout(()=>{w("备份成功","check")},260)','void 0'],
  // DDLI revisions own synchronization; the legacy timestamp request is a no-op
  // and must not become a detached, potentially rejected second account request.
  ['_(c.asyncParams)||p(c.asyncParams),',''],
  ['M=["baseConfig","navConfig","notes","todo","todoFolder","stocks","exchangerate","daysMatter"]','M=["baseConfig","navConfig","notes","todo","todoFolder"]'],
  ['&&C.hydrateTodos(i.todo)','&&await C.hydrateTodos(i.todo)'],
  ['&&C.hydrateFolders(i.todoFolder)','&&await C.hydrateFolders(i.todoFolder)'],
  ['&&E.hydrateNotes(i.notes)','&&await E.hydrateNotes(i.notes)'],
  // The bridge applies accepted data inside its queue. Applying the response
  // again here can roll back later queued work and invalidate its confirmation.
  ['P(e),w("同步成功"','w("同步成功"'],
 ]){if(source.split(before).length!==2)throw Error('ITAB_SYNC_SEAM_CHANGED');source=source.replace(before,after);}
 if(source.split('itabAsyncTime').length!==6)throw Error('ITAB_SYNC_TIMESTAMP_SEAM_CHANGED');
 source=source.replaceAll('itabAsyncTime','aitabAsyncTime');
 return Buffer.from("import {initializeNativePreferences as ddliInitializeNativePreferences} from '/ddli.cn/native-preferences.mjs';\n"+source);
}


