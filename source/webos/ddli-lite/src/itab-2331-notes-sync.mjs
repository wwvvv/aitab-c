import {createHash} from 'node:crypto';
export const notesSyncModulePath='/chunks/sync-c56rjk-T.js';
export function adaptItabNotesSync(bytes){
 if(createHash('sha256').update(bytes).digest('hex')!=='9719ccb98c77c05537ff60c8ef92ca4ca6e05447e1752c02eb865c9e341e7456')throw Error('ITAB_NOTES_SYNC_CHANGED');
 let source=bytes.toString();
 const before='try{await _({migrate:t})}catch{}finally{';
 if(source.split(before).length!==2)throw Error('ITAB_NOTES_SYNC_SEAM_CHANGED');
 source=source.replace(before,'try{await _({migrate:t})}catch{ddliSyncFailures++}finally{');
 return Buffer.from('let ddliSyncFailures=0;\n'+source+`
export async function flushNotesForHistory(){
 if(!S())throw Error('请先登录并启用便签同步');
 const failures=ddliSyncFailures;
 T.cancel();
 if(u)await u;
 if(ddliSyncFailures!==failures)throw Error('便签同步失败，请保留当前页面后重试');
 if(w.needed||w.upgrading)throw Error('请先完成便签V2升级');
 await I();
 const store=s();
 if(!S()||ddliSyncFailures!==failures||w.needed||w.upgrading||!w.synced||store.getLastSyncSince()<=0)
  throw Error('便签同步尚未完成');
 if(store.collectPushItems().length)throw Error('还有便签未上传，请先完成同步');
 await store.persistLocalOnly();
 if(store.collectPushItems().length)throw Error('便签内容刚刚改变，请重新操作');
}
`);
}
